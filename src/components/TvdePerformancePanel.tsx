import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Car,
  Clock,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import { Client } from '../types/erp';

type PeriodScope = 'current_week' | 'previous_week' | 'last_30_days' | 'all';

interface TvdePerformancePanelProps {
  drivers: Client[];
  onOpenIntegrations?: () => void;
}

const getMondayIso = (date: Date): string => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const addDaysIso = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
};

const WEEKDAYS_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const;

const getWeekdayIndexMon0 = (isoDate?: string): number | null => {
  if (!isoDate || isoDate.length < 10) return null;
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  const jsDay = dt.getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1;
};

export const TvdePerformancePanel: React.FC<TvdePerformancePanelProps> = ({
  drivers,
  onOpenIntegrations,
}) => {
  const {
    integrationRecords,
    tvdeEarnings,
    driverSettlements,
    driverWorkLogs,
    vehicles,
    language,
    activeCompany,
  } = useErp();

  const cur = activeCompany.currency || 'EUR';
  const [period, setPeriod] = useState<PeriodScope>('all');

  const dateRange = useMemo(() => {
    const today = new Date();
    const thisMonday = getMondayIso(today);
    if (period === 'current_week') {
      return { start: thisMonday, end: addDaysIso(thisMonday, 6), label: `Semana ${thisMonday} a ${addDaysIso(thisMonday, 6)}` };
    }
    if (period === 'previous_week') {
      const prevMonday = addDaysIso(thisMonday, -7);
      return { start: prevMonday, end: addDaysIso(prevMonday, 6), label: `Semana ${prevMonday} a ${addDaysIso(prevMonday, 6)}` };
    }
    if (period === 'last_30_days') {
      const start = addDaysIso(today.toISOString().slice(0, 10), -29);
      const end = today.toISOString().slice(0, 10);
      return { start, end, label: `Últimos 30 dias (${start} a ${end})` };
    }
    return { start: '', end: '', label: 'Todo o histórico sincronizado' };
  }, [period]);

  const inRange = (isoDate?: string): boolean => {
    if (!dateRange.start && !dateRange.end) return true;
    if (!isoDate) return false;
    const d = isoDate.slice(0, 10);
    if (dateRange.start && d < dateRange.start) return false;
    if (dateRange.end && d > dateRange.end) return false;
    return true;
  };

  // Real filtered records
  const scopedIntegrationRecords = useMemo(
    () => integrationRecords.filter((r) => inRange(r.recordDate)),
    [integrationRecords, dateRange]
  );

  const scopedManualEarnings = useMemo(
    () => tvdeEarnings.filter((e) => inRange(e.periodEnd || e.periodStart)),
    [tvdeEarnings, dateRange]
  );

  const scopedWorkLogs = useMemo(
    () => driverWorkLogs.filter((w) => inRange(w.startAt)),
    [driverWorkLogs, dateRange]
  );

  // KPI computations (strictly from real records)
  const metrics = useMemo(() => {
    let uberIn = 0;
    let boltIn = 0;
    let eatsIn = 0;
    let fuelElectricOut = 0;
    let tollsOut = 0;
    let pendingReconcile = 0;

    for (const r of scopedIntegrationRecords) {
      const amt = Math.abs(r.netAmount || r.grossAmount || 0);
      if (r.matchStatus === 'unmatched' || r.matchStatus === 'divergence' || r.attributionStatus === 'unattributed') {
        pendingReconcile++;
      }
      if (r.platform === 'uber') uberIn += amt;
      else if (r.platform === 'bolt') boltIn += amt;
      else if (r.platform === 'uber_eats') eatsIn += amt;
      else if (r.platform === 'prio' || r.platform === 'prio_electric' || r.platform === 'galp') {
        fuelElectricOut += amt;
      } else if (r.platform === 'via_verde') {
        tollsOut += amt;
      }
    }

    // Add manual tvdeEarnings only if there are no integrationRecords for that platform
    if (uberIn === 0 && boltIn === 0 && eatsIn === 0) {
      for (const e of scopedManualEarnings) {
        const amt = e.netAmount || e.grossAmount || 0;
        if (e.platform === 'uber') uberIn += amt;
        else if (e.platform === 'bolt') boltIn += amt;
        else if (e.platform === 'uber_eats') eatsIn += amt;
      }
    }

    const totalIn = uberIn + boltIn + eatsIn;
    const totalOut = fuelElectricOut + tollsOut;
    const operationalProfit = totalIn - totalOut;
    const marginPct = totalIn > 0 ? (operationalProfit / totalIn) * 100 : 0;

    const activeDriversCount = drivers.filter((d) => d.status === 'active').length;
    const tvdeVehiclesCount = vehicles.filter(
      (v) => v.status === 'tvde' || v.status === 'rented' || v.authorizedUses?.includes('tvde')
    ).length;
    const openSettlements = driverSettlements.filter((s) => s.status === 'open').length;

    return {
      uberIn,
      boltIn,
      eatsIn,
      totalIn,
      fuelElectricOut,
      tollsOut,
      totalOut,
      operationalProfit,
      marginPct,
      activeDriversCount,
      tvdeVehiclesCount,
      pendingReconcile,
      openSettlements,
    };
  }, [scopedIntegrationRecords, scopedManualEarnings, drivers, vehicles, driverSettlements]);

  // Fleet Now (Livrete Digital real status)
  const fleetNow = useMemo(() => {
    const activeByDriver = new Map<string, string>();
    let totalMinutes = 0;

    for (const log of driverWorkLogs) {
      if (!log.endAt) {
        activeByDriver.set(log.driverId, log.activity);
      }
    }

    for (const log of scopedWorkLogs) {
      if (log.activity === 'driving' || log.activity === 'other_work') {
        if (typeof log.durationMinutes === 'number' && log.durationMinutes > 0) {
          totalMinutes += log.durationMinutes;
        } else if (log.startAt) {
          const startMs = new Date(log.startAt).getTime();
          const endMs = log.endAt ? new Date(log.endAt).getTime() : Date.now();
          if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            totalMinutes += Math.min(24 * 60, Math.round((endMs - startMs) / 60000));
          }
        }
      }
    }

    let driving = 0;
    let onBreak = 0;
    for (const act of activeByDriver.values()) {
      if (act === 'driving' || act === 'other_work') driving++;
      else if (act === 'availability') onBreak++;
    }
    const activeTotal = drivers.filter((d) => d.status === 'active').length;
    const offline = Math.max(0, activeTotal - driving - onBreak);

    return {
      driving,
      onBreak,
      offline,
      totalHours: totalMinutes / 60,
    };
  }, [driverWorkLogs, scopedWorkLogs, drivers]);

  // Weekly Driver Ranking (from real revenue + Livrete hours)
  const driverRanking = useMemo(() => {
    const byKey = new Map<
      string,
      {
        id: string;
        name: string;
        regime: string;
        uber: number;
        bolt: number;
        total: number;
        recordsCount: number;
        activeDates: Set<string>;
        workMinutes: number;
      }
    >();

    const driverById = new Map(drivers.map((d) => [d.id, d]));

    const ensure = (id: string, fallbackName: string) => {
      let entry = byKey.get(id);
      if (!entry) {
        const drv = driverById.get(id);
        const regime =
          drv?.tvdeProfile?.tvdeCategory === 'slot'
            ? 'Slot'
            : drv
              ? 'Locatário'
              : 'TVDE';
        entry = {
          id,
          name: drv?.name || fallbackName || 'Motorista sem associação',
          regime,
          uber: 0,
          bolt: 0,
          total: 0,
          recordsCount: 0,
          activeDates: new Set(),
          workMinutes: 0,
        };
        byKey.set(id, entry);
      }
      return entry;
    };

    const hasIntegrationRevenue = scopedIntegrationRecords.some(
      (r) => r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats'
    );

    if (hasIntegrationRevenue) {
      for (const r of scopedIntegrationRecords) {
        if (r.platform !== 'uber' && r.platform !== 'bolt' && r.platform !== 'uber_eats') continue;
        const key = r.matchedDriverId || `raw:${(r.driverName || 'desconhecido').toLowerCase()}`;
        const entry = ensure(key, r.driverName || 'Sem motorista');
        const amt = Math.abs(r.netAmount || r.grossAmount || 0);
        if (r.platform === 'bolt') entry.bolt += amt;
        else entry.uber += amt;
        entry.total += amt;
        entry.recordsCount++;
        if (r.recordDate) entry.activeDates.add(r.recordDate.slice(0, 10));
      }
    } else {
      for (const e of scopedManualEarnings) {
        const key = e.driverId || `raw:${(e.driverName || 'desconhecido').toLowerCase()}`;
        const entry = ensure(key, e.driverName || 'Sem motorista');
        const amt = e.netAmount || e.grossAmount || 0;
        if (e.platform === 'bolt') entry.bolt += amt;
        else entry.uber += amt;
        entry.total += amt;
        entry.recordsCount++;
        if (e.periodStart) entry.activeDates.add(e.periodStart.slice(0, 10));
      }
    }

    for (const log of scopedWorkLogs) {
      if (log.activity !== 'driving' && log.activity !== 'other_work') continue;
      const entry = byKey.get(log.driverId);
      if (entry && typeof log.durationMinutes === 'number' && log.durationMinutes > 0) {
        entry.workMinutes += log.durationMinutes;
      }
    }

    return Array.from(byKey.values())
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [scopedIntegrationRecords, scopedManualEarnings, scopedWorkLogs, drivers]);

  // Revenue by Day of Week (Seg–Dom)
  const revenueByWeekday = useMemo(() => {
    const totals = [0, 0, 0, 0, 0, 0, 0];
    const hasInt = scopedIntegrationRecords.some(
      (r) => r.platform === 'uber' || r.platform === 'bolt' || r.platform === 'uber_eats'
    );
    if (hasInt) {
      for (const r of scopedIntegrationRecords) {
        if (r.platform !== 'uber' && r.platform !== 'bolt' && r.platform !== 'uber_eats') continue;
        const idx = getWeekdayIndexMon0(r.recordDate);
        if (idx !== null) totals[idx] += Math.abs(r.netAmount || r.grossAmount || 0);
      }
    } else {
      for (const e of scopedManualEarnings) {
        const idx = getWeekdayIndexMon0(e.periodEnd || e.periodStart);
        if (idx !== null) totals[idx] += e.netAmount || e.grossAmount || 0;
      }
    }
    const max = Math.max(...totals, 1);
    return WEEKDAYS_PT.map((label, i) => ({
      label,
      amount: totals[i],
      pct: Math.round((totals[i] / max) * 100),
    }));
  }, [scopedIntegrationRecords, scopedManualEarnings]);

  // Activity by Hour of Day (00h–23h) from real Livrete logs & timestamped records
  const activityByHour = useMemo(() => {
    const counts = new Array<number>(24).fill(0);
    for (const log of scopedWorkLogs) {
      if (log.startAt) {
        const dt = new Date(log.startAt);
        if (!Number.isNaN(dt.getTime())) counts[dt.getHours()]++;
      }
    }
    for (const r of scopedIntegrationRecords) {
      const tStr = r.occurredAt?.includes('T') ? r.occurredAt.split('T')[1] : '';
      if (tStr) {
        const hr = parseInt(tStr.slice(0, 2), 10);
        if (!Number.isNaN(hr) && hr >= 0 && hr <= 23) counts[hr]++;
      }
    }
    const max = Math.max(...counts, 0);
    const totalEvents = counts.reduce((s, n) => s + n, 0);
    return {
      totalEvents,
      buckets: counts.map((count, hour) => ({
        hour,
        label: `${String(hour).padStart(2, '0')}h`,
        count,
        pct: max > 0 ? Math.round((count / max) * 100) : 0,
      })),
    };
  }, [scopedWorkLogs, scopedIntegrationRecords]);

  const maxDriverTotal = driverRanking[0]?.total || 1;

  return (
    <div className="space-y-5">
      {/* Period Selector & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-zinc-950 dark:text-white tracking-tight">
            Performance &amp; Operação TVDE
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {dateRange.label} · Indicadores calculados em tempo real sobre movimentos reais, acertos e Livrete Digital.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Todo o Histórico' },
              { id: 'current_week', label: 'Semana Atual' },
              { id: 'previous_week', label: 'Semana Anterior' },
              { id: 'last_30_days', label: 'Últimos 30 Dias' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                period === opt.id
                  ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                  : 'bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top 5 Operational KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Entradas TVDE</span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatCurrency(metrics.totalIn, language, cur)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 font-mono tabular-nums">
            Uber {formatCurrency(metrics.uberIn + metrics.eatsIn, language, cur)} · Bolt {formatCurrency(metrics.boltIn, language, cur)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Custos Frota</span>
            <TrendingDown className="w-4 h-4 text-amber-500" />
          </div>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
            {formatCurrency(metrics.totalOut, language, cur)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 font-mono tabular-nums">
            Energia/Comb. {formatCurrency(metrics.fuelElectricOut, language, cur)} · Portagens {formatCurrency(metrics.tollsOut, language, cur)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Resultado Líquido</span>
            <Wallet className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <p
            className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${
              metrics.operationalProfit >= 0
                ? 'text-zinc-950 dark:text-white'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatCurrency(metrics.operationalProfit, language, cur)}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 font-mono tabular-nums">
            Margem operacional: {metrics.marginPct.toFixed(1)}%
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Frota Ativa</span>
            <Car className="w-4 h-4 text-sky-500" />
          </div>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
            {metrics.activeDriversCount} <span className="text-xs font-normal text-zinc-500">mot.</span>
          </p>
          <p className="text-[11px] text-zinc-500 mt-1 font-mono tabular-nums">
            {metrics.tvdeVehiclesCount} viatura(s) TVDE · {vehicles.length} na frota
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Pendentes</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {metrics.pendingReconcile + metrics.openSettlements}
          </p>
          <p className="text-[11px] text-zinc-500 mt-1">
            {metrics.pendingReconcile} reconciliação · {metrics.openSettlements} acertos
          </p>
        </div>
      </div>

      {/* Fleet Now Live Strip (from Livrete Digital) */}
      <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center">
            <Activity className="w-4 h-4 text-[#C6A15B]" />
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-950 dark:text-white">
              Frota Agora — Livrete Digital TVDE
            </h3>
            <p className="text-[11px] text-zinc-500">
              Estado em tempo real dos turnos registados pelos motoristas
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="px-3 py-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/50">
            <span className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 block">A trabalhar</span>
            <strong className="font-mono text-base tabular-nums text-emerald-700 dark:text-emerald-300">
              {fleetNow.driving}
            </strong>
          </div>
          <div className="px-3 py-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50">
            <span className="text-[10px] uppercase text-amber-700 dark:text-amber-400 block">Em pausa / Disp.</span>
            <strong className="font-mono text-base tabular-nums text-amber-700 dark:text-amber-300">
              {fleetNow.onBreak}
            </strong>
          </div>
          <div className="px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[10px] uppercase text-zinc-500 block">Offline</span>
            <strong className="font-mono text-base tabular-nums text-zinc-900 dark:text-zinc-200">
              {fleetNow.offline}
            </strong>
          </div>
          <div className="px-3 py-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[10px] uppercase text-zinc-500 block">Horas Livrete</span>
            <strong className="font-mono text-base tabular-nums text-zinc-950 dark:text-white">
              {fleetNow.totalHours.toFixed(1)}h
            </strong>
          </div>
        </div>
      </div>

      {/* Main Two-Column Grid: Driver Ranking + Weekday/Hourly Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Driver Weekly Ranking */}
        <div className="xl:col-span-7 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-950 dark:text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#C6A15B]" />
              <span>Ranking de Motoristas ({driverRanking.length})</span>
            </h3>
            <span className="text-[11px] text-zinc-500">Top 10 por receita real líquida</span>
          </div>

          {driverRanking.length === 0 ? (
            <div className="p-8 text-center space-y-2.5">
              <p className="text-xs text-zinc-500">
                Ainda não existem ganhos Uber/Bolt importados neste período.
              </p>
              {onOpenIntegrations && (
                <button
                  type="button"
                  onClick={onOpenIntegrations}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 cursor-pointer"
                >
                  Ir para Central de Integrações e Importar
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {driverRanking.map((row, index) => {
                const widthPct = Math.max(4, Math.round((row.total / maxDriverTotal) * 100));
                const hours = row.workMinutes / 60;
                const eurPerHour = hours > 0.25 ? row.total / hours : null;
                return (
                  <div key={row.id} className="px-4 py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-lg font-mono text-[11px] font-bold flex items-center justify-center shrink-0 ${
                            index === 0
                              ? 'bg-[#C6A15B] text-zinc-950'
                              : index < 3
                                ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                                : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500'
                          }`}
                        >
                          #{index + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-zinc-950 dark:text-white truncate">{row.name}</p>
                          <p className="text-[10px] text-zinc-500 font-mono">
                            {row.regime}
                            {row.uber > 0 ? ` · Uber ${formatCurrency(row.uber, language, cur)}` : ''}
                            {row.bolt > 0 ? ` · Bolt ${formatCurrency(row.bolt, language, cur)}` : ''}
                            {row.activeDates.size > 0 ? ` · ${row.activeDates.size}D` : ''}
                            {eurPerHour !== null ? ` · ${formatCurrency(eurPerHour, language, cur)}/h` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-zinc-950 dark:text-white shrink-0">
                        {formatCurrency(row.total, language, cur)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#C6A15B] transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Weekday Revenue + Hourly Activity */}
        <div className="xl:col-span-5 space-y-4">
          {/* Revenue by Weekday */}
          <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-950 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#C6A15B]" />
                <span>Receita por Dia da Semana</span>
              </h3>
              <span className="text-[11px] text-zinc-500">Seg–Dom</span>
            </div>

            <div className="space-y-2">
              {revenueByWeekday.map((day) => (
                <div key={day.label} className="grid grid-cols-[36px_1fr_82px] items-center gap-2.5 text-xs">
                  <span className="font-mono font-semibold text-zinc-600 dark:text-zinc-400">{day.label}</span>
                  <div className="h-2.5 rounded-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0A0A0B] dark:bg-[#C6A15B] transition-all"
                      style={{ width: `${day.amount > 0 ? Math.max(4, day.pct) : 0}%` }}
                    />
                  </div>
                  <span className="text-right font-mono tabular-nums text-[11px] font-semibold text-zinc-900 dark:text-zinc-200">
                    {formatCurrency(day.amount, language, cur)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Hourly Activity Distribution */}
          <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-950 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#C6A15B]" />
                <span>Atividade por Hora (00h–23h)</span>
              </h3>
              <span className="text-[11px] font-mono text-zinc-500">
                {activityByHour.totalEvents} evento(s)
              </span>
            </div>

            {activityByHour.totalEvents === 0 ? (
              <p className="text-xs text-zinc-500 py-6 text-center">
                Sem registos com hora exata (Livrete ou carregamentos/portagens com timestamp) neste período.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-12 gap-1 items-end h-28 pt-2">
                  {activityByHour.buckets.filter((_, i) => i % 2 === 0).map((b, pairIdx) => {
                    const nextBucket = activityByHour.buckets[pairIdx * 2 + 1];
                    const combined = b.count + (nextBucket?.count || 0);
                    const maxPair = Math.max(
                      ...activityByHour.buckets
                        .filter((_, idx) => idx % 2 === 0)
                        .map((x, pi) => x.count + (activityByHour.buckets[pi * 2 + 1]?.count || 0)),
                      1
                    );
                    const heightPct = combined > 0 ? Math.max(10, Math.round((combined / maxPair) * 100)) : 4;
                    return (
                      <div key={b.hour} className="flex flex-col items-center gap-1 h-full justify-end">
                        <div
                          title={`${b.label}–${String(b.hour + 1).padStart(2, '0')}h: ${combined} evento(s)`}
                          className={`w-full rounded-t transition-all ${
                            combined > 0
                              ? 'bg-[#C6A15B]'
                              : 'bg-zinc-100 dark:bg-zinc-900'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                        <span className="text-[9px] font-mono text-zinc-400">{String(b.hour).padStart(2, '0')}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[10px] text-zinc-500">
                  Distribuição real por faixas de 2h a partir dos turnos do Livrete e transações PRIO / Via Verde com hora.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
