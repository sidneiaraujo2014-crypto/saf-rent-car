import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Download,
  FileCheck2,
  Gauge,
  PauseCircle,
  Play,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Timer,
  Wrench,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import type { Client, DriverWorkActivity, Vehicle } from '../types/erp';
import {
  ACTIVITY_META,
  TVDE_CONTINUOUS_DRIVING_BREAK_MIN,
  TVDE_MAX_DRIVING_24H_MIN,
  TVDE_WEEKLY_DRIVING_LIMIT_MIN,
  TVDE_WEEKLY_WORK_LIMIT_MIN,
  buildOfficialLicHtml,
  computeDailySummary,
  computeMonthlyCalendarMap,
  computeRolling24hMetrics,
  computeWeeklySummary,
  formatLiveHhMmSs,
  formatMinutesHhMm,
  toLocalDateKey,
} from '../lib/driverTimeClockEngine';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface DriverTimeClockAppProps {
  driver: Client;
  assignedVehicle?: Vehicle | null;
  availableVehicles: Vehicle[];
}

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const WEEKDAY_LABELS_PT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function activityIcon(activity: DriverWorkActivity, className = 'h-5 w-5') {
  switch (activity) {
    case 'driving':
      return <Car className={className} />;
    case 'other_work':
      return <Wrench className={className} />;
    case 'availability':
      return <Timer className={className} />;
    case 'rest':
      return <Coffee className={className} />;
  }
}

