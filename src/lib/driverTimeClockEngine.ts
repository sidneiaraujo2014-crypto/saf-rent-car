import type { DriverWorkActivity, DriverWorkLog } from '../types/erp.ts';

// ==================== PORTUGUESE TVDE / LIC LEGAL LIMITS (LEI 45/2018 & PORTARIA 7/2022) ====================
export const TVDE_MAX_DRIVING_24H_MIN = 600; // 10h00 de condução por período de 24h
export const TVDE_WARN_DRIVING_24H_MIN = 510; // Aviso preventivo às 08h30
export const TVDE_CONTINUOUS_DRIVING_BREAK_MIN = 270; // 04h30 de condução contínua sem pausa >= 30m
export const TVDE_MIN_BREAK_RESET_MIN = 30; // Pausa mínima de 30 minutos para reiniciar contagem contínua
export const TVDE_WEEKLY_DRIVING_LIMIT_MIN = 3360; // 56h semanais de condução (referência laboral/rodoviária)
export const TVDE_WEEKLY_WORK_LIMIT_MIN = 3600; // 60h semanais de tempo total de trabalho

export const ACTIVITY_META: Record<
  DriverWorkActivity,
  {
    label: string;
    shortLabel: string;
    description: string;
    licSymbol: string;
    badgeClass: string;
    activeCardClass: string;
    dotColor: string;
  }
> = {
  driving: {
    label: 'Condução',
    shortLabel: 'Conduzir',
    description: 'Tempo efetivo ao volante (conta para o limite legal de 10h/24h)',
    licSymbol: 'CON',
    badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    activeCardClass: 'bg-emerald-600 text-white border-emerald-500 shadow-lg shadow-emerald-500/20',
    dotColor: '#10b981',
  },
  other_work: {
    label: 'Outros Trabalhos',
    shortLabel: 'Outros Trab.',
    description: 'Lavagem, abastecimento, oficina, carregamento elétrico, documentação',
    licSymbol: 'OUT',
    badgeClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    activeCardClass: 'bg-amber-500 text-zinc-950 border-amber-400 shadow-lg shadow-amber-500/20',
    dotColor: '#f59e0b',
  },
  availability: {
    label: 'Disponibilidade',
    shortLabel: 'Disponível',
    description: 'Em espera de serviço / fila de aeroporto / disponibilidade sem conduzir',
    licSymbol: 'DSP',
    badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    activeCardClass: 'bg-sky-600 text-white border-sky-500 shadow-lg shadow-sky-500/20',
    dotColor: '#0ea5e9',
  },
  rest: {
    label: 'Pausa / Repouso',
    shortLabel: 'Repouso',
    description: 'Intervalo de descanso ou fim de turno (≥ 30m reinicia condução contínua)',
    licSymbol: 'REP',
    badgeClass: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/30',
    activeCardClass: 'bg-zinc-800 text-white border-zinc-600 shadow-lg shadow-zinc-900/20',
    dotColor: '#71717a',
  },
};

export type ComplianceLevel = 'ok' | 'warning' | 'limit_reached';

export interface Rolling24hMetrics {
  drivingMin: number;
  otherWorkMin: number;
  availabilityMin: number;
  restMin: number;
  totalWorkMin: number; // driving + other_work
  remainingDrivingMin: number;
  drivingPercentOfLimit: number;
  continuousDrivingMin: number;
  needsBreakAlert: boolean;
  compliance: ComplianceLevel;
  activeLog: DriverWorkLog | null;
}

export interface DailyTimelineEntry {
  log: DriverWorkLog;
  clippedStartMs: number;
  clippedEndMs: number;
  clippedMinutes: number;
  startTimeLabel: string;
  endTimeLabel: string;
  isOngoing: boolean;
}

export interface DailySummary {
  dateStr: string;
  drivingMin: number;
  otherWorkMin: number;
  availabilityMin: number;
  restMin: number;
  totalWorkMin: number;
  totalKm: number;
  plates: string[];
  entries: DailyTimelineEntry[];
  exceeded10h: boolean;
}

export interface WeeklySummary {
  weekStartStr: string;
  weekEndStr: string;
  drivingMin: number;
  otherWorkMin: number;
  availabilityMin: number;
  restMin: number;
  totalWorkMin: number;
  drivingPctOf56h: number;
  workPctOf60h: number;
  exceededDriving56h: boolean;
  exceededWork60h: boolean;
}

