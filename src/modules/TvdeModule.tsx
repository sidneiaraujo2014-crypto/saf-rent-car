import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  CalendarClock,
  Car,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  History,
  Layers,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Plus,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserCheck,
  Wallet,
  X,
  Table2,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency, translations } from '../i18n/translations';
import {
  Client,
  ClientStatus,
  DriverSettlement,
  DriverVehicleAssignment,
  ModuleId,
  PaymentMethod,
  SettlementStatus,
  TvdeBillingModel,
  TvdeEarning,
  TvdePlatform,
  TvdeStatus,
} from '../types/erp';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { exportDriverStatementPDF } from '../lib/exportUtils';
import { formatSaveError } from '../lib/firebase';
import {
  addMonthsToDate,
  compressImageToDataUrl,
  isSafeImageSrc,
  validateIban,
  validatePortugueseNif,
} from '../lib/validators';

import { TvdeAcertosPanel } from '../components/TvdeAcertosAndImportsPanels';
import { getOperationalRecordDate } from '../lib/fleetConnectorsEngine';
import { TvdeHoursMonitorPanel } from '../components/TvdeHoursMonitorPanel';
import { TvdeDriversOperationalTable } from '../components/TvdeDriversOperationalTable';
import { TvdePerformancePanel } from '../components/TvdePerformancePanel';
import { TvdeSialovHub } from '../components/TvdeSialovHub';
import { NationalitySelect, SmartIbanInput } from '../components/SmartIdentityInputs';

type TvdeTab =
  | 'contratos_tvde'
  | 'acertos_painel'
  | 'performance'
  | 'livrete_horas'
  | 'drivers'
  | 'vehicles_history'
  | 'settlements'
  | 'earnings';

const formatDateTimeLocal = (d = new Date()) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatDisplayDateTime = (iso?: string) => {
  if (!iso) return 'Em curso';
  return iso.replace('T', ' ');
};