export const DriverTimeClockApp: React.FC<DriverTimeClockAppProps> = ({
  driver,
  assignedVehicle,
  availableVehicles,
}) => {
  const {
    user,
    activeCompany,
    driverWorkLogs,
    startDriverWorkActivity,
    stopDriverWorkActivity,
  } = useErp();

  const [subTab, setSubTab] = useState<'clock' | 'calendar' | 'inspection'>('clock');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);

  // Vehicle handover / selection state
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(assignedVehicle?.id || '');
  const [kmInput, setKmInput] = useState<string>(
    assignedVehicle?.currentKm ? String(assignedVehicle.currentKm) : ''
  );
  const [notesInput, setNotesInput] = useState<string>('');
  const [showHandoverModal, setShowHandoverModal] = useState<'pickup' | 'return' | null>(null);
  const [pendingLimitConfirm, setPendingLimitConfirm] = useState<boolean>(false);

  // Calendar state
  const todayStr = toLocalDateKey(new Date(nowMs));
  const [selectedDateStr, setSelectedDateStr] = useState<string>(todayStr);
  const [calYear, setCalYear] = useState<number>(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState<number>(() => new Date().getMonth());

  // Inspection / LIC printable modal
  const [licPreviewHtml, setLicPreviewHtml] = useState<string | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);

  // PWA install prompt
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Filter logs strictly for this driver
  const myLogs = useMemo(
    () => driverWorkLogs.filter((l) => l.driverId === driver.id && !l.deletedAt),
    [driverWorkLogs, driver.id]
  );

  const rolling24h = useMemo(() => computeRolling24hMetrics(myLogs, nowMs), [myLogs, nowMs]);
  const weekly = useMemo(() => computeWeeklySummary(myLogs, nowMs), [myLogs, nowMs]);
  const todaySummary = useMemo(() => computeDailySummary(myLogs, todayStr, nowMs), [myLogs, todayStr, nowMs]);
  const selectedDaySummary = useMemo(
    () => computeDailySummary(myLogs, selectedDateStr, nowMs),
    [myLogs, selectedDateStr, nowMs]
  );
  const monthMap = useMemo(
    () => computeMonthlyCalendarMap(myLogs, calYear, calMonth, nowMs),
    [myLogs, calYear, calMonth, nowMs]
  );

  const activeLog = rolling24h.activeLog;

  // Keep selected vehicle synced with active log or assigned vehicle
  useEffect(() => {
    if (activeLog?.vehicleId) {
      setSelectedVehicleId(activeLog.vehicleId);
    } else if (assignedVehicle?.id && !selectedVehicleId) {
      setSelectedVehicleId(assignedVehicle.id);
      if (assignedVehicle.currentKm) setKmInput(String(assignedVehicle.currentKm));
    }
  }, [activeLog?.vehicleId, assignedVehicle?.id, assignedVehicle?.currentKm, selectedVehicleId]);

  const currentVehicle = useMemo(() => {
    const idToFind = activeLog?.vehicleId || selectedVehicleId || assignedVehicle?.id;
    return (
      availableVehicles.find((v) => v.id === idToFind) ||
      assignedVehicle ||
      null
    );
  }, [activeLog?.vehicleId, selectedVehicleId, assignedVehicle, availableVehicles]);

  const handleSwitchActivity = async (activity: DriverWorkActivity, forceOverLimit = false) => {
    if (busy) return;
    if (activeLog && activeLog.activity === activity) {
      setFeedback({ type: 'ok', text: `Já está em "${ACTIVITY_META[activity].label}".` });
      return;
    }
    if (activity === 'driving' && rolling24h.compliance === 'limit_reached' && !forceOverLimit) {
      setPendingLimitConfirm(true);
      return;
    }

    setBusy(true);
    setFeedback(null);
    setPendingLimitConfirm(false);
    try {
      const parsedKm = kmInput.trim() ? Number(kmInput.trim()) : currentVehicle?.currentKm;
      await startDriverWorkActivity({
        driverId: driver.id,
        driverName: driver.name,
        driverUserId: user?.uid,
        driverNif: driver.nif,
        cmtvdeNumber: driver.tvdeProfile?.tvdeCertificateNumber,
        vehicleId: currentVehicle?.id,
        vehiclePlate: currentVehicle?.plate || activeLog?.vehiclePlate,
        activity,
        startKm: Number.isFinite(parsedKm) && (parsedKm as number) >= 0 ? parsedKm : undefined,
        notes: notesInput.trim() || undefined,
        source: 'driver_app',
      });
      setNotesInput('');
      setFeedback({
        type: 'ok',
        text: `Atividade alterada para "${ACTIVITY_META[activity].label}" às ${new Date().toLocaleTimeString('pt-PT', {
          hour: '2-digit',
          minute: '2-digit',
        })}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível registar a atividade.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStopShift = async (endKmOverride?: number) => {
    if (!activeLog || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const parsedKm =
        endKmOverride !== undefined
          ? endKmOverride
          : kmInput.trim()
            ? Number(kmInput.trim())
            : undefined;
      await stopDriverWorkActivity({
        logId: activeLog.id,
        endKm: Number.isFinite(parsedKm) && (parsedKm as number) >= 0 ? parsedKm : undefined,
        notes: notesInput.trim() || undefined,
      });
      setShowHandoverModal(null);
      setNotesInput('');
      setFeedback({
        type: 'ok',
        text: 'Turno terminado e registo fechado com sucesso no Livrete Digital.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao terminar turno.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVehiclePickup = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = availableVehicles.find((v) => v.id === selectedVehicleId) || assignedVehicle;
    const parsedKm = kmInput.trim() ? Number(kmInput.trim()) : chosen?.currentKm;
    setBusy(true);
    setFeedback(null);
    try {
      await startDriverWorkActivity({
        driverId: driver.id,
        driverName: driver.name,
        driverUserId: user?.uid,
        driverNif: driver.nif,
        cmtvdeNumber: driver.tvdeProfile?.tvdeCertificateNumber,
        vehicleId: chosen?.id,
        vehiclePlate: chosen?.plate,
        activity: activeLog?.activity || 'availability',
        startKm: Number.isFinite(parsedKm) && (parsedKm as number) >= 0 ? parsedKm : undefined,
        notes: `Levantamento viatura ${chosen?.plate || ''}${notesInput.trim() ? ` · ${notesInput.trim()}` : ''}`.trim(),
        source: 'driver_app',
      });
      setShowHandoverModal(null);
      setNotesInput('');
      setFeedback({
        type: 'ok',
        text: `Viatura ${chosen?.plate || ''} levantada e associada ao turno atual.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erro ao registar levantamento da viatura.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenLicReport = (daysBack = 7) => {
    const endDate = new Date(nowMs);
    const startDate = new Date(nowMs - (daysBack - 1) * 24 * 60 * 60 * 1000);
    const periodStart = toLocalDateKey(startDate);
    const periodEnd = toLocalDateKey(endDate);
    const periodLogs = myLogs.filter((l) => {
      const d = l.startAt.slice(0, 10);
      return d >= periodStart && d <= periodEnd;
    });
    const html = buildOfficialLicHtml({
      companyName: activeCompany.tradeName || activeCompany.companyName,
      companyTaxId: activeCompany.taxId || '',
      companyAddress: activeCompany.address,
      driverName: driver.name,
      driverNif: driver.nif,
      cmtvdeNumber: driver.tvdeProfile?.tvdeCertificateNumber,
      periodStart,
      periodEnd,
      logs: periodLogs,
      rolling24h,
      weekly,
    });
    setLicPreviewHtml(html);
  };

  const handlePrintLic = () => {
    const frame = printFrameRef.current;
    if (!frame || !frame.contentWindow) return;
    frame.contentWindow.focus();
    frame.contentWindow.print();
  };

  const handleDownloadLicHtml = () => {
    if (!licPreviewHtml) return;
    const blob = new Blob([licPreviewHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LIC_TVDE_${driver.name.replace(/\s+/g, '_')}_${todayStr}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleInstallPwa = async () => {
    if (installEvent) {
      await installEvent.prompt();
      await installEvent.userChoice;
      setInstallEvent(null);
    } else {
      setShowInstallGuide((prev) => !prev);
    }
  };

  // Build calendar grid cells (Monday-first)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(calYear, calMonth, 1);
    const leadingBlanks = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<{ dateStr: string | null; dayNum?: number }> = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push({ dateStr: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateStr: `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  }, [calYear, calMonth]);

  const progressColor =
    rolling24h.compliance === 'limit_reached'
      ? 'bg-rose-500'
      : rolling24h.compliance === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <div className="space-y-4">
      {/* Top App Bar (Mobile-First Livrete Style) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C6A15B]/30 bg-zinc-950 p-4 text-white shadow-lg">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#9E7B33] text-zinc-950 shadow">
            <Clock className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-white">
                Livrete Digital TVDE — Controlo de Horas
              </h2>
              <span className="rounded-md border border-[#C6A15B]/40 bg-[#C6A15B]/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#E5C77B]">
                Portaria 7/2022
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              {driver.name} · {activeCompany.tradeName || activeCompany.companyName}
              {driver.tvdeProfile?.tvdeCertificateNumber
                ? ` · CMTVDE ${driver.tvdeProfile.tvdeCertificateNumber}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleInstallPwa}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-[#C6A15B] hover:text-[#E5C77B] cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5 text-[#C6A15B]" />
            Instalar no Telemóvel
          </button>
          <button
            type="button"
            onClick={() => handleOpenLicReport(7)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#C6A15B] px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-[#d8b46a] cursor-pointer"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Modo Fiscalização (ACT/IMT)
          </button>
        </div>
      </div>

      {/* PWA Install Guide Banner */}
      {showInstallGuide && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-[#C6A15B]/40 bg-[#C6A15B]/10 p-3.5 text-xs text-zinc-800 dark:text-zinc-200">
          <div className="space-y-1">
            <div className="font-semibold text-[#A47E34] dark:text-[#E5C77B]">
              Como instalar a App Controlador de Horas no telemóvel (Android / iPhone):
            </div>
            <p>
              <strong>Android (Chrome):</strong> Toque no menu <strong>⋮</strong> no canto superior direito →{' '}
              <strong>&quot;Instalar aplicação&quot;</strong> ou <strong>&quot;Adicionar ao ecrã principal&quot;</strong>.
            </p>
            <p>
              <strong>iPhone (Safari):</strong> Toque no botão <strong>Partilhar (↑)</strong> →{' '}
              <strong>&quot;Ecrã principal&quot;</strong> → <strong>Adicionar</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowInstallGuide(false)}
            className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Segmented Navigation (Relógio | Calendário | Fiscalização) */}
      <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-200 bg-white p-1.5 dark:border-zinc-800 dark:bg-zinc-900/70">
        {[
          { id: 'clock' as const, label: 'Relógio & Turno', icon: Play },
          { id: 'calendar' as const, label: 'Calendário & Registos', icon: Calendar },
          { id: 'inspection' as const, label: 'Fiscalização LIC', icon: ShieldCheck },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition cursor-pointer ${
                isActive
                  ? 'bg-[#C6A15B] text-zinc-950 shadow-sm'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'err'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
              : feedback.type === 'warn'
                ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="ml-2 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ==================== TAB 1: LIVE CLOCK & ACTIVITY SWITCHER ==================== */}
      {subTab === 'clock' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left / Main Mobile Control Card */}
          <div className="space-y-4 lg:col-span-7">
            {/* Live Stopwatch Hero */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-3 w-3 rounded-full ${
                      activeLog ? 'animate-pulse bg-emerald-500' : 'bg-zinc-400'
                    }`}
                  />
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Atividade Atual
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {currentVehicle ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#C6A15B]/40 bg-[#C6A15B]/10 px-2.5 py-1 font-mono text-xs font-bold text-[#9A742B] dark:text-[#E5C77B]">
                      <Car className="h-3.5 w-3.5" />
                      {currentVehicle.plate}
                    </span>
                  ) : (
                    <span className="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs text-zinc-500 dark:border-zinc-700">
                      Sem viatura selecionada
                    </span>
                  )}
                </div>
              </div>

              {/* Big Live Status & Timer */}
              <div className="my-5 text-center">
                <div className="inline-flex items-center gap-2 text-lg font-bold text-zinc-900 dark:text-white">
                  {activeLog ? (
                    <>
                      {activityIcon(activeLog.activity, 'h-6 w-6 text-[#C6A15B]')}
                      <span>{ACTIVITY_META[activeLog.activity].label}</span>
                    </>
                  ) : (
                    <>
                      <PauseCircle className="h-6 w-6 text-zinc-400" />
                      <span className="text-zinc-500">Fora de Serviço (Turno Fechado)</span>
                    </>
                  )}
                </div>
                <div className="mt-2 font-mono text-5xl font-extrabold tracking-tight text-zinc-950 dark:text-white sm:text-6xl">
                  {activeLog ? formatLiveHhMmSs(activeLog.startAt, nowMs) : '00:00:00'}
                </div>
                <div className="mt-2 text-xs text-zinc-500">
                  {activeLog
                    ? `Iniciado às ${new Date(activeLog.startAt).toLocaleTimeString('pt-PT', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}${activeLog.startKm ? ` · Odómetro: ${activeLog.startKm.toLocaleString('pt-PT')} km` : ''}`
                    : 'Toque num botão abaixo para iniciar o seu turno de trabalho TVDE.'}
                </div>
              </div>

              {/* Legal 10h / 24h Alert Banners */}
              {rolling24h.compliance === 'limit_reached' && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <strong>Limite legal de 10h00 em 24h atingido!</strong> Condução acumulada de{' '}
                    <strong>{formatMinutesHhMm(rolling24h.drivingMin)}</strong>. Deve iniciar pausa/repouso obrigatório
                    nos termos do Art. 13.º da Lei n.º 45/2018.
                  </div>
                </div>
              )}

              {rolling24h.needsBreakAlert && rolling24h.compliance !== 'limit_reached' && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <strong>Pausa recomendada!</strong> Atingiu{' '}
                    <strong>{formatMinutesHhMm(rolling24h.continuousDrivingMin)}</strong> de condução contínua
                    (referência 04h30). Faça uma pausa mínima de 30 minutos.
                  </div>
                </div>
              )}

              {/* Over-limit confirmation guard */}
              {pendingLimitConfirm && (
                <div className="mb-4 rounded-xl border border-rose-500 bg-rose-950/80 p-3.5 text-xs text-white">
                  <p className="font-semibold">
                    Atenção: já atingiu 10h00 de condução nas últimas 24 horas. Deseja realmente registar condução?
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleSwitchActivity('rest')}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-zinc-950 cursor-pointer"
                    >
                      Iniciar Repouso (Recomendado)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchActivity('driving', true)}
                      className="rounded-lg border border-rose-400 px-3 py-1.5 font-semibold text-rose-200 cursor-pointer"
                    >
                      Registar mesmo assim
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingLimitConfirm(false)}
                      className="rounded-lg px-2 py-1.5 text-zinc-300 hover:underline cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {/* 4 Big Official Portuguese LIC State Buttons */}
              <div className="grid grid-cols-2 gap-3">
                {(['driving', 'other_work', 'availability', 'rest'] as DriverWorkActivity[]).map((act) => {
                  const meta = ACTIVITY_META[act];
                  const isCurrent = activeLog?.activity === act;
                  return (
                    <button
                      key={act}
                      type="button"
                      disabled={busy || isCurrent}
                      onClick={() => handleSwitchActivity(act)}
                      className={`group flex flex-col items-start justify-between rounded-2xl border p-4 text-left transition cursor-pointer disabled:cursor-default ${
                        isCurrent
                          ? meta.activeCardClass
                          : 'border-zinc-200 bg-zinc-50 text-zinc-900 hover:border-[#C6A15B] hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-[#C6A15B]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        {activityIcon(act, 'h-6 w-6')}
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            isCurrent
                              ? 'bg-black/20 text-white'
                              : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {isCurrent ? 'EM CURSO' : meta.licSymbol}
                        </span>
                      </div>
                      <div className="mt-3">
                        <div className="text-sm font-bold">{meta.label}</div>
                        <div
                          className={`mt-0.5 text-[11px] leading-snug ${
                            isCurrent ? 'opacity-90' : 'text-zinc-500'
                          }`}
                        >
                          {meta.shortLabel === 'Conduzir'
                            ? 'Conta para limite 10h/24h'
                            : meta.shortLabel === 'Outros Trab.'
                              ? 'Carreg., lavagem, oficina'
                              : meta.shortLabel === 'Disponível'
                                ? 'Em espera de viagem'
                                : 'Pausa / descanso'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Vehicle Pickup / Return & End Shift Bar */}
              <div className="mt-4 grid grid-cols-1 gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setKmInput(currentVehicle?.currentKm ? String(currentVehicle.currentKm) : '');
                    setShowHandoverModal('pickup');
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-800 transition hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 cursor-pointer"
                >
                  <Car className="h-4 w-4 text-[#C6A15B]" />
                  {currentVehicle ? `Trocar / Registar Km (${currentVehicle.plate})` : 'Levantar Viatura'}
                </button>

                <button
                  type="button"
                  disabled={!activeLog || busy}
                  onClick={() => {
                    setKmInput(currentVehicle?.currentKm ? String(currentVehicle.currentKm) : '');
                    setShowHandoverModal('return');
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/20 disabled:opacity-40 dark:text-rose-300 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Terminar Turno / Devolver Viatura
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Legal Meters + Today's Timeline */}
          <div className="space-y-4 lg:col-span-5">
            {/* 10h / 24h Legal Compliance Card */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/80">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Controlo Legal TVDE (Últimas 24h)
                </h3>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                    rolling24h.compliance === 'limit_reached'
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      : rolling24h.compliance === 'warning'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {rolling24h.compliance === 'ok' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  {rolling24h.compliance === 'limit_reached'
                    ? 'Limite Atingido'
                    : rolling24h.compliance === 'warning'
                      ? 'Atenção'
                      : 'Conforme'}
                </span>
              </div>

              <div className="mt-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-mono text-2xl font-bold text-zinc-900 dark:text-white">
                    {formatMinutesHhMm(rolling24h.drivingMin)}
                  </span>
                  <span className="text-xs text-zinc-500">
                    de {formatMinutesHhMm(TVDE_MAX_DRIVING_24H_MIN)} · Restam{' '}
                    <strong className="text-zinc-900 dark:text-zinc-100">
                      {formatMinutesHhMm(rolling24h.remainingDrivingMin)}
                    </strong>
                  </span>
                </div>
                <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                    style={{ width: `${rolling24h.drivingPercentOfLimit}%` }}
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950">
                  <div className="text-[11px] text-zinc-500">Condução Contínua</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {formatMinutesHhMm(rolling24h.continuousDrivingMin)}{' '}
                    <span className="text-[10px] font-normal text-zinc-500">
                      / {formatMinutesHhMm(TVDE_CONTINUOUS_DRIVING_BREAK_MIN)}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950">
                  <div className="text-[11px] text-zinc-500">Outros + Disp. (24h)</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {formatMinutesHhMm(rolling24h.otherWorkMin + rolling24h.availabilityMin)}
                  </div>
                </div>
                <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950">
                  <div className="text-[11px] text-zinc-500">Condução Semanal</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {formatMinutesHhMm(weekly.drivingMin)}{' '}
                    <span className="text-[10px] font-normal text-zinc-500">
                      / {formatMinutesHhMm(TVDE_WEEKLY_DRIVING_LIMIT_MIN)}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-950">
                  <div className="text-[11px] text-zinc-500">Trabalho Semanal</div>
                  <div className="mt-0.5 font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {formatMinutesHhMm(weekly.totalWorkMin)}{' '}
                    <span className="text-[10px] font-normal text-zinc-500">
                      / {formatMinutesHhMm(TVDE_WEEKLY_WORK_LIMIT_MIN)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Today's Timeline Card */}
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/80">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Registos de Hoje ({todayStr})
                </h3>
                <span className="font-mono text-xs font-semibold text-[#C6A15B]">
                  {formatMinutesHhMm(todaySummary.drivingMin)} condução
                </span>
              </div>
              {todaySummary.entries.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-500">
                  Ainda não existem registos hoje. Inicie o turno no painel ao lado.
                </p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {todaySummary.entries.map((entry) => {
                    const meta = ACTIVITY_META[entry.log.activity];
                    return (
                      <div
                        key={`${entry.log.id}_${entry.clippedStartMs}`}
                        className="flex items-center justify-between rounded-xl border border-zinc-200 px-3 py-2.5 text-xs dark:border-zinc-800"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: meta.dotColor }}
                          />
                          <div>
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {meta.label}
                              {entry.log.vehiclePlate ? (
                                <span className="ml-1.5 font-mono text-[11px] text-[#C6A15B]">
                                  · {entry.log.vehiclePlate}
                                </span>
                              ) : null}
                            </div>
                            <div className="font-mono text-[11px] text-zinc-500">
                              {entry.startTimeLabel} → {entry.endTimeLabel}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-zinc-800 dark:text-zinc-200">
                          {formatMinutesHhMm(entry.clippedMinutes)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: MONTHLY CALENDAR & DAILY TIMELINE ==================== */}
      {subTab === 'calendar' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Monthly Calendar */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/80 lg:col-span-6">
            <div className="mb-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  if (calMonth === 0) {
                    setCalMonth(11);
                    setCalYear((y) => y - 1);
                  } else {
                    setCalMonth((m) => m - 1);
                  }
                }}
                className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="text-sm font-bold text-zinc-900 dark:text-white">
                {MONTH_NAMES_PT[calMonth]} {calYear}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (calMonth === 11) {
                    setCalMonth(0);
                    setCalYear((y) => y + 1);
                  } else {
                    setCalMonth((m) => m + 1);
                  }
                }}
                className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-zinc-500">
              {WEEKDAY_LABELS_PT.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            <div className="mt-1 grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell, idx) => {
                if (!cell.dateStr) {
                  return <div key={`blank_${idx}`} className="h-12" />;
                }
                const stat = monthMap[cell.dateStr];
                const isSelected = cell.dateStr === selectedDateStr;
                const isToday = cell.dateStr === todayStr;
                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setSelectedDateStr(cell.dateStr!)}
                    className={`flex h-12 flex-col items-center justify-center rounded-xl border text-xs transition cursor-pointer ${
                      isSelected
                        ? 'border-[#C6A15B] bg-[#C6A15B] font-bold text-zinc-950'
                        : isToday
                          ? 'border-[#C6A15B]/60 bg-[#C6A15B]/10 font-semibold text-zinc-900 dark:text-white'
                          : 'border-zinc-200 bg-zinc-50/70 text-zinc-700 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300'
                    }`}
                  >
                    <span>{cell.dayNum}</span>
                    {stat?.hasLogs && (
                      <span
                        className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                          stat.exceeded
                            ? 'bg-rose-500'
                            : stat.warning
                              ? 'bg-amber-500'
                              : isSelected
                                ? 'bg-zinc-950'
                                : 'bg-emerald-500'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Details */}
          <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/80 lg:col-span-6">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
                  Detalhe do Dia — {selectedDateStr}
                </h3>
                <p className="text-xs text-zinc-500">
                  {selectedDaySummary.plates.length > 0
                    ? `Viaturas: ${selectedDaySummary.plates.join(', ')}`
                    : 'Sem viaturas registadas neste dia'}
                  {selectedDaySummary.totalKm > 0 ? ` · ${selectedDaySummary.totalKm} km` : ''}
                </p>
              </div>
              {selectedDaySummary.exceeded10h && (
                <span className="rounded-md bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-600">
                  &gt; 10h Condução
                </span>
              )}
            </div>

            <div className="my-4 grid grid-cols-4 gap-2 text-center text-xs">
              <div className="rounded-xl bg-emerald-500/10 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                  Condução
                </div>
                <div className="mt-0.5 font-mono font-bold text-zinc-900 dark:text-white">
                  {formatMinutesHhMm(selectedDaySummary.drivingMin)}
                </div>
              </div>
              <div className="rounded-xl bg-amber-500/10 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-400">
                  Outros
                </div>
                <div className="mt-0.5 font-mono font-bold text-zinc-900 dark:text-white">
                  {formatMinutesHhMm(selectedDaySummary.otherWorkMin)}
                </div>
              </div>
              <div className="rounded-xl bg-sky-500/10 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-sky-700 dark:text-sky-400">
                  Disponível
                </div>
                <div className="mt-0.5 font-mono font-bold text-zinc-900 dark:text-white">
                  {formatMinutesHhMm(selectedDaySummary.availabilityMin)}
                </div>
              </div>
              <div className="rounded-xl bg-zinc-500/10 p-2.5">
                <div className="text-[10px] font-semibold uppercase text-zinc-600 dark:text-zinc-400">
                  Repouso
                </div>
                <div className="mt-0.5 font-mono font-bold text-zinc-900 dark:text-white">
                  {formatMinutesHhMm(selectedDaySummary.restMin)}
                </div>
              </div>
            </div>

            <div className="max-h-72 space-y-2 overflow-y-auto">
              {selectedDaySummary.entries.length === 0 ? (
                <p className="py-6 text-center text-xs text-zinc-500">
                  Sem registos de atividade para {selectedDateStr}.
                </p>
              ) : (
                selectedDaySummary.entries.map((entry) => {
                  const meta = ACTIVITY_META[entry.log.activity];
                  return (
                    <div
                      key={`${entry.log.id}_${entry.clippedStartMs}`}
                      className="rounded-xl border border-zinc-200 p-3 text-xs dark:border-zinc-800"
                    >
                      <div className="flex items-center justify-between">
                        <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${meta.badgeClass}`}>
                          {meta.licSymbol} · {meta.label}
                        </span>
                        <span className="font-mono font-bold">
                          {entry.startTimeLabel} → {entry.endTimeLabel} ({formatMinutesHhMm(entry.clippedMinutes)})
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                        {entry.log.vehiclePlate && <span>Viatura: {entry.log.vehiclePlate}</span>}
                        {entry.log.startKm != null && (
                          <span>
                            Km: {entry.log.startKm}
                            {entry.log.endKm != null ? ` → ${entry.log.endKm}` : ''}
                          </span>
                        )}
                        {entry.log.editedReason && (
                          <span className="text-amber-600 dark:text-amber-400">
                            Retificado: {entry.log.editedReason}
                          </span>
                        )}
                        {entry.log.notes && <span>Nota: {entry.log.notes}</span>}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: FISCALIZAÇÃO (ACT / IMT / GNR / PSP) ==================== */}
      {subTab === 'inspection' && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/80">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-white">
                Apresentação em Fiscalização Rodoviária (ACT / IMT / GNR / PSP)
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Registo eletrónico de tempos de trabalho nos termos da Lei n.º 45/2018 (Art. 13.º) e Portaria n.º 7/2022.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleOpenLicReport(7)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Folha LIC (Últimos 7 dias)
              </button>
              <button
                type="button"
                onClick={() => handleOpenLicReport(28)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-800 hover:border-[#C6A15B] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 cursor-pointer"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#C6A15B]" />
                Folha LIC (Últimos 28 dias)
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            <div className="rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Operador TVDE
              </div>
              <div className="mt-1 font-bold text-zinc-900 dark:text-white">
                {activeCompany.tradeName || activeCompany.companyName}
              </div>
              <div className="text-zinc-500">NIPC: {activeCompany.taxId || '—'}</div>
            </div>
            <div className="rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Identificação do Motorista
              </div>
              <div className="mt-1 font-bold text-zinc-900 dark:text-white">{driver.name}</div>
              <div className="text-zinc-500">
                NIF: {driver.nif || '—'} · CMTVDE: {driver.tvdeProfile?.tvdeCertificateNumber || '—'}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 p-3.5 dark:border-zinc-800">
              <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                Estado Atual (Últimas 24h)
              </div>
              <div className="mt-1 font-mono text-base font-bold text-zinc-900 dark:text-white">
                {formatMinutesHhMm(rolling24h.drivingMin)} / 10h00m
              </div>
              <div className="text-zinc-500">
                Atividade: {activeLog ? ACTIVITY_META[activeLog.activity].label : 'Fora de Serviço'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: LEVANTAR / DEVOLVER VIATURA ==================== */}
      {showHandoverModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-5 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Gauge className="h-4 w-4 text-[#C6A15B]" />
                {showHandoverModal === 'pickup'
                  ? 'Levantar / Trocar Viatura do Turno'
                  : 'Terminar Turno & Devolver Viatura'}
              </h3>
              <button
                type="button"
                onClick={() => setShowHandoverModal(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {showHandoverModal === 'pickup' ? (
              <form onSubmit={handleConfirmVehiclePickup} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-medium text-zinc-400">Viatura</label>
                  <select
                    value={selectedVehicleId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedVehicleId(nextId);
                      const v = availableVehicles.find((item) => item.id === nextId);
                      if (v?.currentKm) setKmInput(String(v.currentKm));
                    }}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  >
                    <option value="">Selecionar viatura...</option>
                    {availableVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} — {v.brand} {v.model} ({(v.currentKm || 0).toLocaleString('pt-PT')} km)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-400">Quilometragem Atual (Km)</label>
                  <input
                    type="number"
                    min={0}
                    value={kmInput}
                    onChange={(e) => setKmInput(e.target.value)}
                    placeholder="Ex.: 124500"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-400">Observações (Opcional)</label>
                  <input
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Ex.: Início turno manhã, bateria 95%"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowHandoverModal(null)}
                    className="rounded-xl border border-zinc-700 px-4 py-2 font-semibold text-zinc-300 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-[#C6A15B] px-4 py-2 font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer"
                  >
                    {busy ? 'A guardar...' : 'Confirmar Levantamento'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-4 space-y-3 text-xs">
                <p className="text-zinc-300">
                  Ao confirmar, a atividade atual (<strong>{activeLog ? ACTIVITY_META[activeLog.activity].label : '—'}</strong>) será
                  encerrada no Livrete Digital com a hora exata e quilometragem final.
                </p>
                <div>
                  <label className="mb-1 block font-medium text-zinc-400">Quilometragem Final (Km)</label>
                  <input
                    type="number"
                    min={0}
                    value={kmInput}
                    onChange={(e) => setKmInput(e.target.value)}
                    placeholder="Ex.: 124810"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-zinc-400">Notas de Fim de Turno (Opcional)</label>
                  <input
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Ex.: Viatura estacionada no parque, sem anomalias"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-white"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowHandoverModal(null)}
                    className="rounded-xl border border-zinc-700 px-4 py-2 font-semibold text-zinc-300 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStopShift(kmInput.trim() ? Number(kmInput.trim()) : undefined)}
                    className="rounded-xl bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500 cursor-pointer"
                  >
                    {busy ? 'A encerrar...' : 'Encerrar Turno Agora'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL: OFFICIAL LIC INSPECTION PREVIEW & PRINT ==================== */}
      {licPreviewHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700 bg-zinc-950 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3 text-white">
              <div className="flex items-center gap-2 text-sm font-bold">
                <FileCheck2 className="h-4 w-4 text-[#C6A15B]" />
                Folha Oficial LIC — Fiscalização TVDE (Portaria n.º 7/2022)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintLic}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#d8b46a] cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Imprimir / Guardar PDF
                </button>
                <button
                  type="button"
                  onClick={handleDownloadLicHtml}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#C6A15B] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descarregar Ficheiro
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