export interface MonthlyDayStat {
  dateStr: string;
  drivingMin: number;
  otherWorkMin: number;
  availabilityMin: number;
  restMin: number;
  totalWorkMin: number;
  hasLogs: boolean;
  warning: boolean;
  exceeded: boolean;
}

function parseIsoMs(iso?: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function getLogBoundsMs(log: DriverWorkLog, nowMs: number): { startMs: number; endMs: number; isOngoing: boolean } | null {
  const startMs = parseIsoMs(log.startAt);
  if (startMs === null) return null;
  const parsedEnd = parseIsoMs(log.endAt);
  const isOngoing = parsedEnd === null;
  const endMs = Math.max(startMs, isOngoing ? nowMs : parsedEnd);
  return { startMs, endMs, isOngoing };
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const start = Math.max(aStart, bStart);
  const end = Math.min(aEnd, bEnd);
  if (end <= start) return 0;
  return (end - start) / 60000;
}

export function getActiveDriverLog(logs: DriverWorkLog[]): DriverWorkLog | null {
  const openLogs = logs.filter((l) => !l.deletedAt && !l.endAt);
  if (openLogs.length === 0) return null;
  return openLogs.sort((a, b) => (parseIsoMs(b.startAt) || 0) - (parseIsoMs(a.startAt) || 0))[0];
}

/**
 * Computes rolling 24h legal metrics for a single driver's logs according to
 * Portuguese Lei TVDE n.º 45/2018 (Art. 13.º - 10h max driving in 24h) and Portaria n.º 7/2022.
 */
export function computeRolling24hMetrics(logs: DriverWorkLog[], nowMs: number = Date.now()): Rolling24hMetrics {
  const cleanLogs = logs.filter((l) => !l.deletedAt);
  const windowStart = nowMs - 24 * 60 * 60 * 1000;
  const windowEnd = nowMs;

  let drivingMin = 0;
  let otherWorkMin = 0;
  let availabilityMin = 0;
  let restMin = 0;

  for (const log of cleanLogs) {
    const bounds = getLogBoundsMs(log, nowMs);
    if (!bounds) continue;
    const mins = overlapMinutes(bounds.startMs, bounds.endMs, windowStart, windowEnd);
    if (mins <= 0) continue;
    if (log.activity === 'driving') drivingMin += mins;
    else if (log.activity === 'other_work') otherWorkMin += mins;
    else if (log.activity === 'availability') availabilityMin += mins;
    else restMin += mins;
  }

  // Continuous driving since the last rest/break >= 30 minutes
  const sortedDesc = [...cleanLogs]
    .map((log) => ({ log, bounds: getLogBoundsMs(log, nowMs) }))
    .filter((item): item is { log: DriverWorkLog; bounds: { startMs: number; endMs: number; isOngoing: boolean } } =>
      Boolean(item.bounds && item.bounds.endMs > windowStart)
    )
    .sort((a, b) => b.bounds.endMs - a.bounds.endMs);

  let continuousDrivingMin = 0;
  let accumulatedBreakSinceDriving = 0;
  let prevStartMs: number | null = null;

  for (const { log, bounds } of sortedDesc) {
    // Check gap between this log's end and the next chronological log's start
    if (prevStartMs !== null && prevStartMs > bounds.endMs) {
      const gapMin = (prevStartMs - bounds.endMs) / 60000;
      accumulatedBreakSinceDriving += gapMin;
      if (accumulatedBreakSinceDriving >= TVDE_MIN_BREAK_RESET_MIN) break;
    }

    const durMin = (bounds.endMs - bounds.startMs) / 60000;
    if (log.activity === 'rest') {
      accumulatedBreakSinceDriving += durMin;
      if (accumulatedBreakSinceDriving >= TVDE_MIN_BREAK_RESET_MIN) break;
    } else if (log.activity === 'driving') {
      continuousDrivingMin += durMin;
      accumulatedBreakSinceDriving = 0;
    }
    prevStartMs = bounds.startMs;
  }

  const roundedDriving = Math.round(drivingMin);
  const roundedOther = Math.round(otherWorkMin);
  const roundedAvail = Math.round(availabilityMin);
  const roundedRest = Math.round(restMin);
  const roundedContinuous = Math.round(continuousDrivingMin);
  const remainingDrivingMin = Math.max(0, TVDE_MAX_DRIVING_24H_MIN - roundedDriving);
  const drivingPercentOfLimit = Math.min(100, Math.round((roundedDriving / TVDE_MAX_DRIVING_24H_MIN) * 100));

  let compliance: ComplianceLevel = 'ok';
  if (roundedDriving >= TVDE_MAX_DRIVING_24H_MIN) {
    compliance = 'limit_reached';
  } else if (roundedDriving >= TVDE_WARN_DRIVING_24H_MIN || roundedContinuous >= TVDE_CONTINUOUS_DRIVING_BREAK_MIN) {
    compliance = 'warning';
  }

  return {
    drivingMin: roundedDriving,
    otherWorkMin: roundedOther,
    availabilityMin: roundedAvail,
    restMin: roundedRest,
    totalWorkMin: roundedDriving + roundedOther,
    remainingDrivingMin,
    drivingPercentOfLimit,
    continuousDrivingMin: roundedContinuous,
    needsBreakAlert: roundedContinuous >= TVDE_CONTINUOUS_DRIVING_BREAK_MIN,
    compliance,
    activeLog: getActiveDriverLog(cleanLogs),
  };
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDateBounds(dateStr: string): { dayStartMs: number; dayEndMs: number } {
  const [y, m, d] = dateStr.split('-').map((n) => Number(n));
  const start = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
  const end = new Date(y, (m || 1) - 1, (d || 1) + 1, 0, 0, 0, 0);
  return { dayStartMs: start.getTime(), dayEndMs: end.getTime() };
}

function formatClockTime(ms: number): string {
  const dt = new Date(ms);
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

/**
 * Accurately clips all logs (including shifts crossing midnight) onto a specific calendar day.
 */
export function computeDailySummary(logs: DriverWorkLog[], dateStr: string, nowMs: number = Date.now()): DailySummary {
  const { dayStartMs, dayEndMs } = parseLocalDateBounds(dateStr);
  const effectiveDayEnd = Math.min(dayEndMs, Math.max(dayStartMs, nowMs));
  const cleanLogs = logs.filter((l) => !l.deletedAt);

  let drivingMin = 0;
  let otherWorkMin = 0;
  let availabilityMin = 0;
  let restMin = 0;
  let totalKm = 0;
  const plateSet = new Set<string>();
  const entries: DailyTimelineEntry[] = [];

  for (const log of cleanLogs) {
    const bounds = getLogBoundsMs(log, nowMs);
    if (!bounds) continue;
    const clippedStart = Math.max(bounds.startMs, dayStartMs);
    const clippedEnd = Math.min(bounds.endMs, bounds.isOngoing ? effectiveDayEnd : dayEndMs);
    if (clippedEnd <= clippedStart) continue;

    const mins = (clippedEnd - clippedStart) / 60000;
    if (log.activity === 'driving') drivingMin += mins;
    else if (log.activity === 'other_work') otherWorkMin += mins;
    else if (log.activity === 'availability') availabilityMin += mins;
    else restMin += mins;

    if (log.vehiclePlate) plateSet.add(log.vehiclePlate);
    if (
      typeof log.startKm === 'number' &&
      typeof log.endKm === 'number' &&
      log.endKm > log.startKm &&
      bounds.startMs >= dayStartMs &&
      bounds.startMs < dayEndMs
    ) {
      totalKm += log.endKm - log.startKm;
    }

    entries.push({
      log,
      clippedStartMs: clippedStart,
      clippedEndMs: clippedEnd,
      clippedMinutes: Math.max(1, Math.round(mins)),
      startTimeLabel: formatClockTime(clippedStart),
      endTimeLabel: bounds.isOngoing && clippedEnd >= nowMs - 2000 ? 'Em curso' : formatClockTime(clippedEnd),
      isOngoing: bounds.isOngoing && clippedEnd >= nowMs - 2000,
    });
  }

  entries.sort((a, b) => a.clippedStartMs - b.clippedStartMs);

  const roundedDriving = Math.round(drivingMin);
  const roundedOther = Math.round(otherWorkMin);
  return {
    dateStr,
    drivingMin: roundedDriving,
    otherWorkMin: roundedOther,
    availabilityMin: Math.round(availabilityMin),
    restMin: Math.round(restMin),
    totalWorkMin: roundedDriving + roundedOther,
    totalKm: Math.round(totalKm),
    plates: Array.from(plateSet),
    entries,
    exceeded10h: roundedDriving >= TVDE_MAX_DRIVING_24H_MIN,
  };
}

/**
 * Computes ISO week (Monday-Sunday) summary containing `referenceMs`.
 */
export function computeWeeklySummary(logs: DriverWorkLog[], referenceMs: number = Date.now()): WeeklySummary {
  const ref = new Date(referenceMs);
  const dayOfWeek = (ref.getDay() + 6) % 7; // 0 = Monday ... 6 = Sunday
  const weekStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - dayOfWeek, 0, 0, 0, 0);
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7, 0, 0, 0, 0);
  const weekStartMs = weekStart.getTime();
  const weekEndMs = Math.min(weekEnd.getTime(), referenceMs);

  let drivingMin = 0;
  let otherWorkMin = 0;
  let availabilityMin = 0;
  let restMin = 0;

  for (const log of logs) {
    if (log.deletedAt) continue;
    const bounds = getLogBoundsMs(log, referenceMs);
    if (!bounds) continue;
    const mins = overlapMinutes(bounds.startMs, bounds.endMs, weekStartMs, weekEndMs);
    if (mins <= 0) continue;
    if (log.activity === 'driving') drivingMin += mins;
    else if (log.activity === 'other_work') otherWorkMin += mins;
    else if (log.activity === 'availability') availabilityMin += mins;
    else restMin += mins;
  }

  const roundedDriving = Math.round(drivingMin);
  const roundedOther = Math.round(otherWorkMin);
  const totalWorkMin = roundedDriving + roundedOther;
  const sunday = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);

  return {
    weekStartStr: toLocalDateKey(weekStart),
    weekEndStr: toLocalDateKey(sunday),
    drivingMin: roundedDriving,
    otherWorkMin: roundedOther,
    availabilityMin: Math.round(availabilityMin),
    restMin: Math.round(restMin),
    totalWorkMin,
    drivingPctOf56h: Math.min(100, Math.round((roundedDriving / TVDE_WEEKLY_DRIVING_LIMIT_MIN) * 100)),
    workPctOf60h: Math.min(100, Math.round((totalWorkMin / TVDE_WEEKLY_WORK_LIMIT_MIN) * 100)),
    exceededDriving56h: roundedDriving >= TVDE_WEEKLY_DRIVING_LIMIT_MIN,
    exceededWork60h: totalWorkMin >= TVDE_WEEKLY_WORK_LIMIT_MIN,
  };
}