export const TvdeModule: React.FC<{
  initialFilter?: Record<string, string>;
  highlightId?: string;
  onNavigateModule?: (moduleId: ModuleId, filterPreset?: Record<string, string>, highlightId?: string) => void;
}> = ({ initialFilter, highlightId, onNavigateModule }) => {
  const {
    tvdeEarnings,
    vehicles,
    clients,
    contracts,
    transactions,
    bankAccounts,
    integrationRecords,
    trafficFinesTolls,
    driverAssignments,
    driverSettlements,
    canWrite,
    hasPermission,
    checkVehicleInsuranceCoverage,
    saveClient,
    deleteClient,
    saveTvdeEarning,
    deleteTvdeEarning,
    assignDriverVehicle,
    endDriverVehicleAssignment,
    deleteDriverVehicleAssignment,
    saveDriverSettlement,
    approveDriverSettlement,
    recordDriverSettlementPayment,
    closeDriverSettlementWeek,
    reopenDriverSettlementWeek,
    deleteDriverSettlement,
    getNextClientCode,
    getIdToken,
    language,
    activeCompany,
  } = useErp();

  const canApproveTvde = hasPermission('tvde', 'approve');
  const [moduleBanner, setModuleBanner] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  const t = translations[language];
  const cur = activeCompany.currency || 'EUR';

  const [activeTab, setActiveTab] = useState<TvdeTab>(
    initialFilter?.periodStart ? 'acertos_painel' : 'contratos_tvde'
  );
  useEffect(() => {
    if (initialFilter?.periodStart) {
      setActiveTab('acertos_painel');
    }
  }, [initialFilter?.periodStart]);
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [assignmentDriverFilter, setAssignmentDriverFilter] = useState<string>('all');
  const [settlementDriverFilter, setSettlementDriverFilter] = useState<string>('all');

  const todayStr = new Date().toISOString().slice(0, 10);
  const weekAgoStr = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

  // All TVDE drivers (clients with type 'driver' | 'both')
  const drivers = useMemo(
    () => clients.filter((c) => c.type === 'driver' || c.type === 'both'),
    [clients]
  );
  const selectableDrivers = drivers.length > 0 ? drivers : clients;

  // ==================== 1. DRIVER MODAL STATE ====================
  const [driverModalOpen, setDriverModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Client | null>(null);
  const [driverSaving, setDriverSaving] = useState(false);
  const [driverOcrLoading, setDriverOcrLoading] = useState(false);
  const [driverFeedback, setDriverFeedback] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  const makeEmptyDriverForm = () => ({
    clientCode: getNextClientCode(true),
    name: '',
    nif: '',
    cpfCnpj: '',
    nationality: activeCompany.country === 'BR' ? 'Brasileira' : 'Portuguesa',
    birthDate: '',
    phone: '',
    whatsapp: '',
    email: '',
    address: '',
    postalCode: '',
    iban: '',
    photoUrl: '',
    status: 'active' as ClientStatus,
    notes: '',
    // Driving license
    licenseNumber: '',
    licenseCategories: 'B',
    licenseExpiry: '',
    // TVDE Profile
    uberCode: '',
    boltCode: '',
    uberEatsCode: '',
    tvdeCertificateNumber: '',
    tvdeCertificateExpiry: '',
    criminalRecordRef: '',
    criminalRecordIssueDate: '',
    criminalRecordValidityMonths: 3,
    criminalRecordExpiry: '',
    activeContractId: '',
    currentVehicleId: '',
    billingModel: 'commission' as TvdeBillingModel,
    commissionPct: 50,
    companyPct: 50,
    weeklyRent: 0,
    accumulatedBalance: 0,
    platformCommissionAlreadyDeducted: true,
    deductFuelPct: 100,
    deductViaVerdePct: 100,
    deductFinesAuto: true,
  });

  const [driverForm, setDriverForm] = useState(makeEmptyDriverForm);

  const openNewDriver = () => {
    setEditingDriver(null);
    setDriverForm(makeEmptyDriverForm());
    setDriverFeedback(null);
    setDriverModalOpen(true);
  };

  const openEditDriver = (d: Client) => {
    setEditingDriver(d);
    const tp = d.tvdeProfile || {};
    setDriverForm({
      clientCode: d.clientCode || getNextClientCode(true),
      name: d.name,
      nif: d.nif || '',
      cpfCnpj: d.cpfCnpj || '',
      nationality: d.nationality || (activeCompany.country === 'BR' ? 'Brasileira' : 'Portuguesa'),
      birthDate: d.birthDate || '',
      phone: d.phone || '',
      whatsapp: d.whatsapp || '',
      email: d.email || '',
      address: d.address || '',
      postalCode: d.postalCode || '',
      iban: d.iban || '',
      photoUrl: d.photoUrl || '',
      status: d.status,
      notes: d.notes || '',
      licenseNumber: d.drivingLicense?.number || d.licenseNumber || '',
      licenseCategories: d.drivingLicense?.categories || 'B',
      licenseExpiry: d.drivingLicense?.expiryDate || d.licenseExpiry || '',
      uberCode: tp.uberCode || '',
      boltCode: tp.boltCode || '',
      uberEatsCode: tp.uberEatsCode || '',
      tvdeCertificateNumber: tp.tvdeCertificateNumber || '',
      tvdeCertificateExpiry: tp.tvdeCertificateExpiry || '',
      criminalRecordRef: tp.criminalRecordRef || '',
      criminalRecordIssueDate: tp.criminalRecordIssueDate || '',
      criminalRecordValidityMonths: tp.criminalRecordValidityMonths ?? 3,
      criminalRecordExpiry: tp.criminalRecordExpiry || '',
      activeContractId: tp.activeContractId || '',
      currentVehicleId: tp.currentVehicleId || '',
      billingModel: tp.billingModel || 'commission',
      commissionPct: tp.commissionPct ?? 50,
      companyPct: tp.companyPct ?? 50,
      weeklyRent: tp.weeklyRent ?? 0,
      accumulatedBalance: tp.accumulatedBalance ?? 0,
      platformCommissionAlreadyDeducted: tp.platformCommissionAlreadyDeducted ?? true,
      deductFuelPct: tp.deductFuelPct ?? 100,
      deductViaVerdePct: tp.deductViaVerdePct ?? 100,
      deductFinesAuto: tp.deductFinesAuto ?? true,
    });
    setDriverFeedback(null);
    setDriverModalOpen(true);
  };

  const handleDriverDocOcr = async (
    file: File | undefined,
    docKind: 'tvde_certificate' | 'criminal_record' | 'driving_license'
  ) => {
    if (!file) return;
    setDriverOcrLoading(true);
    setDriverFeedback(null);
    try {
      const { mimeType, base64 } = await compressImageToDataUrl(file, 960, 0.78);
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/ocr/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ documentKind: docKind, mimeType, imageBase64: base64 }),
      });
      const json = (await resp.json()) as { ok?: boolean; extracted?: Record<string, string>; error?: string };
      if (!resp.ok || !json.ok || !json.extracted) {
        throw new Error(json.error || 'Falha na leitura OCR do documento.');
      }
      const ex = json.extracted;
      setDriverForm((prev) => {
        const nextIssue = ex.criminalRecordIssueDate || prev.criminalRecordIssueDate;
        const computedCrimExp = nextIssue
          ? addMonthsToDate(nextIssue, prev.criminalRecordValidityMonths || 3)
          : prev.criminalRecordExpiry;
        return {
          ...prev,
          name: ex.fullName || prev.name,
          nif: ex.taxId || prev.nif,
          licenseNumber: ex.licenseNumber || prev.licenseNumber,
          licenseCategories: ex.licenseCategories || prev.licenseCategories,
          licenseExpiry: ex.licenseExpiryDate || prev.licenseExpiry,
          tvdeCertificateNumber: ex.tvdeCertificateNumber || prev.tvdeCertificateNumber,
          tvdeCertificateExpiry: ex.tvdeCertificateExpiry || prev.tvdeCertificateExpiry,
          criminalRecordRef: ex.criminalRecordRef || prev.criminalRecordRef,
          criminalRecordIssueDate: nextIssue,
          criminalRecordExpiry: computedCrimExp,
        };
      });
      setDriverFeedback({ kind: 'ok', msg: 'Leitura OCR concluída e aplicada à ficha do motorista.' });
    } catch (err) {
      setDriverFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro no OCR.',
      });
    } finally {
      setDriverOcrLoading(false);
    }
  };

  const handleDriverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driverForm.name.trim()) return;
    setDriverSaving(true);
    try {
      const selectedVeh = vehicles.find((v) => v.id === driverForm.currentVehicleId);
      await saveClient(
        {
          clientCode: driverForm.clientCode,
          entityKind: 'individual',
          name: driverForm.name,
          type: editingDriver?.type === 'both' ? 'both' : 'driver',
          nif: driverForm.nif,
          cpfCnpj: driverForm.cpfCnpj,
          nationality: driverForm.nationality,
          birthDate: driverForm.birthDate,
          phone: driverForm.phone,
          whatsapp: driverForm.whatsapp,
          email: driverForm.email,
          address: driverForm.address,
          postalCode: driverForm.postalCode,
          iban: driverForm.iban,
          photoUrl: driverForm.photoUrl,
          licenseNumber: driverForm.licenseNumber,
          licenseExpiry: driverForm.licenseExpiry,
          idDocument: editingDriver?.idDocument,
          drivingLicense: {
            ...(editingDriver?.drivingLicense || {}),
            number: driverForm.licenseNumber,
            categories: driverForm.licenseCategories,
            expiryDate: driverForm.licenseExpiry,
          },
          attachments: editingDriver?.attachments,
          tvdeProfile: {
            uberCode: driverForm.uberCode.trim(),
            boltCode: driverForm.boltCode.trim(),
            uberEatsCode: driverForm.uberEatsCode.trim(),
            tvdeCertificateNumber: driverForm.tvdeCertificateNumber.trim(),
            tvdeCertificateExpiry: driverForm.tvdeCertificateExpiry,
            criminalRecordRef: driverForm.criminalRecordRef.trim(),
            criminalRecordIssueDate: driverForm.criminalRecordIssueDate,
            criminalRecordValidityMonths: Number(driverForm.criminalRecordValidityMonths) || 3,
            criminalRecordExpiry: driverForm.criminalRecordExpiry,
            activeContractId: driverForm.activeContractId,
            currentVehicleId: selectedVeh?.id || '',
            currentVehiclePlate: selectedVeh?.plate || '',
            billingModel: driverForm.billingModel,
            commissionPct: Number(driverForm.commissionPct) || 0,
            companyPct: Number(driverForm.companyPct) || 0,
            weeklyRent: Number(driverForm.weeklyRent) || 0,
            accumulatedBalance: Number(driverForm.accumulatedBalance) || 0,
            platformCommissionAlreadyDeducted: driverForm.platformCommissionAlreadyDeducted,
            deductFuelPct: Number(driverForm.deductFuelPct) ?? 100,
            deductViaVerdePct: Number(driverForm.deductViaVerdePct) ?? 100,
            deductFinesAuto: driverForm.deductFinesAuto,
          },
          status: driverForm.status,
          notes: driverForm.notes,
        },
        editingDriver?.id
      );
      setDriverModalOpen(false);
    } catch (err) {
      setDriverFeedback({
        kind: 'err',
        msg: formatSaveError(err, 'Não foi possível guardar a ficha do motorista na base de dados.'),
      });
    } finally {
      setDriverSaving(false);
    }
  };

  // ==================== 2. VEHICLE ASSIGNMENT (DATE & TIME) MODAL ====================
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignForm, setAssignForm] = useState({
    driverId: '',
    vehicleId: '',
    startDateTime: formatDateTimeLocal(),
    startKm: 0,
    notes: '',
  });

  const [endAssignTarget, setEndAssignTarget] = useState<DriverVehicleAssignment | null>(null);
  const [endAssignDateTime, setEndAssignDateTime] = useState(formatDateTimeLocal());
  const [endAssignKm, setEndAssignKm] = useState(0);

  const [assignError, setAssignError] = useState<string | null>(null);

  const openAssignModal = (presetDriverId?: string) => {
    const drvId = presetDriverId || selectableDrivers[0]?.id || '';
    const veh = vehicles[0];
    setAssignError(null);
    setAssignForm({
      driverId: drvId,
      vehicleId: veh?.id || '',
      startDateTime: formatDateTimeLocal(),
      startKm: veh?.currentKm || 0,
      notes: '',
    });
    setAssignModalOpen(true);
  };

  const assignVehicleCoverage = useMemo(() => {
    if (!assignForm.vehicleId) return null;
    const tvdeCov = checkVehicleInsuranceCoverage(assignForm.vehicleId, 'tvde');
    if (tvdeCov.valid) return tvdeCov;
    const eatsCov = checkVehicleInsuranceCoverage(assignForm.vehicleId, 'uber_eats');
    return eatsCov.valid ? eatsCov : tvdeCov;
  }, [assignForm.vehicleId, checkVehicleInsuranceCoverage]);

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const drv = selectableDrivers.find((d) => d.id === assignForm.driverId);
    const veh = vehicles.find((v) => v.id === assignForm.vehicleId);
    if (!drv || !veh) return;
    setAssignSaving(true);
    setAssignError(null);
    try {
      await assignDriverVehicle({
        driverId: drv.id,
        driverName: drv.name,
        vehicleId: veh.id,
        vehiclePlate: veh.plate,
        startDateTime: assignForm.startDateTime,
        startKm: Number(assignForm.startKm) || 0,
        notes: assignForm.notes,
      });
      setAssignModalOpen(false);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Erro ao associar viatura.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleEndAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!endAssignTarget) return;
    setAssignSaving(true);
    try {
      await endDriverVehicleAssignment(endAssignTarget.id, endAssignDateTime, Number(endAssignKm) || undefined);
      setEndAssignTarget(null);
    } finally {
      setAssignSaving(false);
    }
  };

  // ==================== 3. SECTION 19: AUTOMATED WEEKLY SETTLEMENT ENGINE ====================
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [editingSettlement, setEditingSettlement] = useState<DriverSettlement | null>(null);
  const [settleSaving, setSettleSaving] = useState(false);
  const [settleAutoPost, setSettleAutoPost] = useState(true);
  const [settleError, setSettleError] = useState<string | null>(null);

  // Batch generator, Detail modal, Payment modal, Reopen modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchStart, setBatchStart] = useState(weekAgoStr);
  const [batchEnd, setBatchEnd] = useState(todayStr);
  const [batchAutoPost, setBatchAutoPost] = useState(true);
  const [batchRunning, setBatchRunning] = useState(false);

  const [detailSettlement, setDetailSettlement] = useState<DriverSettlement | null>(null);
  const [paySettlementTarget, setPaySettlementTarget] = useState<DriverSettlement | null>(null);
  const [payForm, setPayForm] = useState({
    date: todayStr,
    amount: 0,
    direction: 'paid_to_driver' as 'paid_to_driver' | 'received_from_driver',
    method: 'bank_transfer' as PaymentMethod,
    bankAccountId: '',
    reference: '',
    notes: '',
  });
  const [paySaving, setPaySaving] = useState(false);

  const [reopenTarget, setReopenTarget] = useState<DriverSettlement | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenSaving, setReopenSaving] = useState(false);

  const [settleForm, setSettleForm] = useState({
    driverId: '',
    vehicleId: '',
    periodStart: weekAgoStr,
    periodEnd: todayStr,
    billingModel: 'commission' as TvdeBillingModel,
    uberGross: 0,
    boltGross: 0,
    uberEatsGross: 0,
    tips: 0,
    incentives: 0,
    uberPlatformFee: 0,
    boltPlatformFee: 0,
    uberEatsPlatformFee: 0,
    platformCommissionAlreadyDeducted: true,
    commissionPct: 50,
    companyPct: 50,
    weeklyRent: 0,
    fuelPrioCost: 0,
    fuelGalpCost: 0,
    electricChargingCost: 0,
    viaVerdeCost: 0,
    advances: 0,
    approvedFinesCost: 0,
    linkedFineIds: [] as string[],
    otherAdjustments: 0,
    adjustmentsNote: '',
    discounts: 0,
    paymentsMade: 0,
    previousBalance: 0,
    status: 'open' as SettlementStatus,
    notes: '',
  });

  const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

  const computeAutoPeriodNumbers = (driverId: string, start: string, end: string) => {
    const drv = selectableDrivers.find((d) => d.id === driverId);
    const tp = drv?.tvdeProfile || {};
    const alreadyDeducted = tp.platformCommissionAlreadyDeducted ?? true;
    const fuelPct = (tp.deductFuelPct ?? 100) / 100;
    const vvPct = (tp.deductViaVerdePct ?? 100) / 100;
    const autoFines = tp.deductFinesAuto ?? true;

    // 1. Platform revenues from tvdeEarnings (use netAmount if alreadyDeducted else grossAmount to avoid double-deducting platform fees!)
    const periodEarnings = tvdeEarnings.filter(
      (e) => e.driverId === driverId && e.periodEnd >= start && e.periodStart <= end
    );
    const valOf = (e: TvdeEarning) => (alreadyDeducted ? e.netAmount : e.grossAmount);
    let uberGross = round2(periodEarnings.filter((e) => e.platform === 'uber').reduce((s, e) => s + valOf(e), 0));
    let boltGross = round2(periodEarnings.filter((e) => e.platform === 'bolt').reduce((s, e) => s + valOf(e), 0));
    let uberEatsGross = round2(periodEarnings.filter((e) => e.platform === 'uber_eats').reduce((s, e) => s + valOf(e), 0));
    let tips = round2(periodEarnings.reduce((s, e) => s + (e.tips || 0), 0));
    let incentives = 0;
    let uberPlatformFee = round2(periodEarnings.filter((e) => e.platform === 'uber').reduce((s, e) => s + (e.platformFee || 0), 0));
    let boltPlatformFee = round2(periodEarnings.filter((e) => e.platform === 'bolt').reduce((s, e) => s + (e.platformFee || 0), 0));
    let uberEatsPlatformFee = round2(periodEarnings.filter((e) => e.platform === 'uber_eats').reduce((s, e) => s + (e.platformFee || 0), 0));

    // Also pull integrationRecords for Uber/Bolt/Uber Eats that were NOT already posted into tvdeEarnings (no linkedTvdeId)
    const unlinkedRevRecs = integrationRecords.filter((r) => {
      if (!['uber', 'bolt', 'uber_eats'].includes(r.platform)) return false;
      if (r.matchStatus === 'ignored' || r.linkedTvdeId) return false;
      if (r.matchedDriverId !== driverId) return false;
      const opDate = getOperationalRecordDate(r);
      return opDate >= start && opDate <= end;
    });
    for (const r of unlinkedRevRecs) {
      const amt = alreadyDeducted ? r.netAmount : r.grossAmount;
      if (r.platform === 'uber') {
        uberGross = round2(uberGross + amt);
        uberPlatformFee = round2(uberPlatformFee + (r.feeOrCommission || 0));
      } else if (r.platform === 'bolt') {
        boltGross = round2(boltGross + amt);
        boltPlatformFee = round2(boltPlatformFee + (r.feeOrCommission || 0));
      } else if (r.platform === 'uber_eats') {
        uberEatsGross = round2(uberEatsGross + amt);
        uberEatsPlatformFee = round2(uberEatsPlatformFee + (r.feeOrCommission || 0));
      }
      tips = round2(tips + (r.tips || 0));
      incentives = round2(incentives + (r.incentives || 0));
    }

    // 2. Collect vehicles used by this driver during the week
    const usedVehicleIds = new Set<string>();
    const usedPlates = new Set<string>();
    if (tp.currentVehicleId) usedVehicleIds.add(tp.currentVehicleId);
    if (tp.currentVehiclePlate) usedPlates.add(tp.currentVehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
    for (const a of driverAssignments) {
      if (a.driverId === driverId && a.startDateTime.slice(0, 10) <= end && (!a.endDateTime || a.endDateTime.slice(0, 10) >= start)) {
        usedVehicleIds.add(a.vehicleId);
        usedPlates.add(a.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase());
      }
    }

    // 3. Gather PRIO, PRIO Electric, GALP, and Via Verde from integrationRecords first
    const periodCostRecs = integrationRecords.filter((r) => {
      if (!['prio', 'prio_electric', 'galp', 'via_verde'].includes(r.platform)) return false;
      if (r.matchStatus === 'ignored' || r.costBearer === 'saf') return false;
      const opDate = getOperationalRecordDate(r);
      if (opDate < start || opDate > end) return false;
      const plateClean = (r.vehiclePlate || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      return (
        r.matchedDriverId === driverId ||
        (r.matchedVehicleId && usedVehicleIds.has(r.matchedVehicleId)) ||
        (plateClean && usedPlates.has(plateClean))
      );
    });

    let fuelPrioCost = 0;
    let fuelGalpCost = 0;
    let electricChargingCost = 0;
    let viaVerdeCost = 0;
    const integratedTxIds = new Set<string>();

    for (const r of periodCostRecs) {
      if (r.linkedTransactionId) integratedTxIds.add(r.linkedTransactionId);
      const val = Math.abs(Number(r.netAmount || r.grossAmount) || 0);
      if (r.platform === 'via_verde') {
        viaVerdeCost = round2(viaVerdeCost + val * vvPct);
      } else if (r.platform === 'prio_electric' || (r.electricKwh && r.electricKwh > 0)) {
        electricChargingCost = round2(electricChargingCost + val * fuelPct);
      } else if (r.platform === 'prio') {
        fuelPrioCost = round2(fuelPrioCost + val * fuelPct);
      } else if (r.platform === 'galp') {
        fuelGalpCost = round2(fuelGalpCost + val * fuelPct);
      }
    }

    // 4. Fallback transactions (fuel, tolls, advances) not already counted via integrationRecords
    const matchingExpenses = transactions.filter(
      (tx) =>
        tx.type === 'expense' &&
        tx.status !== 'cancelled' &&
        !integratedTxIds.has(tx.id) &&
        tx.date >= start &&
        tx.date <= end &&
        (tx.clientId === driverId || tx.driverId === driverId || (tx.vehicleId && usedVehicleIds.has(tx.vehicleId)))
    );

    for (const tx of matchingExpenses) {
      const desc = `${tx.description} ${tx.supplierName || ''}`.toLowerCase();
      if (tx.category === 'fuel') {
        if (desc.includes('elétric') || desc.includes('eletric') || desc.includes('ev ') || desc.includes('kwh') || desc.includes('carreg')) {
          electricChargingCost = round2(electricChargingCost + tx.amount * fuelPct);
        } else if (desc.includes('galp')) {
          fuelGalpCost = round2(fuelGalpCost + tx.amount * fuelPct);
        } else {
          fuelPrioCost = round2(fuelPrioCost + tx.amount * fuelPct);
        }
      } else if (tx.category === 'tolls') {
        viaVerdeCost = round2(viaVerdeCost + tx.amount * vvPct);
      }
    }

    const advances = round2(
      matchingExpenses
        .filter((tx) => tx.category === 'salary' && tx.description.toLowerCase().includes('adiant'))
        .reduce((s, tx) => s + tx.amount, 0)
    );

    // 5. Gather Approved Fines & Tolls from Section 21 queued for TVDE Settlement
    const eligibleFines = autoFines
      ? trafficFinesTolls.filter(
          (f) =>
            f.chargeAuthorized &&
            f.chargeTarget === 'tvde_settlement' &&
            !f.chargedInSettlementId &&
            f.identifiedDriverId === driverId &&
            f.status !== 'cancelled' &&
            f.status !== 'archived'
        )
      : [];
    const approvedFinesCost = round2(
      eligibleFines.reduce((s, f) => s + (f.totalToCharge ?? f.amount), 0)
    );
    const linkedFineIds = eligibleFines.map((f) => f.id);

    const billingModel = tp.billingModel || 'commission';
    const commissionPct = billingModel === 'rent' ? 100 : (tp.commissionPct ?? 50);
    const companyPct = billingModel === 'rent' ? 0 : (tp.companyPct ?? Math.max(0, 100 - commissionPct));

    return {
      vehicleId: tp.currentVehicleId || Array.from(usedVehicleIds)[0] || '',
      billingModel,
      uberGross,
      boltGross,
      uberEatsGross,
      tips,
      incentives,
      uberPlatformFee,
      boltPlatformFee,
      uberEatsPlatformFee,
      platformCommissionAlreadyDeducted: alreadyDeducted,
      commissionPct,
      companyPct,
      weeklyRent: tp.weeklyRent ?? 0,
      fuelPrioCost,
      fuelGalpCost,
      electricChargingCost,
      viaVerdeCost,
      advances,
      approvedFinesCost,
      linkedFineIds,
      previousBalance: tp.accumulatedBalance ?? 0,
    };
  };

  const openNewSettlement = (presetDriverId?: string) => {
    const drvId = presetDriverId || selectableDrivers[0]?.id || '';
    const auto = computeAutoPeriodNumbers(drvId, weekAgoStr, todayStr);
    setEditingSettlement(null);
    setSettleError(null);
    setSettleForm({
      driverId: drvId,
      vehicleId: auto.vehicleId,
      periodStart: weekAgoStr,
      periodEnd: todayStr,
      billingModel: auto.billingModel,
      uberGross: auto.uberGross,
      boltGross: auto.boltGross,
      uberEatsGross: auto.uberEatsGross,
      tips: auto.tips,
      incentives: auto.incentives,
      uberPlatformFee: auto.uberPlatformFee,
      boltPlatformFee: auto.boltPlatformFee,
      uberEatsPlatformFee: auto.uberEatsPlatformFee,
      platformCommissionAlreadyDeducted: auto.platformCommissionAlreadyDeducted,
      commissionPct: auto.commissionPct,
      companyPct: auto.companyPct,
      weeklyRent: auto.weeklyRent,
      fuelPrioCost: auto.fuelPrioCost,
      fuelGalpCost: auto.fuelGalpCost,
      electricChargingCost: auto.electricChargingCost,
      viaVerdeCost: auto.viaVerdeCost,
      advances: auto.advances,
      approvedFinesCost: auto.approvedFinesCost,
      linkedFineIds: auto.linkedFineIds,
      otherAdjustments: 0,
      adjustmentsNote: '',
      discounts: 0,
      paymentsMade: 0,
      previousBalance: auto.previousBalance,
      status: 'open',
      notes: '',
    });
    setSettleAutoPost(true);
    setSettleModalOpen(true);
  };

  const openEditSettlement = (s: DriverSettlement) => {
    if (s.weekClosed) {
      setModuleBanner({ kind: 'err', msg: 'Semana fechada. Use "Reabrir" mediante autorização para editar este acerto.' });
      return;
    }
    setEditingSettlement(s);
    setSettleError(null);
    setSettleForm({
      driverId: s.driverId,
      vehicleId: s.vehicleId || '',
      periodStart: s.periodStart,
      periodEnd: s.periodEnd,
      billingModel: s.billingModel || 'commission',
      uberGross: s.uberGross,
      boltGross: s.boltGross,
      uberEatsGross: s.uberEatsGross,
      tips: s.tips || 0,
      incentives: s.incentives || 0,
      uberPlatformFee: s.uberPlatformFee || 0,
      boltPlatformFee: s.boltPlatformFee || 0,
      uberEatsPlatformFee: s.uberEatsPlatformFee || 0,
      platformCommissionAlreadyDeducted: s.platformCommissionAlreadyDeducted ?? true,
      commissionPct: s.commissionPct,
      companyPct: s.companyPct,
      weeklyRent: s.weeklyRent,
      fuelPrioCost: s.fuelPrioCost ?? s.fuelCost,
      fuelGalpCost: s.fuelGalpCost || 0,
      electricChargingCost: s.electricChargingCost || 0,
      viaVerdeCost: s.viaVerdeCost ?? s.tollsCost,
      advances: s.advances,
      approvedFinesCost: s.approvedFinesCost || 0,
      linkedFineIds: s.linkedFineIds || [],
      otherAdjustments: s.otherAdjustments || 0,
      adjustmentsNote: s.adjustmentsNote || '',
      discounts: s.discounts,
      paymentsMade: s.paymentsMade,
      previousBalance: s.previousBalance,
      status: s.status,
      notes: s.notes || '',
    });
    setSettleAutoPost(false);
    setSettleModalOpen(true);
  };

  const settlementCalc = useMemo(() => {
    const baseRevenues = round2(
      (Number(settleForm.uberGross) || 0) +
        (Number(settleForm.boltGross) || 0) +
        (Number(settleForm.uberEatsGross) || 0) +
        (Number(settleForm.tips) || 0) +
        (Number(settleForm.incentives) || 0)
    );
    const platformFeesTotal = round2(
      (Number(settleForm.uberPlatformFee) || 0) +
        (Number(settleForm.boltPlatformFee) || 0) +
        (Number(settleForm.uberEatsPlatformFee) || 0)
    );
    // CRITICAL ANTI-DOUBLE-DEDUCTION RULE:
    // If platformCommissionAlreadyDeducted is true, Uber/Bolt values are already net of platform fees,
    // so platformFeesTotal is displayed for audit only and NEVER subtracted again!
    const netPlatformRevenue = settleForm.platformCommissionAlreadyDeducted
      ? baseRevenues
      : round2(Math.max(0, baseRevenues - platformFeesTotal));

    const driverShare = round2(netPlatformRevenue * ((Number(settleForm.commissionPct) || 0) / 100));
    const companyShare = round2(netPlatformRevenue * ((Number(settleForm.companyPct) || 0) / 100));

    const fuelTotal = round2(
      (Number(settleForm.fuelPrioCost) || 0) +
        (Number(settleForm.fuelGalpCost) || 0) +
        (Number(settleForm.electricChargingCost) || 0)
    );
    const tollsTotal = round2(Number(settleForm.viaVerdeCost) || 0);
    const deductions = round2(
      (Number(settleForm.weeklyRent) || 0) +
        fuelTotal +
        tollsTotal +
        (Number(settleForm.advances) || 0) +
        (Number(settleForm.approvedFinesCost) || 0) +
        (Number(settleForm.discounts) || 0)
    );
    const netSettlement = round2(driverShare - deductions + (Number(settleForm.otherAdjustments) || 0));
    const totalDueWithPrev = round2((Number(settleForm.previousBalance) || 0) + netSettlement);
    const newBalance = round2(totalDueWithPrev - (Number(settleForm.paymentsMade) || 0));
    return {
      totalGross: baseRevenues,
      platformFeesTotal,
      netPlatformRevenue,
      driverShare,
      companyShare,
      fuelTotal,
      tollsTotal,
      deductions,
      netSettlement,
      totalDueWithPrev,
      newBalance,
    };
  }, [settleForm]);

  const handleSettlementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const drv = selectableDrivers.find((d) => d.id === settleForm.driverId);
    if (!drv) return;
    const veh = vehicles.find((v) => v.id === settleForm.vehicleId);
    setSettleSaving(true);
    setSettleError(null);
    try {
      await saveDriverSettlement(
        {
          settlementNumber: editingSettlement?.settlementNumber,
          driverId: drv.id,
          driverName: drv.name,
          vehicleId: veh?.id || undefined,
          vehiclePlate: veh?.plate || undefined,
          periodStart: settleForm.periodStart,
          periodEnd: settleForm.periodEnd,
          billingModel: settleForm.billingModel,
          uberGross: round2(settleForm.uberGross),
          boltGross: round2(settleForm.boltGross),
          uberEatsGross: round2(settleForm.uberEatsGross),
          tips: round2(settleForm.tips),
          incentives: round2(settleForm.incentives),
          totalGross: settlementCalc.totalGross,
          uberPlatformFee: round2(settleForm.uberPlatformFee),
          boltPlatformFee: round2(settleForm.boltPlatformFee),
          uberEatsPlatformFee: round2(settleForm.uberEatsPlatformFee),
          platformFeesTotal: settlementCalc.platformFeesTotal,
          platformCommissionAlreadyDeducted: settleForm.platformCommissionAlreadyDeducted,
          netPlatformRevenue: settlementCalc.netPlatformRevenue,
          commissionPct: Number(settleForm.commissionPct) || 0,
          companyPct: Number(settleForm.companyPct) || 0,
          driverShare: settlementCalc.driverShare,
          companyShare: settlementCalc.companyShare,
          weeklyRent: round2(settleForm.weeklyRent),
          fuelPrioCost: round2(settleForm.fuelPrioCost),
          fuelGalpCost: round2(settleForm.fuelGalpCost),
          electricChargingCost: round2(settleForm.electricChargingCost),
          fuelCost: settlementCalc.fuelTotal,
          viaVerdeCost: round2(settleForm.viaVerdeCost),
          tollsCost: settlementCalc.tollsTotal,
          advances: round2(settleForm.advances),
          approvedFinesCost: round2(settleForm.approvedFinesCost),
          linkedFineIds: settleForm.linkedFineIds,
          otherAdjustments: round2(settleForm.otherAdjustments),
          adjustmentsNote: settleForm.adjustmentsNote,
          discounts: round2(settleForm.discounts),
          paymentsMade: round2(settleForm.paymentsMade),
          netSettlement: settlementCalc.netSettlement,
          previousBalance: round2(settleForm.previousBalance),
          newBalance: settlementCalc.newBalance,
          status: settleForm.status,
          approvalStatus: editingSettlement?.approvalStatus || 'pending',
          weekClosed: editingSettlement?.weekClosed || false,
          notes: settleForm.notes,
        },
        editingSettlement?.id,
        settleAutoPost
      );
      setSettleModalOpen(false);
      setModuleBanner({ kind: 'ok', msg: `Acerto semanal de ${drv.name} guardado com sucesso.` });
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : 'Erro ao guardar acerto.');
    } finally {
      setSettleSaving(false);
    }
  };

  const handleBatchGenerateWeek = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeDrivers = drivers.filter((d) => d.status === 'active');
    if (activeDrivers.length === 0) return;
    setBatchRunning(true);
    let created = 0;
    let skipped = 0;
    try {
      for (const drv of activeDrivers) {
        const alreadyExists = driverSettlements.some(
          (s) => s.driverId === drv.id && s.periodStart === batchStart && s.periodEnd === batchEnd
        );
        if (alreadyExists) {
          skipped++;
          continue;
        }
        const auto = computeAutoPeriodNumbers(drv.id, batchStart, batchEnd);
        const veh = vehicles.find((v) => v.id === auto.vehicleId);
        const totalGross = round2(auto.uberGross + auto.boltGross + auto.uberEatsGross + auto.tips + auto.incentives);
        const platformFeesTotal = round2(auto.uberPlatformFee + auto.boltPlatformFee + auto.uberEatsPlatformFee);
        const netPlatformRevenue = auto.platformCommissionAlreadyDeducted
          ? totalGross
          : round2(Math.max(0, totalGross - platformFeesTotal));
        const driverShare = round2(netPlatformRevenue * (auto.commissionPct / 100));
        const companyShare = round2(netPlatformRevenue * (auto.companyPct / 100));
        const fuelCost = round2(auto.fuelPrioCost + auto.fuelGalpCost + auto.electricChargingCost);
        const tollsCost = round2(auto.viaVerdeCost);
        const deductions = round2(auto.weeklyRent + fuelCost + tollsCost + auto.advances + auto.approvedFinesCost);
        const netSettlement = round2(driverShare - deductions);
        const newBalance = round2(auto.previousBalance + netSettlement);

        await saveDriverSettlement(
          {
            driverId: drv.id,
            driverName: drv.name,
            vehicleId: veh?.id,
            vehiclePlate: veh?.plate,
            periodStart: batchStart,
            periodEnd: batchEnd,
            billingModel: auto.billingModel,
            uberGross: auto.uberGross,
            boltGross: auto.boltGross,
            uberEatsGross: auto.uberEatsGross,
            tips: auto.tips,
            incentives: auto.incentives,
            totalGross,
            uberPlatformFee: auto.uberPlatformFee,
            boltPlatformFee: auto.boltPlatformFee,
            uberEatsPlatformFee: auto.uberEatsPlatformFee,
            platformFeesTotal,
            platformCommissionAlreadyDeducted: auto.platformCommissionAlreadyDeducted,
            netPlatformRevenue,
            commissionPct: auto.commissionPct,
            companyPct: auto.companyPct,
            driverShare,
            companyShare,
            weeklyRent: auto.weeklyRent,
            fuelPrioCost: auto.fuelPrioCost,
            fuelGalpCost: auto.fuelGalpCost,
            electricChargingCost: auto.electricChargingCost,
            fuelCost,
            viaVerdeCost: auto.viaVerdeCost,
            tollsCost,
            advances: auto.advances,
            approvedFinesCost: auto.approvedFinesCost,
            linkedFineIds: auto.linkedFineIds,
            otherAdjustments: 0,
            discounts: 0,
            paymentsMade: 0,
            netSettlement,
            previousBalance: auto.previousBalance,
            newBalance,
            status: 'open',
            approvalStatus: 'pending',
            weekClosed: false,
            notes: 'Gerado automaticamente em lote semanal.',
          },
          undefined,
          batchAutoPost
        );
        created++;
      }
      setBatchModalOpen(false);
      setModuleBanner({
        kind: 'ok',
        msg: `Lote concluído: ${created} acerto(s) semanal(is) gerado(s)${skipped > 0 ? ` (${skipped} já existiam)` : ''}.`,
      });
    } catch (err) {
      setModuleBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro na geração em lote.' });
    } finally {
      setBatchRunning(false);
    }
  };

  const openPaySettlement = (s: DriverSettlement) => {
    const isReceivable = s.newBalance < 0;
    setPaySettlementTarget(s);
    setPayForm({
      date: todayStr,
      amount: Math.abs(s.newBalance),
      direction: isReceivable ? 'received_from_driver' : 'paid_to_driver',
      method: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
      bankAccountId: bankAccounts[0]?.id || '',
      reference: `${s.settlementNumber || 'ACT'}-PG`,
      notes: '',
    });
  };

  const handlePaySettlementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySettlementTarget) return;
    setPaySaving(true);
    try {
      await recordDriverSettlementPayment(paySettlementTarget, {
        date: payForm.date,
        amount: Number(payForm.amount) || 0,
        direction: payForm.direction,
        method: payForm.method,
        bankAccountId: payForm.bankAccountId || undefined,
        reference: payForm.reference,
        notes: payForm.notes,
      });
      setPaySettlementTarget(null);
      setModuleBanner({ kind: 'ok', msg: 'Movimento de pagamento registado no histórico e em Finanças/Tesouraria.' });
    } catch (err) {
      setModuleBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao registar pagamento.' });
    } finally {
      setPaySaving(false);
    }
  };

  const handleReopenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget || !reopenReason.trim()) return;
    setReopenSaving(true);
    try {
      await reopenDriverSettlementWeek(reopenTarget.id, reopenReason.trim());
      setReopenTarget(null);
      setReopenReason('');
      setModuleBanner({ kind: 'ok', msg: 'Semana reaberta mediante autorização e registada em auditoria.' });
    } catch (err) {
      setModuleBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao reabrir semana.' });
    } finally {
      setReopenSaving(false);
    }
  };

  // ==================== 4. EARNINGS MODAL ====================
  const [earningModalOpen, setEarningModalOpen] = useState(false);
  const [editingEarning, setEditingEarning] = useState<TvdeEarning | null>(null);
  const [autoPostEarning, setAutoPostEarning] = useState(true);
  const [earningSaving, setEarningSaving] = useState(false);
  const [earningForm, setEarningForm] = useState({
    platform: 'uber' as TvdePlatform,
    driverId: '',
    vehicleId: '',
    periodStart: weekAgoStr,
    periodEnd: todayStr,
    grossAmount: 0,
    platformFee: 0,
    netAmount: 0,
    tips: 0,
    tollsReimbursed: 0,
    status: 'settled' as TvdeStatus,
    notes: '',
  });

  const openNewEarning = () => {
    setEditingEarning(null);
    const firstDrv = selectableDrivers[0];
    setEarningForm({
      platform: 'uber',
      driverId: firstDrv?.id || '',
      vehicleId: firstDrv?.tvdeProfile?.currentVehicleId || vehicles[0]?.id || '',
      periodStart: weekAgoStr,
      periodEnd: todayStr,
      grossAmount: 0,
      platformFee: 0,
      netAmount: 0,
      tips: 0,
      tollsReimbursed: 0,
      status: 'settled',
      notes: '',
    });
    setAutoPostEarning(true);
    setEarningModalOpen(true);
  };

  const openEditEarning = (e: TvdeEarning) => {
    setEditingEarning(e);
    setEarningForm({
      platform: e.platform,
      driverId: e.driverId,
      vehicleId: e.vehicleId,
      periodStart: e.periodStart,
      periodEnd: e.periodEnd,
      grossAmount: e.grossAmount,
      platformFee: e.platformFee,
      netAmount: e.netAmount,
      tips: e.tips || 0,
      tollsReimbursed: e.tollsReimbursed || 0,
      status: e.status,
      notes: e.notes || '',
    });
    setAutoPostEarning(false);
    setEarningModalOpen(true);
  };

  const handleEarningSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const drv = selectableDrivers.find((c) => c.id === earningForm.driverId);
    const veh = vehicles.find((v) => v.id === earningForm.vehicleId);
    if (!drv || !veh) return;
    setEarningSaving(true);
    try {
      await saveTvdeEarning(
        {
          platform: earningForm.platform,
          driverId: drv.id,
          driverName: drv.name,
          vehicleId: veh.id,
          vehiclePlate: veh.plate,
          periodStart: earningForm.periodStart,
          periodEnd: earningForm.periodEnd,
          grossAmount: Number(earningForm.grossAmount) || 0,
          platformFee: Number(earningForm.platformFee) || 0,
          netAmount: Number(earningForm.netAmount) || 0,
          tips: Number(earningForm.tips) || 0,
          tollsReimbursed: Number(earningForm.tollsReimbursed) || 0,
          status: earningForm.status,
          notes: earningForm.notes,
        },
        editingEarning?.id,
        autoPostEarning
      );
      setEarningModalOpen(false);
    } catch (err) {
      setDriverFeedback({
        kind: 'err',
        msg: formatSaveError(err, 'Não foi possível guardar o lançamento TVDE na base de dados.'),
      });
    } finally {
      setEarningSaving(false);
    }
  };

  // ==================== INDIVIDUAL PDF STATEMENT GENERATOR ====================
  const handleDownloadDriverPDF = (driver: Client, singleSettlement?: DriverSettlement) => {
    const tp = driver.tvdeProfile || {};
    const listSettlements = singleSettlement
      ? [singleSettlement]
      : driverSettlements
          .filter((s) => s.driverId === driver.id)
          .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
    const listVehicles = driverAssignments
      .filter((a) => a.driverId === driver.id)
      .sort((a, b) => b.startDateTime.localeCompare(a.startDateTime));

    const periodLabel = singleSettlement
      ? `${singleSettlement.periodStart} a ${singleSettlement.periodEnd}`
      : listSettlements.length > 0
        ? `Histórico Completo (${listSettlements.length} acertos)`
        : 'Extrato Individual TVDE';

    exportDriverStatementPDF(
      `extrato-tvde-${(driver.clientCode || driver.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      {
        companyName: activeCompany.companyName,
        companyTradeName: activeCompany.tradeName,
        companyTaxId: activeCompany.taxId || '',
        companyAddress: `${activeCompany.address || ''}, ${activeCompany.city || 'Braga'}`,
        currency: cur,
        formatMoney: (val) => formatCurrency(val, language, cur),
        driver: {
          code: driver.clientCode,
          name: driver.name,
          nif: driver.nif,
          phone: driver.phone,
          email: driver.email,
          iban: driver.iban,
          licenseNumber: driver.drivingLicense?.number || driver.licenseNumber,
          licenseExpiry: driver.drivingLicense?.expiryDate || driver.licenseExpiry,
          uberCode: tp.uberCode,
          boltCode: tp.boltCode,
          uberEatsCode: tp.uberEatsCode,
          tvdeCert: tp.tvdeCertificateNumber,
          tvdeCertExpiry: tp.tvdeCertificateExpiry,
          criminalRecordRef: tp.criminalRecordRef,
          criminalRecordExpiry: tp.criminalRecordExpiry,
          commissionPct: tp.commissionPct ?? 50,
          companyPct: tp.companyPct ?? 50,
          weeklyRent: tp.weeklyRent ?? 0,
          accumulatedBalance: tp.accumulatedBalance ?? 0,
        },
        periodLabel,
        vehiclesHistory: listVehicles.map((a) => ({
          plate: a.vehiclePlate,
          startDateTime: formatDisplayDateTime(a.startDateTime),
          endDateTime: formatDisplayDateTime(a.endDateTime),
          kmInfo:
            a.startKm || a.endKm
              ? `${a.startKm ?? '—'} km → ${a.endKm ?? '—'} km`
              : '—',
          status: a.active ? 'Ativa' : 'Encerrada',
        })),
        settlements: listSettlements.map((s) => ({
          settlementNumber: s.settlementNumber,
          period: `${s.periodStart}→${s.periodEnd}`,
          vehiclePlate: s.vehiclePlate || '—',
          uberGross: s.uberGross,
          boltGross: s.boltGross,
          uberEatsGross: s.uberEatsGross,
          tips: s.tips || 0,
          incentives: s.incentives || 0,
          platformFeesTotal: s.platformFeesTotal || 0,
          platformCommissionAlreadyDeducted: s.platformCommissionAlreadyDeducted ?? true,
          totalGross: s.totalGross,
          driverShare: s.driverShare,
          companyShare: s.companyShare,
          weeklyRent: s.weeklyRent,
          fuelPrioCost: s.fuelPrioCost,
          fuelGalpCost: s.fuelGalpCost,
          electricChargingCost: s.electricChargingCost,
          fuelCost: s.fuelCost,
          viaVerdeCost: s.viaVerdeCost,
          tollsCost: s.tollsCost,
          advances: s.advances,
          approvedFinesCost: s.approvedFinesCost || 0,
          otherAdjustments: s.otherAdjustments || 0,
          adjustmentsNote: s.adjustmentsNote,
          discounts: s.discounts,
          previousBalance: s.previousBalance,
          paymentsMade: s.paymentsMade,
          netSettlement: s.netSettlement,
          newBalance: s.newBalance,
          status: s.status === 'settled' ? 'Liquidado' : 'Em Aberto',
          approvalStatus: s.approvalStatus,
          approvedBy: s.approvedBy,
          weekClosed: s.weekClosed,
          closedBy: s.closedBy,
          paymentHistory: (s.paymentHistory || []).map((p) => ({
            date: p.date,
            direction: p.direction,
            method: p.method,
            amount: p.amount,
            reference: p.reference,
          })),
        })),
      }
    );
  };

  // ==================== SUMMARY KPIS (Combines Manual TVDE Earnings + Imported Uber/Bolt CSV Records) ====================
  const { uberSum, boltSum, uberEatsSum } = useMemo(() => {
    let u = tvdeEarnings.filter((e) => e.platform === 'uber').reduce((a, e) => a + (Number(e.netAmount) || 0), 0);
    let b = tvdeEarnings.filter((e) => e.platform === 'bolt').reduce((a, e) => a + (Number(e.netAmount) || 0), 0);
    let ue = tvdeEarnings.filter((e) => e.platform === 'uber_eats').reduce((a, e) => a + (Number(e.netAmount) || 0), 0);
    for (const r of integrationRecords) {
      if (r.deletedAt || r.matchStatus === 'ignored' || r.linkedTvdeId) continue;
      const amt = Number(r.netAmount ?? r.grossAmount) || 0;
      if (r.platform === 'uber') u += amt;
      else if (r.platform === 'bolt') b += amt;
      else if (r.platform === 'uber_eats') ue += amt;
    }
    return { uberSum: round2(u), boltSum: round2(b), uberEatsSum: round2(ue) };
  }, [tvdeEarnings, integrationRecords]);
  const totalAccumulatedBalances = drivers.reduce((s, d) => s + (Number(d.tvdeProfile?.accumulatedBalance) || 0), 0);

  // Filtered datasets
  const filteredAssignments = useMemo(
    () =>
      driverAssignments
        .filter((a) => assignmentDriverFilter === 'all' || a.driverId === assignmentDriverFilter)
        .sort((a, b) => b.startDateTime.localeCompare(a.startDateTime)),
    [driverAssignments, assignmentDriverFilter]
  );

  const filteredSettlements = useMemo(
    () =>
      driverSettlements
        .filter((s) => settlementDriverFilter === 'all' || s.driverId === settlementDriverFilter)
        .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd)),
    [driverSettlements, settlementDriverFilter]
  );

  const filteredEarnings = useMemo(
    () => tvdeEarnings.filter((e) => platformFilter === 'all' || e.platform === platformFilter),
    [tvdeEarnings, platformFilter]
  );

  const handleBulkUpdateDriverStatus = async (driverIds: string[], status: ClientStatus) => {
    let updated = 0;
    for (const id of driverIds) {
      const target = drivers.find((d) => d.id === id);
      if (!target || target.status === status) continue;
      const { id: _ignoreId, ownerId: _ignoreOwner, createdAt: _ignoreCreated, updatedAt: _ignoreUpdated, ...rest } = target;
      await saveClient({ ...rest, status }, target.id);
      updated++;
    }
    if (updated > 0) {
      setModuleBanner({
        kind: 'ok',
        msg: `${updated} motorista(s) atualizado(s) para "${status === 'active' ? 'Ativo' : status === 'overdue' ? 'Pendente / Atraso' : 'Bloqueado'}".`,
      });
    }
  };

  const pendingIntegrationCount = useMemo(
    () =>
      integrationRecords.filter(
        (r) => r.matchStatus === 'unmatched' || r.matchStatus === 'divergence' || r.attributionStatus === 'unattributed'
      ).length,
    [integrationRecords]
  );

  // ==================== TABLE COLUMNS ====================

  const assignmentColumns: ColumnDef<DriverVehicleAssignment>[] = [
    {
      key: 'driverName',
      label: 'Motorista',
      exportValue: (a) => a.driverName,
      render: (a) => <span className="font-medium text-zinc-950 dark:text-white">{a.driverName}</span>,
    },
    {
      key: 'vehiclePlate',
      label: 'Matrícula',
      exportValue: (a) => a.vehiclePlate,
      render: (a) => <span className="font-mono text-xs font-semibold text-[#9A7732] dark:text-[#D4AF37]">{a.vehiclePlate}</span>,
    },
    {
      key: 'startDateTime',
      label: 'Início (Data e Hora)',
      exportValue: (a) => formatDisplayDateTime(a.startDateTime),
      render: (a) => <span className="font-mono text-xs">{formatDisplayDateTime(a.startDateTime)}</span>,
    },
    {
      key: 'endDateTime',
      label: 'Fim (Data e Hora)',
      exportValue: (a) => formatDisplayDateTime(a.endDateTime),
      render: (a) => <span className="font-mono text-xs">{formatDisplayDateTime(a.endDateTime)}</span>,
    },
    {
      key: 'km',
      label: 'Km Início → Fim',
      exportValue: (a) => `${a.startKm ?? '—'} → ${a.endKm ?? '—'}`,
      render: (a) => (
        <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
          {a.startKm ?? '—'} → {a.endKm ?? '—'}
        </span>
      ),
    },
    {
      key: 'active',
      label: 'Estado',
      exportValue: (a) => (a.active ? 'Ativa' : 'Encerrada'),
      render: (a) => (
        <span className={`text-xs font-medium ${a.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500'}`}>
          {a.active ? 'Em Utilização' : 'Encerrada'}
        </span>
      ),
    },
  ];

  const settlementColumns: ColumnDef<DriverSettlement>[] = [
    {
      key: 'driverName',
      label: 'Motorista & Nº',
      exportValue: (s) => `${s.settlementNumber || ''} ${s.driverName}`,
      render: (s) => (
        <div>
          <div className="font-medium text-zinc-950 dark:text-white flex items-center gap-1.5">
            <span>{s.driverName}</span>
            {s.weekClosed && <Lock className="w-3 h-3 text-[#C6A15B]" />}
          </div>
          <div className="text-[11px] font-mono text-[#9A7732] dark:text-[#D4AF37]">
            {s.settlementNumber || '—'} · {s.vehiclePlate || 'Sem viatura'}
          </div>
        </div>
      ),
    },
    {
      key: 'period',
      label: 'Semana / Período',
      exportValue: (s) => `${s.periodStart} → ${s.periodEnd}`,
      render: (s) => <span className="font-mono text-xs">{s.periodStart} → {s.periodEnd}</span>,
    },
    {
      key: 'totalGross',
      label: 'Receitas (+Gorj./Inc.)',
      align: 'right',
      sortValue: (s) => s.totalGross,
      exportValue: (s) => s.totalGross,
      render: (s) => (
        <div className="text-right font-mono text-xs">
          <div>{formatCurrency(s.totalGross, language, cur)}</div>
          {(s.platformFeesTotal || 0) > 0 && (
            <div className="text-[10px] text-zinc-500">
              Plat.: {formatCurrency(s.platformFeesTotal || 0, language, cur)}
              {s.platformCommissionAlreadyDeducted ? ' (já ded.)' : ''}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'companyShare',
      label: 'Com. SAF / Quota',
      align: 'right',
      sortValue: (s) => s.driverShare,
      exportValue: (s) => s.driverShare,
      render: (s) => (
        <div className="text-right font-mono text-xs">
          <div className="text-zinc-950 dark:text-white">{formatCurrency(s.driverShare, language, cur)}</div>
          <div className="text-[10px] text-zinc-500">SAF: {formatCurrency(s.companyShare, language, cur)}</div>
        </div>
      ),
    },
    {
      key: 'deductions',
      label: 'Alug. + Comb. + VV + Multas',
      align: 'right',
      exportValue: (s) =>
        s.weeklyRent + s.fuelCost + s.tollsCost + s.advances + (s.approvedFinesCost || 0) + s.discounts,
      render: (s) => {
        const tot =
          s.weeklyRent + s.fuelCost + s.tollsCost + s.advances + (s.approvedFinesCost || 0) + s.discounts;
        return (
          <div className="text-right font-mono text-xs">
            <span className="text-red-600 dark:text-red-400">-{formatCurrency(tot, language, cur)}</span>
            {(s.approvedFinesCost || 0) > 0 && (
              <div className="text-[10px] text-amber-600 dark:text-amber-400">
                Incl. Multas {formatCurrency(s.approvedFinesCost || 0, language, cur)}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'netSettlement',
      label: 'Líquido Semana',
      align: 'right',
      sortValue: (s) => s.netSettlement,
      exportValue: (s) => s.netSettlement,
      render: (s) => (
        <div className="text-right font-mono text-xs">
          <div className={`font-semibold ${s.netSettlement >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {formatCurrency(s.netSettlement, language, cur)}
          </div>
          <div className="text-[10px] text-zinc-500">{s.netSettlement >= 0 ? 'A pagar' : 'A receber'}</div>
        </div>
      ),
    },
    {
      key: 'newBalance',
      label: 'Saldo Final',
      align: 'right',
      sortValue: (s) => s.newBalance,
      exportValue: (s) => s.newBalance,
      render: (s) => (
        <div className="text-right font-mono text-xs">
          <div className={`font-bold ${s.newBalance >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {formatCurrency(s.newBalance, language, cur)}
          </div>
          <div className="text-[10px] text-zinc-500">Pago: {formatCurrency(s.paymentsMade, language, cur)}</div>
        </div>
      ),
    },
    {
      key: 'workflow',
      label: 'Aprovação & Fecho',
      exportValue: (s) =>
        `${s.approvalStatus === 'approved' ? 'Aprovado' : 'Pendente'} / ${s.weekClosed ? 'Fechada' : 'Aberta'}`,
      render: (s) => (
        <div className="text-[11px] space-y-0.5">
          <div className={s.approvalStatus === 'approved' ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400'}>
            {s.approvalStatus === 'approved' ? 'Aprovado' : 'Por Aprovar'}
          </div>
          <div className="text-zinc-500">
            {s.weekClosed ? 'Semana Fechada' : s.status === 'settled' ? 'Liquidado' : 'Em Aberto'}
          </div>
        </div>
      ),
    },
  ];

  const earningColumns: ColumnDef<TvdeEarning>[] = [
    {
      key: 'platform',
      label: 'Plataforma',
      exportValue: (e) => e.platform.toUpperCase(),
      render: (e) => (
        <span className="font-semibold text-xs text-zinc-950 dark:text-white uppercase">
          {e.platform === 'uber_eats' ? 'Uber Eats' : e.platform}
        </span>
      ),
    },
    {
      key: 'driverName',
      label: 'Motorista',
      exportValue: (e) => e.driverName,
      render: (e) => e.driverName,
    },
    {
      key: 'vehiclePlate',
      label: 'Matrícula',
      exportValue: (e) => e.vehiclePlate,
      render: (e) => <span className="font-mono text-xs text-[#9A7732] dark:text-[#D4AF37] font-semibold">{e.vehiclePlate}</span>,
    },
    {
      key: 'period',
      label: 'Período',
      exportValue: (e) => `${e.periodStart} → ${e.periodEnd}`,
      render: (e) => <span className="font-mono text-xs">{e.periodStart} → {e.periodEnd}</span>,
    },
    {
      key: 'grossAmount',
      label: 'Bruto',
      align: 'right',
      sortValue: (e) => e.grossAmount,
      exportValue: (e) => e.grossAmount,
      render: (e) => formatCurrency(e.grossAmount, language, cur),
    },
    {
      key: 'platformFee',
      label: 'Taxa Plat.',
      align: 'right',
      sortValue: (e) => e.platformFee,
      exportValue: (e) => e.platformFee,
      render: (e) => formatCurrency(e.platformFee, language, cur),
    },
    {
      key: 'netAmount',
      label: 'Receita Líquida',
      align: 'right',
      sortValue: (e) => e.netAmount,
      exportValue: (e) => e.netAmount,
      render: (e) => (
        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
          {formatCurrency(e.netAmount, language, cur)}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Estado',
      exportValue: (e) => e.status,
      render: (e) => (
        <span className={`text-xs font-medium ${e.status === 'settled' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
          {e.status === 'settled' ? t.statusSettled : t.statusPending}
        </span>
      ),
    },
  ];

  const driverNifCheck = useMemo(() => validatePortugueseNif(driverForm.nif), [driverForm.nif]);
  const driverIbanCheck = useMemo(() => validateIban(driverForm.iban), [driverForm.iban]);

  return (
    <div className="space-y-6">
      {/* Header & KPI strip */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div className="space-y-2">
          <div>
            <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
              {t.navTvde} — Motoristas &amp; Acertos
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Gestão operacional de motoristas TVDE, performance semanal, Livrete Digital 10h/24h, histórico de viaturas e acertos automáticos em PDF.
            </p>
          </div>
          {onNavigateModule && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateModule('integrations', { tab: 'import' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#C6A15B]/70 bg-[#C6A15B]/10 text-zinc-900 dark:text-[#D4AF37] hover:bg-[#C6A15B]/20 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Central de Integrações (Importar / API)</span>
                {pendingIntegrationCount > 0 && (
                  <span className="ml-1 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                    · {pendingIntegrationCount} pend.
                  </span>
                )}
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Motoristas TVDE</span>
            <span className="text-base font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {drivers.length}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Uber + Uber Eats</span>
            <span className="text-base font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {formatCurrency(uberSum + uberEatsSum, language, cur)}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Bolt Líquido</span>
            <span className="text-base font-bold font-mono tabular-nums text-[#9A7732] dark:text-[#D4AF37]">
              {formatCurrency(boltSum, language, cur)}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Saldo Acumulado</span>
            <span
              className={`text-base font-bold font-mono tabular-nums ${
                totalAccumulatedBalances >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {formatCurrency(totalAccumulatedBalances, language, cur)}
            </span>
          </div>
        </div>
      </div>

      {moduleBanner && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
            moduleBanner.kind === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          <span>{moduleBanner.msg}</span>
          <button type="button" onClick={() => setModuleBanner(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sub-module Tabs (Unified: Imports live exclusively in Central de Integrações) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-2.5">
        {(
          [
            { id: 'contratos_tvde', label: `Contratos TVDE (${drivers.length})`, icon: Table2 },
            { id: 'acertos_painel', label: `Acertos & Fecho (${drivers.length})`, icon: Calculator },
            { id: 'performance', label: 'Performance & Semana', icon: BarChart3 },
            { id: 'drivers', label: `Motoristas TVDE (${drivers.length})`, icon: UserCheck },
            { id: 'livrete_horas', label: 'Livrete & Horas TVDE (10h/24h)', icon: Clock },
            { id: 'vehicles_history', label: `Histórico de Viaturas (${driverAssignments.length})`, icon: CalendarClock },
            { id: 'settlements', label: `Acerto Detalhado (${driverSettlements.length})`, icon: Wallet },
            { id: 'earnings', label: `Fechos Uber / Bolt (${tvdeEarnings.length})`, icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 0: CONTRATOS TVDE (MODELO SIALOV) ==================== */}
      {activeTab === 'contratos_tvde' && (
        <TvdeSialovHub
          drivers={drivers}
          initialPeriodEnd={initialFilter?.periodEnd}
          onBanner={setModuleBanner}
          onNewContract={
            onNavigateModule ? () => onNavigateModule('contracts', { action: 'new' }) : undefined
          }
          onOpenDriverSettlementDetail={(_start, _end) => setActiveTab('acertos_painel')}
        />
      )}

      {/* ==================== TAB 0A: ACERTOS DE MOTORISTAS (PAINEL OPERACIONAL) ==================== */}
      {activeTab === 'acertos_painel' && (
        <TvdeAcertosPanel
          drivers={drivers}
          onBanner={setModuleBanner}
          initialPeriodStart={initialFilter?.periodStart}
          initialPeriodEnd={initialFilter?.periodEnd}
          onImportWeek={(start, end) =>
            onNavigateModule?.('integrations', {
              tab: 'import',
              periodStart: start,
              periodEnd: end,
            })
          }
        />
      )}

      {/* ==================== TAB 0B: PERFORMANCE & OPERAÇÃO SEMANAL ==================== */}
      {activeTab === 'performance' && (
        <TvdePerformancePanel
          drivers={drivers}
          onOpenIntegrations={
            onNavigateModule ? () => onNavigateModule('integrations', { tab: 'import' }) : undefined
          }
        />
      )}

      {/* ==================== TAB 0C: LIVRETE DIGITAL & HORAS TVDE ==================== */}
      {activeTab === 'livrete_horas' && <TvdeHoursMonitorPanel />}

      {/* ==================== TAB 1: MOTORISTAS TVDE (OPERACIONAL) ==================== */}
      {activeTab === 'drivers' && (
        <TvdeDriversOperationalTable
          drivers={drivers}
          vehicles={vehicles}
          canWrite={canWrite}
          language={language}
          currency={cur}
          onAddDriver={openNewDriver}
          onEditDriver={openEditDriver}
          onAssignVehicle={openAssignModal}
          onGenerateSettlement={openNewSettlement}
          onDownloadPdf={handleDownloadDriverPDF}
          onDeleteDriver={deleteClient}
          onBulkUpdateStatus={handleBulkUpdateDriverStatus}
        />
      )}

      {/* ==================== TAB 2: HISTÓRICO DE VIATURAS (DATA & HORA) ==================== */}
      {activeTab === 'vehicles_history' && (
        <DataTable
          tableId="tvde_vehicle_assignments"
          title="Histórico de Viaturas por Motorista (Data e Hora)"
          data={filteredAssignments}
          columns={assignmentColumns}
          searchKeys={(a) => `${a.driverName} ${a.vehiclePlate} ${a.startDateTime} ${a.endDateTime || ''}`}
          filterBar={
            <select
              value={assignmentDriverFilter}
              onChange={(e) => setAssignmentDriverFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="all">Motorista: Todos</option>
              {selectableDrivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          }
          primaryAction={
            canWrite ? (
              <button
                type="button"
                disabled={selectableDrivers.length === 0 || vehicles.length === 0}
                onClick={() => openAssignModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Car className="w-3.5 h-3.5" />
                <span>Associar / Trocar Viatura</span>
              </button>
            ) : undefined
          }
          rowActions={
            canWrite
              ? (a) => (
                  <div className="inline-flex items-center gap-1">
                    {a.active && (
                      <button
                        type="button"
                        onClick={() => {
                          setEndAssignTarget(a);
                          setEndAssignDateTime(formatDateTimeLocal());
                          setEndAssignKm(a.startKm || 0);
                        }}
                        className="px-2 py-1 text-[11px] font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer"
                      >
                        Encerrar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteDriverVehicleAssignment(a.id)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              : undefined
          }
        />
      )}

      {/* ==================== TAB 3: SECTION 19 ACERTO SEMANAL AUTOMÁTICO ==================== */}
      {activeTab === 'settlements' && (
        <DataTable
          tableId="tvde_settlements"
          title="Acerto Semanal Automático TVDE (Uber · Bolt · Uber Eats · PRIO · GALP · EV · Via Verde · Multas)"
          data={filteredSettlements}
          columns={settlementColumns}
          searchKeys={(s) => `${s.settlementNumber || ''} ${s.driverName} ${s.vehiclePlate || ''} ${s.periodStart} ${s.periodEnd}`}
          filterBar={
            <select
              value={settlementDriverFilter}
              onChange={(e) => setSettlementDriverFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="all">Motorista: Todos</option>
              {selectableDrivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          }
          primaryAction={
            canWrite ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={drivers.length === 0}
                  onClick={() => setBatchModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:border-[#C6A15B] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-[#C6A15B]" />
                  <span>Gerar Semana em Lote</span>
                </button>
                <button
                  type="button"
                  disabled={selectableDrivers.length === 0}
                  onClick={() => openNewSettlement()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Novo Acerto Semanal</span>
                </button>
              </div>
            ) : undefined
          }
          rowActions={(s) => (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDetailSettlement(s)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                title="Ver Relatório Detalhado e Histórico de Pagamentos"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const drv = clients.find((c) => c.id === s.driverId);
                  if (drv) handleDownloadDriverPDF(drv, s);
                }}
                className="p-1.5 rounded-lg text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                title="Extrato Individual PDF desta semana"
              >
                <FileDown className="w-3.5 h-3.5" />
              </button>
              {canWrite && !s.weekClosed && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditSettlement(s)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    title="Editar Acerto"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openPaySettlement(s)}
                    className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    title="Registar Pagamento / Recebimento"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {canApproveTvde && s.approvalStatus !== 'approved' && (
                <button
                  type="button"
                  onClick={async () => {
                    await approveDriverSettlement(s.id);
                    setModuleBanner({ kind: 'ok', msg: `Acerto ${s.settlementNumber || ''} aprovado pelo administrador.` });
                  }}
                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title="Aprovar Acerto (Admin)"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </button>
              )}
              {canApproveTvde && !s.weekClosed && (
                <button
                  type="button"
                  onClick={async () => {
                    await closeDriverSettlementWeek(s.id);
                    setModuleBanner({ kind: 'ok', msg: `Semana fechada e bloqueada contra edições (${s.driverName}).` });
                  }}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-[#C6A15B] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title="Fechar Semana (Bloquear)"
                >
                  <Lock className="w-3.5 h-3.5" />
                </button>
              )}
              {canApproveTvde && s.weekClosed && (
                <button
                  type="button"
                  onClick={() => {
                    setReopenTarget(s);
                    setReopenReason('');
                  }}
                  className="p-1.5 rounded-lg text-[#C6A15B] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title="Reabrir Semana mediante Autorização"
                >
                  <Unlock className="w-3.5 h-3.5" />
                </button>
              )}
              {canWrite && !s.weekClosed && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await deleteDriverSettlement(s.id);
                    } catch (err) {
                      setModuleBanner({ kind: 'err', msg: err instanceof Error ? err.message : 'Erro ao eliminar.' });
                    }
                  }}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title="Eliminar Acerto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        />
      )}

      {/* ==================== TAB 4: FECHOS UBER / BOLT / UBER EATS ==================== */}
      {activeTab === 'earnings' && (
        <DataTable
          tableId="tvde"
          title="Fechos de Plataformas (Uber, Bolt & Uber Eats)"
          data={filteredEarnings}
          columns={earningColumns}
          searchKeys={(e) => `${e.platform} ${e.driverName} ${e.vehiclePlate} ${e.periodStart}`}
          highlightId={highlightId}
          primaryAction={
            canWrite ? (
              <button
                type="button"
                onClick={openNewEarning}
                disabled={vehicles.length === 0 || selectableDrivers.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Registar Fecho Plataforma</span>
              </button>
            ) : undefined
          }
          filterBar={
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="all">Plataforma: Todas</option>
              <option value="uber">Uber</option>
              <option value="bolt">Bolt</option>
              <option value="uber_eats">Uber Eats</option>
              <option value="other">Outra</option>
            </select>
          }
          rowActions={
            canWrite
              ? (e) => (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditEarning(e)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTvdeEarning(e.id)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              : undefined
          }
        />
      )}

      {/* ==================== MODAL 1: CRIAR / EDITAR MOTORISTA TVDE ==================== */}
      <Modal
        open={driverModalOpen}
        size="xl"
        title={editingDriver ? `Motorista TVDE · ${editingDriver.name}` : 'Novo Motorista TVDE'}
        subtitle="Dados pessoais, códigos Uber/Bolt/Uber Eats, Certificado TVDE, Registo Criminal com validade configurável, IBAN, contrato e condições de acerto."
        onClose={() => setDriverModalOpen(false)}
      >
        <form onSubmit={handleDriverSubmit} className="space-y-5">
          {driverFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center justify-between ${
                driverFeedback.kind === 'ok'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              <span>{driverFeedback.msg}</span>
              <button type="button" onClick={() => setDriverFeedback(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quick OCR Bar for TVDE Docs */}
          <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
              {driverOcrLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#C6A15B]" />
              ) : (
                <ScanLine className="w-4 h-4 text-[#C6A15B]" />
              )}
              <span>Preenchimento rápido por OCR (Imagem):</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer">
                <span>Ler Cert. TVDE</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleDriverDocOcr(e.target.files?.[0], 'tvde_certificate')}
                />
              </label>
              <label className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer">
                <span>Ler Registo Criminal</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleDriverDocOcr(e.target.files?.[0], 'criminal_record')}
                />
              </label>
              <label className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer">
                <span>Ler Carta Condução</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleDriverDocOcr(e.target.files?.[0], 'driving_license')}
                />
              </label>
            </div>
          </div>

          {/* Dados Pessoais */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">1. Dados Pessoais &amp; Contactos</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Código Motorista</label>
                <input
                  value={driverForm.clientCode}
                  onChange={(e) => setDriverForm({ ...driverForm, clientCode: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Nome Completo *</label>
                <input
                  required
                  value={driverForm.name}
                  onChange={(e) => setDriverForm({ ...driverForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Estado</label>
                <select
                  value={driverForm.status}
                  onChange={(e) => setDriverForm({ ...driverForm, status: e.target.value as ClientStatus })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="active">{t.statusActive}</option>
                  <option value="overdue">{t.statusOverdue}</option>
                  <option value="blocked">{t.statusBlocked}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium">NIF / NIPC</label>
                  {driverForm.nif && (
                    <span className={`text-[10px] ${driverNifCheck.valid ? 'text-emerald-500' : 'text-red-500'}`}>
                      {driverNifCheck.valid ? 'OK' : 'Inválido'}
                    </span>
                  )}
                </div>
                <input
                  value={driverForm.nif}
                  onChange={(e) => setDriverForm({ ...driverForm, nif: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Telefone</label>
                <input
                  value={driverForm.phone}
                  onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">WhatsApp</label>
                <input
                  value={driverForm.whatsapp}
                  onChange={(e) => setDriverForm({ ...driverForm, whatsapp: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">E-mail</label>
                <input
                  type="email"
                  value={driverForm.email}
                  onChange={(e) => setDriverForm({ ...driverForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <NationalitySelect
                label="Nacionalidade"
                compact
                value={driverForm.nationality}
                onChange={(nationality) => setDriverForm({ ...driverForm, nationality })}
              />
              <div>
                <label className="block text-xs font-medium mb-1">Data Nascimento</label>
                <input
                  type="date"
                  value={driverForm.birthDate}
                  onChange={(e) => setDriverForm({ ...driverForm, birthDate: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <SmartIbanInput
                label="IBAN Inteligente (Pagamentos Semanais)"
                compact
                className="sm:col-span-2"
                value={driverForm.iban}
                onChange={(iban) => setDriverForm({ ...driverForm, iban })}
              />
            </div>
          </div>

          {/* Plataformas & Conformidade TVDE */}
          <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>2. Códigos de Plataformas &amp; Conformidade Legal TVDE</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Código Motorista Uber</label>
                <input
                  value={driverForm.uberCode}
                  onChange={(e) => setDriverForm({ ...driverForm, uberCode: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Código Motorista Bolt</label>
                <input
                  value={driverForm.boltCode}
                  onChange={(e) => setDriverForm({ ...driverForm, boltCode: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Código Uber Eats</label>
                <input
                  value={driverForm.uberEatsCode}
                  onChange={(e) => setDriverForm({ ...driverForm, uberEatsCode: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Certificado TVDE (CMTVDE)</label>
                <input
                  value={driverForm.tvdeCertificateNumber}
                  onChange={(e) => setDriverForm({ ...driverForm, tvdeCertificateNumber: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Validade Certificado TVDE</label>
                <input
                  type="date"
                  value={driverForm.tvdeCertificateExpiry}
                  onChange={(e) => setDriverForm({ ...driverForm, tvdeCertificateExpiry: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Nº Carta de Condução</label>
                <input
                  value={driverForm.licenseNumber}
                  onChange={(e) => setDriverForm({ ...driverForm, licenseNumber: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Validade Carta</label>
                <input
                  type="date"
                  value={driverForm.licenseExpiry}
                  onChange={(e) => setDriverForm({ ...driverForm, licenseExpiry: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            {/* Registo Criminal com Validade Configurável */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Registo Criminal (Cód./Ref.)</label>
                <input
                  value={driverForm.criminalRecordRef}
                  onChange={(e) => setDriverForm({ ...driverForm, criminalRecordRef: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Emissão Reg. Criminal</label>
                <input
                  type="date"
                  value={driverForm.criminalRecordIssueDate}
                  onChange={(e) => {
                    const issue = e.target.value;
                    setDriverForm((p) => ({
                      ...p,
                      criminalRecordIssueDate: issue,
                      criminalRecordExpiry: issue
                        ? addMonthsToDate(issue, p.criminalRecordValidityMonths)
                        : p.criminalRecordExpiry,
                    }));
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Validade Configurável (Meses)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={driverForm.criminalRecordValidityMonths}
                  onChange={(e) => {
                    const m = Math.max(1, Number(e.target.value) || 3);
                    setDriverForm((p) => ({
                      ...p,
                      criminalRecordValidityMonths: m,
                      criminalRecordExpiry: p.criminalRecordIssueDate
                        ? addMonthsToDate(p.criminalRecordIssueDate, m)
                        : p.criminalRecordExpiry,
                    }));
                  }}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Validade Calculada</label>
                <input
                  type="date"
                  value={driverForm.criminalRecordExpiry}
                  onChange={(e) => setDriverForm({ ...driverForm, criminalRecordExpiry: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>
          </div>

          {/* Condições Financeiras & Contrato */}
          <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              3. Contrato, Viatura &amp; Condições Financeiras
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Contrato Associado</label>
                <select
                  value={driverForm.activeContractId}
                  onChange={(e) => setDriverForm({ ...driverForm, activeContractId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Sem contrato associado</option>
                  {contracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.contractNumber} — {c.vehiclePlate} ({c.clientName})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Viatura Associada Atual</label>
                <select
                  value={driverForm.currentVehicleId}
                  onChange={(e) => setDriverForm({ ...driverForm, currentVehicleId: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="">Nenhuma (usar separador Histórico de Viaturas)</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Modelo de Acerto</label>
                <select
                  value={driverForm.billingModel}
                  onChange={(e) => setDriverForm({ ...driverForm, billingModel: e.target.value as TvdeBillingModel })}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="commission">Comissão (%)</option>
                  <option value="rent">Aluguer Semanal Fixo</option>
                  <option value="hybrid">Híbrido (Comissão + Aluguer)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Comissão Motorista (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={driverForm.commissionPct}
                  onChange={(e) => {
                    const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                    setDriverForm({ ...driverForm, commissionPct: pct, companyPct: Math.round((100 - pct) * 100) / 100 });
                  }}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Percentagem Empresa (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={driverForm.companyPct}
                  onChange={(e) => setDriverForm({ ...driverForm, companyPct: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Aluguer Semanal ({cur})</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={driverForm.weeklyRent}
                  onChange={(e) => setDriverForm({ ...driverForm, weeklyRent: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Saldo Acumulado ({cur})</label>
                <input
                  type="number"
                  step="0.01"
                  value={driverForm.accumulatedBalance}
                  onChange={(e) => setDriverForm({ ...driverForm, accumulatedBalance: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            {/* Individual weekly settlement rules */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800">
              <div>
                <label className="block text-[11px] font-medium mb-1">Imputação Combustível / EV (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={driverForm.deductFuelPct}
                  onChange={(e) => setDriverForm({ ...driverForm, deductFuelPct: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Imputação Via Verde (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={driverForm.deductViaVerdePct}
                  onChange={(e) => setDriverForm({ ...driverForm, deductViaVerdePct: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="flex flex-col justify-center gap-1.5 text-[11px]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={driverForm.platformCommissionAlreadyDeducted}
                    onChange={(e) => setDriverForm({ ...driverForm, platformCommissionAlreadyDeducted: e.target.checked })}
                    className="accent-[#C6A15B]"
                  />
                  <span>Receitas já líquidas da comissão da plataforma</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={driverForm.deductFinesAuto}
                    onChange={(e) => setDriverForm({ ...driverForm, deductFinesAuto: e.target.checked })}
                    className="accent-[#C6A15B]"
                  />
                  <span>Descontar multas aprovadas automaticamente</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setDriverModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={driverSaving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {driverSaving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 2: ASSOCIAR / TROCAR VIATURA (DATA & HORA) ==================== */}
      <Modal
        open={assignModalOpen}
        size="md"
        title="Associar / Trocar Viatura do Motorista"
        subtitle="Regista o início exato com data e hora. Se o motorista tiver outra viatura ativa, a associação anterior será encerrada automaticamente no mesmo instante."
        onClose={() => setAssignModalOpen(false)}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Motorista *</label>
            <select
              required
              value={assignForm.driverId}
              onChange={(e) => setAssignForm({ ...assignForm, driverId: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <option value="">Selecionar motorista...</option>
              {selectableDrivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} {d.tvdeProfile?.currentVehiclePlate ? `(Atual: ${d.tvdeProfile.currentVehiclePlate})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Viatura *</label>
            <select
              required
              value={assignForm.vehicleId}
              onChange={(e) => {
                const v = vehicles.find((item) => item.id === e.target.value);
                setAssignForm({ ...assignForm, vehicleId: e.target.value, startKm: v?.currentKm || 0 });
              }}
              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            >
              <option value="">Selecionar viatura...</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate} — {v.brand} {v.model} ({v.currentKm} km)
                </option>
              ))}
            </select>
          </div>

          {assignVehicleCoverage && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                assignVehicleCoverage.valid
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              {assignVehicleCoverage.valid ? (
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>
                {assignVehicleCoverage.valid
                  ? `Cobertura TVDE/Uber Eats válida · Apólice ${assignVehicleCoverage.policy?.policyNumber} (${assignVehicleCoverage.policy?.insurerName}) até ${assignVehicleCoverage.policy?.expiryDate}.`
                  : assignVehicleCoverage.reason}
              </span>
            </div>
          )}

          {assignError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {assignError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Data e Hora de Início *</label>
              <input
                type="datetime-local"
                required
                value={assignForm.startDateTime}
                onChange={(e) => setAssignForm({ ...assignForm, startDateTime: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Quilómetros Iniciais</label>
              <input
                type="number"
                min={0}
                value={assignForm.startKm}
                onChange={(e) => setAssignForm({ ...assignForm, startKm: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Notas de Entrega / Turno</label>
            <textarea
              rows={2}
              value={assignForm.notes}
              onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssignModalOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={assignSaving || (assignVehicleCoverage !== null && !assignVehicleCoverage.valid)}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-40 cursor-pointer"
            >
              {assignSaving ? 'A associar...' : 'Confirmar Associação'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Encerrar Associação de Viatura */}
      <Modal
        open={Boolean(endAssignTarget)}
        size="md"
        title={`Encerrar Utilização · ${endAssignTarget?.vehiclePlate || ''}`}
        subtitle={endAssignTarget ? `Motorista: ${endAssignTarget.driverName}` : undefined}
        onClose={() => setEndAssignTarget(null)}
      >
        <form onSubmit={handleEndAssignment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Data e Hora de Fim *</label>
              <input
                type="datetime-local"
                required
                value={endAssignDateTime}
                onChange={(e) => setEndAssignDateTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Quilómetros Finais</label>
              <input
                type="number"
                min={0}
                value={endAssignKm}
                onChange={(e) => setEndAssignKm(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEndAssignTarget(null)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={assignSaving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
            >
              Encerrar Período
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 3: SECTION 19 ACERTO SEMANAL AUTOMÁTICO ==================== */}
      <Modal
        open={settleModalOpen}
        size="xl"
        title={
          editingSettlement
            ? `Editar Acerto Semanal · ${editingSettlement.settlementNumber || editingSettlement.driverName}`
            : 'Gerar Acerto Semanal Automático TVDE'
        }
        subtitle="Reúne automaticamente Uber, Bolt, Uber Eats, gorjetas, incentivos, PRIO, GALP, carregamentos EV, Via Verde, adiantamentos, multas aprovadas e saldo anterior sem descontar comissões em duplicado."
        onClose={() => setSettleModalOpen(false)}
      >
        <form onSubmit={handleSettlementSubmit} className="space-y-4">
          {settleError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {settleError}
            </div>
          )}

          {/* Header: Driver, Vehicle, Week */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Motorista *</label>
              <select
                required
                disabled={Boolean(editingSettlement)}
                value={settleForm.driverId}
                onChange={(e) => {
                  const id = e.target.value;
                  const auto = computeAutoPeriodNumbers(id, settleForm.periodStart, settleForm.periodEnd);
                  setSettleForm((p) => ({ ...p, driverId: id, ...auto }));
                }}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 disabled:opacity-60"
              >
                <option value="">Selecionar motorista...</option>
                {selectableDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Viatura Principal</label>
              <select
                value={settleForm.vehicleId}
                onChange={(e) => setSettleForm({ ...settleForm, vehicleId: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Opcional...</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Início Semana *</label>
              <input
                type="date"
                required
                value={settleForm.periodStart}
                onChange={(e) => {
                  const s = e.target.value;
                  const auto = computeAutoPeriodNumbers(settleForm.driverId, s, settleForm.periodEnd);
                  setSettleForm((p) => ({ ...p, periodStart: s, ...auto }));
                }}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Fim Semana *</label>
              <input
                type="date"
                required
                value={settleForm.periodEnd}
                onChange={(e) => {
                  const end = e.target.value;
                  const auto = computeAutoPeriodNumbers(settleForm.driverId, settleForm.periodStart, end);
                  setSettleForm((p) => ({ ...p, periodEnd: end, ...auto }));
                }}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {/* 1. Revenues + Tips + Incentives */}
          <div className="space-y-2 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                1. Receitas das Plataformas, Gorjetas &amp; Incentivos
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settleForm.platformCommissionAlreadyDeducted}
                  onChange={(e) =>
                    setSettleForm({ ...settleForm, platformCommissionAlreadyDeducted: e.target.checked })
                  }
                  className="accent-[#C6A15B]"
                />
                <span>Anti-Duplo Desconto: valores já vêm líquidos da comissão da plataforma</span>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium mb-1">Receitas Uber</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.uberGross}
                  onChange={(e) => setSettleForm({ ...settleForm, uberGross: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Receitas Bolt</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.boltGross}
                  onChange={(e) => setSettleForm({ ...settleForm, boltGross: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Receitas Uber Eats</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.uberEatsGross}
                  onChange={(e) => setSettleForm({ ...settleForm, uberEatsGross: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Gorjetas</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.tips}
                  onChange={(e) => setSettleForm({ ...settleForm, tips: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Incentivos / Bónus</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.incentives}
                  onChange={(e) => setSettleForm({ ...settleForm, incentives: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Com. Plataforma Uber</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.uberPlatformFee}
                  onChange={(e) => setSettleForm({ ...settleForm, uberPlatformFee: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Com. Plataforma Bolt</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.boltPlatformFee}
                  onChange={(e) => setSettleForm({ ...settleForm, boltPlatformFee: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Com. Uber Eats</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.uberEatsPlatformFee}
                  onChange={(e) => setSettleForm({ ...settleForm, uberEatsPlatformFee: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Motorista (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={settleForm.commissionPct}
                  onChange={(e) => {
                    const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                    setSettleForm({ ...settleForm, commissionPct: pct, companyPct: round2(100 - pct) });
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Comissão SAF (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={settleForm.companyPct}
                  onChange={(e) => setSettleForm({ ...settleForm, companyPct: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>
          </div>

          {/* 2. Operational Costs: Rent, PRIO, GALP, EV, Via Verde, Advances, Approved Fines, Adjustments */}
          <div className="space-y-2 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 block">
              2. Aluguer, Combustíveis (PRIO / GALP / EV), Via Verde, Adiantamentos, Multas &amp; Ajustes
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium mb-1">Aluguer Viatura</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.weeklyRent}
                  onChange={(e) => setSettleForm({ ...settleForm, weeklyRent: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Combustível PRIO</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.fuelPrioCost}
                  onChange={(e) => setSettleForm({ ...settleForm, fuelPrioCost: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Combustível GALP</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.fuelGalpCost}
                  onChange={(e) => setSettleForm({ ...settleForm, fuelGalpCost: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Carregamentos EV</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.electricChargingCost}
                  onChange={(e) => setSettleForm({ ...settleForm, electricChargingCost: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Via Verde</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.viaVerdeCost}
                  onChange={(e) => setSettleForm({ ...settleForm, viaVerdeCost: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] font-medium mb-1">Adiantamentos</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.advances}
                  onChange={(e) => setSettleForm({ ...settleForm, advances: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">
                  Multas Aprovadas {settleForm.linkedFineIds.length > 0 ? `(${settleForm.linkedFineIds.length})` : ''}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.approvedFinesCost}
                  onChange={(e) => setSettleForm({ ...settleForm, approvedFinesCost: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Outros Descontos</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.discounts}
                  onChange={(e) => setSettleForm({ ...settleForm, discounts: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Ajustes (+/-)</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.otherAdjustments}
                  onChange={(e) => setSettleForm({ ...settleForm, otherAdjustments: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Saldo Anterior</label>
                <input
                  type="number"
                  step="0.01"
                  value={settleForm.previousBalance}
                  onChange={(e) => setSettleForm({ ...settleForm, previousBalance: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] font-medium mb-1">Motivo de Outros Ajustes</label>
                <input
                  value={settleForm.adjustmentsNote}
                  onChange={(e) => setSettleForm({ ...settleForm, adjustmentsNote: e.target.value })}
                  placeholder="Ex.: Lavagem extra, bónus assiduidade..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Pagamento Imediato ({cur})</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settleForm.paymentsMade}
                  onChange={(e) => setSettleForm({ ...settleForm, paymentsMade: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Estado do Acerto</label>
                <select
                  value={settleForm.status}
                  onChange={(e) => setSettleForm({ ...settleForm, status: e.target.value as SettlementStatus })}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="open">Em Aberto</option>
                  <option value="settled">Liquidado</option>
                </select>
              </div>
            </div>
          </div>

          {/* Live Automatic Settlement Preview Box */}
          <div className="p-4 rounded-xl bg-zinc-950 text-white border border-zinc-800 grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div>
              <div className="text-[10px] text-zinc-400">Base Líquida Plat.</div>
              <div className="text-sm font-mono font-bold">{formatCurrency(settlementCalc.netPlatformRevenue, language, cur)}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Comissão SAF ({settleForm.companyPct}%)</div>
              <div className="text-sm font-mono font-bold text-[#C6A15B]">{formatCurrency(settlementCalc.companyShare, language, cur)}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Quota Mot. ({settleForm.commissionPct}%)</div>
              <div className="text-sm font-mono font-bold text-emerald-400">{formatCurrency(settlementCalc.driverShare, language, cur)}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Deduções Totais</div>
              <div className="text-sm font-mono font-bold text-red-400">-{formatCurrency(settlementCalc.deductions, language, cur)}</div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Líquido Semana</div>
              <div className={`text-sm font-mono font-bold ${settlementCalc.netSettlement >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {formatCurrency(settlementCalc.netSettlement, language, cur)}
              </div>
              <div className="text-[10px] text-zinc-400">
                {settlementCalc.netSettlement >= 0 ? 'A pagar ao motorista' : 'A receber do motorista'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">Saldo Final Acum.</div>
              <div className={`text-sm font-mono font-bold ${settlementCalc.newBalance >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {formatCurrency(settlementCalc.newBalance, language, cur)}
              </div>
            </div>
          </div>

          {!editingSettlement && (
            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settleAutoPost}
                onChange={(e) => setSettleAutoPost(e.target.checked)}
                className="accent-[#C6A15B]"
              />
              <span>
                Gerar automaticamente Conta a Pagar (se líquido &gt; 0) ou Conta a Receber (se líquido &lt; 0) em Finanças
              </span>
            </label>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() =>
                setSettleForm((p) => ({
                  ...p,
                  paymentsMade: Math.max(0, round2(p.previousBalance + settlementCalc.netSettlement)),
                  status: 'settled',
                }))
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#C6A15B]" />
              <span>Liquidar Saldo Total</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSettleModalOpen(false)}
                className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={settleSaving}
                className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {settleSaving ? 'A guardar...' : 'Guardar Acerto Semanal'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 3B: GERAR SEMANA EM LOTE ==================== */}
      <Modal
        open={batchModalOpen}
        size="md"
        title="Gerar Acertos Semanais em Lote"
        subtitle="Calcula automaticamente o acerto semanal de todos os motoristas TVDE ativos com base nas regras individuais, integrações e multas aprovadas."
        onClose={() => setBatchModalOpen(false)}
      >
        <form onSubmit={handleBatchGenerateWeek} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Início da Semana *</label>
              <input
                type="date"
                required
                value={batchStart}
                onChange={(e) => setBatchStart(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Fim da Semana *</label>
              <input
                type="date"
                required
                value={batchEnd}
                onChange={(e) => setBatchEnd(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={batchAutoPost}
              onChange={(e) => setBatchAutoPost(e.target.checked)}
              className="accent-[#C6A15B]"
            />
            <span>Criar Contas a Pagar / Receber automaticamente em Finanças</span>
          </label>
          <p className="text-[11px] text-zinc-500">
            Motoristas ativos elegíveis: <strong>{drivers.filter((d) => d.status === 'active').length}</strong>. Acertos já existentes para o mesmo período serão ignorados automaticamente.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBatchModalOpen(false)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={batchRunning}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {batchRunning ? 'A calcular lote...' : 'Gerar Acertos da Semana'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 3C: RELATÓRIO DETALHADO & HISTÓRICO DE PAGAMENTOS ==================== */}
      <Modal
        open={Boolean(detailSettlement)}
        size="xl"
        title={`Extrato Semanal Detalhado · ${detailSettlement?.settlementNumber || ''}`}
        subtitle={
          detailSettlement
            ? `${detailSettlement.driverName} (${detailSettlement.vehiclePlate || 'Sem viatura'}) · ${detailSettlement.periodStart} a ${detailSettlement.periodEnd}`
            : undefined
        }
        onClose={() => setDetailSettlement(null)}
      >
        {detailSettlement && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs">
                <div className="font-semibold text-zinc-900 dark:text-white mb-2">Receitas &amp; Comissões</div>
                <div className="flex justify-between"><span>Receitas Uber</span><span className="font-mono">{formatCurrency(detailSettlement.uberGross, language, cur)}</span></div>
                <div className="flex justify-between"><span>Receitas Bolt</span><span className="font-mono">{formatCurrency(detailSettlement.boltGross, language, cur)}</span></div>
                <div className="flex justify-between"><span>Receitas Uber Eats</span><span className="font-mono">{formatCurrency(detailSettlement.uberEatsGross, language, cur)}</span></div>
                <div className="flex justify-between"><span>Gorjetas</span><span className="font-mono">{formatCurrency(detailSettlement.tips || 0, language, cur)}</span></div>
                <div className="flex justify-between"><span>Incentivos</span><span className="font-mono">{formatCurrency(detailSettlement.incentives || 0, language, cur)}</span></div>
                <div className="flex justify-between text-zinc-500">
                  <span>Comissões das Plataformas</span>
                  <span className="font-mono">
                    {formatCurrency(detailSettlement.platformFeesTotal || 0, language, cur)}{' '}
                    {detailSettlement.platformCommissionAlreadyDeducted ? '(já deduzidas)' : '(deduzidas)'}
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-zinc-200 dark:border-zinc-800 font-semibold">
                  <span>Comissão SAF ({detailSettlement.companyPct}%)</span>
                  <span className="font-mono text-[#9A7732] dark:text-[#D4AF37]">-{formatCurrency(detailSettlement.companyShare, language, cur)}</span>
                </div>
                <div className="flex justify-between font-semibold text-emerald-600 dark:text-emerald-400">
                  <span>Quota Motorista ({detailSettlement.commissionPct}%)</span>
                  <span className="font-mono">{formatCurrency(detailSettlement.driverShare, language, cur)}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs">
                <div className="font-semibold text-zinc-900 dark:text-white mb-2">Custos, Multas &amp; Saldo</div>
                <div className="flex justify-between"><span>Aluguer Viatura</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.weeklyRent, language, cur)}</span></div>
                <div className="flex justify-between"><span>Combustível PRIO</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.fuelPrioCost ?? detailSettlement.fuelCost, language, cur)}</span></div>
                <div className="flex justify-between"><span>Combustível GALP</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.fuelGalpCost || 0, language, cur)}</span></div>
                <div className="flex justify-between"><span>Carregamentos Elétricos</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.electricChargingCost || 0, language, cur)}</span></div>
                <div className="flex justify-between"><span>Via Verde / Portagens</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.viaVerdeCost ?? detailSettlement.tollsCost, language, cur)}</span></div>
                <div className="flex justify-between"><span>Adiantamentos</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.advances, language, cur)}</span></div>
                <div className="flex justify-between"><span>Multas Aprovadas</span><span className="font-mono text-red-500">-{formatCurrency(detailSettlement.approvedFinesCost || 0, language, cur)}</span></div>
                <div className="flex justify-between"><span>Outros Ajustes {detailSettlement.adjustmentsNote ? `(${detailSettlement.adjustmentsNote})` : ''}</span><span className="font-mono">{formatCurrency(detailSettlement.otherAdjustments || 0, language, cur)}</span></div>
                <div className="flex justify-between pt-1.5 border-t border-zinc-200 dark:border-zinc-800 font-bold">
                  <span>Valor Líquido da Semana</span>
                  <span className={`font-mono ${detailSettlement.netSettlement >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                    {formatCurrency(detailSettlement.netSettlement, language, cur)}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-500"><span>Saldo Anterior</span><span className="font-mono">{formatCurrency(detailSettlement.previousBalance, language, cur)}</span></div>
                <div className="flex justify-between font-bold text-sm">
                  <span>Saldo Final Acumulado</span>
                  <span className="font-mono">{formatCurrency(detailSettlement.newBalance, language, cur)}</span>
                </div>
              </div>
            </div>

            {/* Governance & Audit bar */}
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                Aprovação Admin:{' '}
                <strong>
                  {detailSettlement.approvalStatus === 'approved'
                    ? `Aprovado por ${detailSettlement.approvedBy || 'Admin'}`
                    : 'Pendente de aprovação'}
                </strong>
                {' · '}
                Fecho Semanal:{' '}
                <strong>
                  {detailSettlement.weekClosed
                    ? `Fechado por ${detailSettlement.closedBy || 'Admin'}`
                    : 'Semana Aberta'}
                </strong>
                {detailSettlement.reopenReason && (
                  <span className="text-amber-600 dark:text-amber-400 ml-2">
                    (Reaberto por {detailSettlement.reopenedBy}: {detailSettlement.reopenReason})
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  const drv = clients.find((c) => c.id === detailSettlement.driverId);
                  if (drv) handleDownloadDriverPDF(drv, detailSettlement);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Descarregar PDF Individual</span>
              </button>
            </div>

            {/* Payment History */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Histórico de Pagamentos / Recebimentos ({detailSettlement.paymentHistory?.length || 0})
              </div>
              {detailSettlement.paymentHistory && detailSettlement.paymentHistory.length > 0 ? (
                <div className="border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500">
                      <tr>
                        <th className="text-left px-3 py-2">Data</th>
                        <th className="text-left px-3 py-2">Sentido</th>
                        <th className="text-left px-3 py-2">Método</th>
                        <th className="text-left px-3 py-2">Referência</th>
                        <th className="text-right px-3 py-2">Montante</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {detailSettlement.paymentHistory.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono">{p.date}</td>
                          <td className="px-3 py-2">
                            {p.direction === 'paid_to_driver' ? 'Pago ao Motorista' : 'Recebido do Motorista'}
                          </td>
                          <td className="px-3 py-2">{p.method}</td>
                          <td className="px-3 py-2 font-mono">{p.reference || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">
                            {formatCurrency(p.amount, language, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-zinc-500">Nenhum pagamento parcial ou liquidação registada neste acerto.</p>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ==================== MODAL 3D: REGISTAR PAGAMENTO / RECEBIMENTO ==================== */}
      <Modal
        open={Boolean(paySettlementTarget)}
        size="md"
        title={`Registar Movimento · ${paySettlementTarget?.driverName || ''}`}
        subtitle="Lança o pagamento ou recebimento no histórico do acerto, atualiza o saldo acumulado e cria o lançamento em Finanças & Tesouraria."
        onClose={() => setPaySettlementTarget(null)}
      >
        <form onSubmit={handlePaySettlementSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Sentido do Movimento</label>
              <select
                value={payForm.direction}
                onChange={(e) =>
                  setPayForm({ ...payForm, direction: e.target.value as 'paid_to_driver' | 'received_from_driver' })
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="paid_to_driver">Pagar ao Motorista (Saída)</option>
                <option value="received_from_driver">Receber do Motorista (Entrada)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Montante ({cur}) *</label>
              <input
                type="number"
                required
                min={0.01}
                step="0.01"
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Data *</label>
              <input
                type="date"
                required
                value={payForm.date}
                onChange={(e) => setPayForm({ ...payForm, date: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Método</label>
              <select
                value={payForm.method}
                onChange={(e) => setPayForm({ ...payForm, method: e.target.value as PaymentMethod })}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="bank_transfer">Transferência Bancária</option>
                <option value="mbway">MB Way</option>
                <option value="pix">PIX</option>
                <option value="cash">Numerário</option>
                <option value="multibanco">Multibanco</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Conta Bancária / Caixa</label>
              <select
                value={payForm.bankAccountId}
                onChange={(e) => setPayForm({ ...payForm, bankAccountId: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Sem conta associada</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatCurrency(b.currentBalance, language, b.currency || cur)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Referência / Comprovativo</label>
              <input
                value={payForm.reference}
                onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPaySettlementTarget(null)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={paySaving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
            >
              {paySaving ? 'A registar...' : 'Confirmar Pagamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 3E: REABERTURA MEDIANTE AUTORIZAÇÃO ==================== */}
      <Modal
        open={Boolean(reopenTarget)}
        size="md"
        title={`Reabrir Semana Fechada · ${reopenTarget?.settlementNumber || ''}`}
        subtitle="A reabertura fica registada permanentemente no histórico de auditoria com o nome do autorizador e o motivo."
        onClose={() => setReopenTarget(null)}
      >
        <form onSubmit={handleReopenSubmit} className="space-y-4">
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Esta ação desbloqueia o acerto semanal de {reopenTarget?.driverName} para edição ou novos pagamentos.</span>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Motivo da Reabertura Autorizada *</label>
            <textarea
              required
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Indique o motivo (ex.: fatura Via Verde recebida tardiamente, correção de multa aprovada...)"
              className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenTarget(null)}
              className="px-4 py-2 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={reopenSaving || !reopenReason.trim()}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {reopenSaving ? 'A reabrir...' : 'Autorizar Reabertura'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ==================== MODAL 4: FECHO UBER / BOLT / UBER EATS ==================== */}
      <Modal
        open={earningModalOpen}
        title={editingEarning ? 'Editar Fecho Plataforma' : 'Novo Fecho TVDE (Uber / Bolt / Uber Eats)'}
        onClose={() => setEarningModalOpen(false)}
      >
        <form onSubmit={handleEarningSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Plataforma</label>
              <select
                value={earningForm.platform}
                onChange={(e) => setEarningForm({ ...earningForm, platform: e.target.value as TvdePlatform })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="uber">Uber</option>
                <option value="bolt">Bolt</option>
                <option value="uber_eats">Uber Eats</option>
                <option value="other">Outra</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Motorista *</label>
              <select
                required
                value={earningForm.driverId}
                onChange={(e) => {
                  const drv = selectableDrivers.find((d) => d.id === e.target.value);
                  setEarningForm({
                    ...earningForm,
                    driverId: e.target.value,
                    vehicleId: drv?.tvdeProfile?.currentVehicleId || earningForm.vehicleId,
                  });
                }}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar motorista...</option>
                {selectableDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Viatura *</label>
              <select
                required
                value={earningForm.vehicleId}
                onChange={(e) => setEarningForm({ ...earningForm, vehicleId: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Selecionar viatura...</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} — {v.brand} {v.model}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Início Período *</label>
              <input
                type="date"
                required
                value={earningForm.periodStart}
                onChange={(e) => setEarningForm({ ...earningForm, periodStart: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Fim Período *</label>
              <input
                type="date"
                required
                value={earningForm.periodEnd}
                onChange={(e) => setEarningForm({ ...earningForm, periodEnd: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Estado</label>
              <select
                value={earningForm.status}
                onChange={(e) => setEarningForm({ ...earningForm, status: e.target.value as TvdeStatus })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="settled">{t.statusSettled}</option>
                <option value="pending">{t.statusPending}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Faturação Bruta ({cur})</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={earningForm.grossAmount}
                onChange={(e) => {
                  const gross = Number(e.target.value);
                  setEarningForm((p) => ({
                    ...p,
                    grossAmount: gross,
                    netAmount: Math.round((gross - p.platformFee + p.tips + p.tollsReimbursed) * 100) / 100,
                  }));
                }}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Comissão Plataforma ({cur})</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={earningForm.platformFee}
                onChange={(e) => {
                  const fee = Number(e.target.value);
                  setEarningForm((p) => ({
                    ...p,
                    platformFee: fee,
                    netAmount: Math.round((p.grossAmount - fee + p.tips + p.tollsReimbursed) * 100) / 100,
                  }));
                }}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Receita Líquida ({cur})</label>
              <input
                type="number"
                step="0.01"
                value={earningForm.netAmount}
                onChange={(e) => setEarningForm({ ...earningForm, netAmount: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </div>
          </div>

          {!editingEarning && (
            <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoPostEarning}
                onChange={(e) => setAutoPostEarning(e.target.checked)}
                className="accent-[#C6A15B] rounded"
              />
              <span>Lançar automaticamente esta receita em Finanças &amp; Faturação</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setEarningModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={earningSaving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {earningSaving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