/**
 * Builds a map of YYYY-MM-DD -> MonthlyDayStat for the Livrete monthly calendar widget.
 */
export function computeMonthlyCalendarMap(
  logs: DriverWorkLog[],
  year: number,
  monthZeroIndexed: number,
  nowMs: number = Date.now()
): Record<string, MonthlyDayStat> {
  const daysInMonth = new Date(year, monthZeroIndexed + 1, 0).getDate();
  const result: Record<string, MonthlyDayStat> = {};
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const summary = computeDailySummary(logs, dateStr, nowMs);
    result[dateStr] = {
      dateStr,
      drivingMin: summary.drivingMin,
      otherWorkMin: summary.otherWorkMin,
      availabilityMin: summary.availabilityMin,
      restMin: summary.restMin,
      totalWorkMin: summary.totalWorkMin,
      hasLogs: summary.entries.length > 0,
      warning: summary.drivingMin >= TVDE_WARN_DRIVING_24H_MIN && summary.drivingMin < TVDE_MAX_DRIVING_24H_MIN,
      exceeded: summary.drivingMin >= TVDE_MAX_DRIVING_24H_MIN,
    };
  }
  return result;
}

export function formatMinutesHhMm(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}m`;
}

export function formatLiveHhMmSs(startIso: string, nowMs: number = Date.now()): string {
  const startMs = parseIsoMs(startIso);
  if (startMs === null) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function escapeHtml(input?: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface OfficialLicDocumentParams {
  companyName: string;
  companyTaxId: string;
  companyAddress?: string;
  driverName: string;
  driverNif?: string;
  cmtvdeNumber?: string;
  periodStart: string;
  periodEnd: string;
  logs: DriverWorkLog[];
  rolling24h: Rolling24hMetrics;
  weekly: WeeklySummary;
  generatedAtIso?: string;
}

/**
 * Generates an official Portuguese LIC (Livrete Individual de Controlo — Portaria n.º 7/2022)
 * printable HTML document for ACT / IMT / GNR / PSP inspection.
 */
export function buildOfficialLicHtml(params: OfficialLicDocumentParams): string {
  const nowIso = params.generatedAtIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const sortedLogs = [...params.logs]
    .filter((l) => !l.deletedAt)
    .sort((a, b) => (parseIsoMs(a.startAt) || 0) - (parseIsoMs(b.startAt) || 0));

  let totalDriving = 0;
  let totalOther = 0;
  let totalAvail = 0;
  let totalRest = 0;

  const rowsHtml = sortedLogs
    .map((log) => {
      const bounds = getLogBoundsMs(log, nowMs);
      const durMin = bounds ? Math.max(1, Math.round((bounds.endMs - bounds.startMs) / 60000)) : log.durationMinutes || 0;
      if (log.activity === 'driving') totalDriving += durMin;
      else if (log.activity === 'other_work') totalOther += durMin;
      else if (log.activity === 'availability') totalAvail += durMin;
      else totalRest += durMin;

      const meta = ACTIVITY_META[log.activity];
      const startDt = new Date(log.startAt);
      const endDt = log.endAt ? new Date(log.endAt) : null;
      const dateLabel = Number.isNaN(startDt.getTime()) ? log.startAt.slice(0, 10) : toLocalDateKey(startDt);
      const startTime = Number.isNaN(startDt.getTime()) ? '—' : formatClockTime(startDt.getTime());
      const endTime = endDt && !Number.isNaN(endDt.getTime()) ? formatClockTime(endDt.getTime()) : 'Em curso';
      const kmLabel =
        log.startKm != null || log.endKm != null
          ? `${log.startKm ?? '—'} → ${log.endKm ?? '—'}`
          : '—';
      const auditTag =
        log.source === 'admin_rectification'
          ? `Retificado${log.editedReason ? `: ${escapeHtml(log.editedReason)}` : ''}`
          : log.source === 'admin_manual'
            ? 'Registo Manual'
            : 'App Motorista';

      return `
        <tr>
          <td>${escapeHtml(dateLabel)}</td>
          <td><strong>${escapeHtml(meta.licSymbol)}</strong> — ${escapeHtml(meta.label)}</td>
          <td>${escapeHtml(startTime)}</td>
          <td>${escapeHtml(endTime)}</td>
          <td><strong>${escapeHtml(formatMinutesHhMm(durMin))}</strong></td>
          <td>${escapeHtml(log.vehiclePlate || '—')}</td>
          <td>${escapeHtml(kmLabel)}</td>
          <td>${escapeHtml(auditTag)}${log.notes ? ` · ${escapeHtml(log.notes)}` : ''}</td>
        </tr>
      `;
    })
    .join('');

  const complianceText =
    params.rolling24h.compliance === 'limit_reached'
      ? 'LIMITE LEGAL 10h/24h ATINGIDO — CONDUÇÃO INTERDITA'
      : params.rolling24h.compliance === 'warning'
        ? 'ATENÇÃO — PRÓXIMO DO LIMITE LEGAL (≥ 08h30 ou ≥ 04h30 contínuas)'
        : 'CONFORME — DENTRO DOS LIMITES LEGAIS (LEI 45/2018)';

  return `<!DOCTYPE html>
<html lang="pt-PT">
<head>
  <meta charset="UTF-8" />
  <title>LIC TVDE — ${escapeHtml(params.driverName)} (${escapeHtml(params.periodStart)} a ${escapeHtml(params.periodEnd)})</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111827; margin: 24px; font-size: 11px; line-height: 1.4; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 12px; margin-bottom: 14px; }
    .title { font-size: 16px; font-weight: 700; margin: 0 0 4px 0; }
    .subtitle { font-size: 10px; color: #4b5563; margin: 0; }
    .badge { padding: 5px 10px; border-radius: 4px; font-weight: 700; font-size: 10px; border: 1px solid #111827; background: #f9fafb; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
    .box { border: 1px solid #d1d5db; border-radius: 6px; padding: 10px; }
    .box h3 { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; margin: 0 0 6px 0; }
    .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #d1d5db; border-radius: 6px; padding: 8px; text-align: center; }
    .kpi .label { font-size: 9px; text-transform: uppercase; color: #6b7280; }
    .kpi .val { font-size: 14px; font-weight: 700; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #d1d5db; padding: 5px 6px; text-align: left; font-size: 10px; }
    th { background: #f3f4f6; font-weight: 700; text-transform: uppercase; font-size: 9px; }
    .footer { margin-top: 18px; border-top: 1px solid #d1d5db; padding-top: 10px; display: flex; justify-content: space-between; font-size: 9px; color: #6b7280; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <p class="title">LIVRETE INDIVIDUAL DE CONTROLO — REGISTO DE TEMPOS DE TRABALHO TVDE</p>
      <p class="subtitle">Conforme Lei n.º 45/2018 (Art. 13.º — Máx. 10h condução / 24h) e Portaria n.º 7/2022 (ACT / IMT / GNR / PSP)</p>
    </div>
    <div class="badge">${escapeHtml(complianceText)}</div>
  </div>

  <div class="grid">
    <div class="box">
      <h3>Operador TVDE / Entidade Empregadora</h3>
      <div><strong>${escapeHtml(params.companyName)}</strong></div>
      <div>NIPC: ${escapeHtml(params.companyTaxId || '—')}</div>
      ${params.companyAddress ? `<div>Morada: ${escapeHtml(params.companyAddress)}</div>` : ''}
    </div>
    <div class="box">
      <h3>Motorista TVDE</h3>
      <div><strong>${escapeHtml(params.driverName)}</strong></div>
      <div>NIF: ${escapeHtml(params.driverNif || '—')} · CMTVDE: ${escapeHtml(params.cmtvdeNumber || '—')}</div>
      <div>Período do Extrato: <strong>${escapeHtml(params.periodStart)}</strong> a <strong>${escapeHtml(params.periodEnd)}</strong></div>
    </div>
  </div>

  <div class="kpi-row">
    <div class="kpi">
      <div class="label">Condução (Últimas 24h)</div>
      <div class="val">${escapeHtml(formatMinutesHhMm(params.rolling24h.drivingMin))} / 10h00m</div>
    </div>
    <div class="kpi">
      <div class="label">Condução no Período</div>
      <div class="val">${escapeHtml(formatMinutesHhMm(totalDriving))}</div>
    </div>
    <div class="kpi">
      <div class="label">Outros Trabalhos + Disp.</div>
      <div class="val">${escapeHtml(formatMinutesHhMm(totalOther + totalAvail))}</div>
    </div>
    <div class="kpi">
      <div class="label">Repouso / Semanal (56h)</div>
      <div class="val">${escapeHtml(formatMinutesHhMm(totalRest))} · ${escapeHtml(formatMinutesHhMm(params.weekly.drivingMin))}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Data</th>
        <th>Atividade (LIC)</th>
        <th>Início</th>
        <th>Fim</th>
        <th>Duração</th>
        <th>Matrícula</th>
        <th>Km</th>
        <th>Origem / Observações</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;color:#6b7280;padding:16px;">Sem registos no período selecionado.</td></tr>'}
    </tbody>
  </table>

  <div class="footer">
    <div>Documento gerado eletronicamente em SAF Rent a Car ERP — ${escapeHtml(nowIso.replace('T', ' ').slice(0, 19))} UTC</div>
    <div>Assinatura Motorista / Operador: ______________________________</div>
  </div>
</body>
</html>`;
}

/**
 * Exports driver work logs to RFC-4180 semicolon CSV (European Portuguese Excel friendly).
 */
export function buildDriverWorkLogsCsv(logs: DriverWorkLog[], nowMs: number = Date.now()): string {
  const headers = [
    'Data',
    'Motorista',
    'NIF',
    'CMTVDE',
    'Atividade',
    'Codigo_LIC',
    'Inicio_ISO',
    'Fim_ISO',
    'Duracao_Min',
    'Duracao_HHMM',
    'Matricula',
    'Km_Inicio',
    'Km_Fim',
    'Origem',
    'Motivo_Retificacao',
    'Notas',
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const sorted = [...logs]
    .filter((l) => !l.deletedAt)
    .sort((a, b) => (parseIsoMs(b.startAt) || 0) - (parseIsoMs(a.startAt) || 0));

  const lines = [headers.join(';')];
  for (const log of sorted) {
    const bounds = getLogBoundsMs(log, nowMs);
    const durMin = bounds ? Math.max(1, Math.round((bounds.endMs - bounds.startMs) / 60000)) : log.durationMinutes || 0;
    const meta = ACTIVITY_META[log.activity];
    lines.push(
      [
        log.startAt.slice(0, 10),
        log.driverName,
        log.driverNif || '',
        log.cmtvdeNumber || '',
        meta.label,
        meta.licSymbol,
        log.startAt,
        log.endAt || 'EM_CURSO',
        durMin,
        formatMinutesHhMm(durMin),
        log.vehiclePlate || '',
        log.startKm ?? '',
        log.endKm ?? '',
        log.source,
        log.editedReason || '',
        log.notes || '',
      ]
        .map(escapeCsv)
        .join(';')
    );
  }
  return `\uFEFF${lines.join('\n')}`;
}
