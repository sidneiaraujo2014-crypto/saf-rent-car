import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  LifeBuoy,
  Lock,
  MessageSquare,
  Receipt,
  Send,
  Shield,
  UserCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../lib/format';
import { DriverSettlement, PortalRequest, PortalRequestType } from '../types/erp';
import { filterMultiDriverMovementsForDriver } from '../lib/fleetConnectorsEngine';
import { exportDriverStatementPDF } from '../lib/exportUtils';
import { DriverTimeClockApp } from '../components/DriverTimeClockApp';

interface PortalModuleProps {
  forcedMode?: 'client' | 'driver';
}

export const PortalModule: React.FC<PortalModuleProps> = ({ forcedMode }) => {
  const {
    user,
    userProfile,
    isAdmin,
    activeCompany,
    clients,
    vehicles,
    contracts,
    invoices,
    transactions,
    deposits,
    inspections,
    documents,
    tvdeEarnings,
    driverAssignments,
    driverSettlements,
    integrationRecords,
    portalRequests,
    savePortalRequest,
    replyPortalRequest,
    escalatePortalRequestToErp,
    getIdToken,
    language,
  } = useErp();

  const currency = activeCompany.currency || 'EUR';
  const role = userProfile?.role || 'employee';
  const isLockedClient = forcedMode === 'client' || (role === 'client' && !isAdmin);
  const isLockedDriver = forcedMode === 'driver' || (role === 'driver' && !isAdmin);

  const clientList = useMemo(
    () => clients.filter((c) => c.type !== 'driver'),
    [clients]
  );
  const driverList = useMemo(
    () => clients.filter((c) => c.type === 'driver' || c.type === 'both' || Boolean(c.tvdeProfile)),
    [clients]
  );

  // Admin can preview a specific client/driver or manage incoming portal requests
  const [adminView, setAdminView] = useState<'client' | 'driver' | 'inbox'>(
    isLockedDriver ? 'driver' : isLockedClient ? 'client' : 'client'
  );
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [selectedDriverId, setSelectedDriverId] = useState<string>('');
  const [driverPortalTab, setDriverPortalTab] = useState<'livrete' | 'overview'>('livrete');

  // Request submission form
  const [reqType, setReqType] = useState<PortalRequestType>(
    isLockedDriver ? 'breakdown_report' : 'roadside_assistance'
  );
  const [reqSubject, setReqSubject] = useState('');
  const [reqMessage, setReqMessage] = useState('');
  const [reqUrgency, setReqUrgency] = useState<PortalRequest['urgency']>('normal');
  const [reqLocation, setReqLocation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  // Admin reply box & escalation feedback
  const [replyTextById, setReplyTextById] = useState<Record<string, string>>({});
  const [escalateBanner, setEscalateBanner] = useState<{ ok: boolean; msg: string } | null>(null);
  const [escalatingId, setEscalatingId] = useState<string | null>(null);
  const [portalSecurityError, setPortalSecurityError] = useState<string | null>(null);

  // Resolve the strictly authorized Client or Driver entity (linkedClientId/linkedDriverId takes precedence over email)
  const activeClient = useMemo(() => {
    const userEmail = (userProfile?.email || user?.email || '').toLowerCase();
    if (isLockedClient) {
      if (userProfile?.linkedClientId) {
        const linked = clients.find((c) => c.id === userProfile.linkedClientId);
        if (linked) return linked;
      }
      return clients.find((c) => (c.email || '').toLowerCase() === userEmail) || null;
    }
    if (selectedClientId) return clients.find((c) => c.id === selectedClientId) || null;
    return clientList[0] || clients[0] || null;
  }, [clients, clientList, isLockedClient, selectedClientId, userProfile?.linkedClientId, userProfile?.email, user?.email]);

  const activeDriver = useMemo(() => {
    const userEmail = (userProfile?.email || user?.email || '').toLowerCase();
    if (isLockedDriver) {
      if (userProfile?.linkedDriverId) {
        const linked = clients.find((c) => c.id === userProfile.linkedDriverId);
        if (linked) return linked;
      }
      return clients.find((c) => (c.email || '').toLowerCase() === userEmail) || null;
    }
    if (selectedDriverId) return clients.find((c) => c.id === selectedDriverId) || null;
    return driverList[0] || clients[0] || null;
  }, [clients, driverList, isLockedDriver, selectedDriverId, userProfile?.linkedDriverId, userProfile?.email, user?.email]);

  const effectiveMode: 'client' | 'driver' | 'inbox' = isLockedClient
    ? 'client'
    : isLockedDriver
      ? 'driver'
      : adminView;

  // Strictly isolated Client Data
  const clientData = useMemo(() => {
    if (!activeClient) {
      return {
        contracts: [],
        invoices: [],
        payments: [],
        deposits: [],
        inspections: [],
        documents: [],
        requests: [],
      };
    }
    const cid = activeClient.id;
    const cContracts = contracts.filter((c) => c.clientId === cid);
    const cContractIds = new Set(cContracts.map((c) => c.id));
    const cInvoices = invoices.filter((i) => i.clientId === cid);
    const cPayments = transactions.filter((t) => t.clientId === cid && t.type === 'income');
    const cDeposits = deposits.filter((d) => d.clientId === cid || (d.contractId && cContractIds.has(d.contractId)));
    const cInspections = inspections.filter((i) => i.clientId === cid || (i.contractId && cContractIds.has(i.contractId)));
    const cDocs = documents.filter((d) => d.entityId === cid);
    const cReqs = portalRequests.filter(
      (r) =>
        r.requesterRole === 'client' &&
        (r.linkedClientId === cid || r.requesterUserId === user?.uid)
    );
    return {
      contracts: cContracts,
      invoices: cInvoices,
      payments: cPayments,
      deposits: cDeposits,
      inspections: cInspections,
      documents: cDocs,
      requests: cReqs,
    };
  }, [activeClient, contracts, invoices, transactions, deposits, inspections, documents, portalRequests, user?.uid]);

  // Strictly isolated Driver TVDE Data
  const driverData = useMemo(() => {
    if (!activeDriver) {
      return {
        assignment: null,
        vehicle: null,
        earnings: [],
        settlements: [],
        fuelAndTolls: [],
        inspections: [],
        documents: [],
        requests: [],
        netBalance: 0,
      };
    }
    const did = activeDriver.id;
    const activeAssign =
      driverAssignments.find((a) => a.driverId === did && a.active) ||
      driverAssignments.find((a) => a.driverId === did) ||
      null;
    const assignedVehicle = activeAssign ? vehicles.find((v) => v.id === activeAssign.vehicleId) || null : null;
    const dEarnings = tvdeEarnings.filter((e) => e.driverId === did);
    const dSettlements = driverSettlements.filter((s) => s.driverId === did);
    // Strict driver-level isolation: NEVER expose another driver's movements even on shared vehicles!
    const dIsolatedMovements = filterMultiDriverMovementsForDriver(integrationRecords, did);
    const dFuelTolls = dIsolatedMovements.filter(
      (r) => r.platform === 'prio' || r.platform === 'prio_electric' || r.platform === 'galp' || r.platform === 'via_verde'
    );
    const dInspections = inspections.filter(
      (i) => i.driverId === did || i.clientId === did
    );
    const dDocs = documents.filter((d) => d.entityId === did);
    const dReqs = portalRequests.filter(
      (r) =>
        r.requesterRole === 'driver' &&
        (r.linkedClientId === did || r.requesterUserId === user?.uid)
    );
    const netBalance = dSettlements.reduce((acc, s) => acc + (Number(s.netSettlement) || 0), 0);
    return {
      assignment: activeAssign,
      vehicle: assignedVehicle,
      earnings: dEarnings,
      settlements: dSettlements,
      isolatedMovements: dIsolatedMovements,
      fuelAndTolls: dFuelTolls,
      inspections: dInspections,
      documents: dDocs,
      requests: dReqs,
      netBalance: Math.round(netBalance * 100) / 100,
    };
  }, [
    activeDriver,
    driverAssignments,
    vehicles,
    tvdeEarnings,
    driverSettlements,
    integrationRecords,
    inspections,
    documents,
    portalRequests,
    user?.uid,
  ]);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqSubject.trim() || !reqMessage.trim()) return;
    setSubmitting(true);
    setSubmittedNotice(null);
    try {
      const entity = effectiveMode === 'driver' ? activeDriver : activeClient;
      const vehicle = effectiveMode === 'driver' ? driverData.vehicle : null;
      await savePortalRequest({
        requesterRole: effectiveMode === 'driver' ? 'driver' : 'client',
        requesterUserId: user?.uid || '',
        requesterEmail: userProfile?.email || user?.email || entity?.email || '',
        requesterName: entity?.name || userProfile?.displayName || 'Utilizador Portal',
        linkedClientId: entity?.id,
        vehicleId: vehicle?.id,
        vehiclePlate: vehicle?.plate,
        requestType: reqType,
        subject: reqSubject.trim(),
        message: reqMessage.trim(),
        urgency: reqUrgency,
        locationText: reqLocation.trim() || undefined,
        status: 'open',
      });
      setReqSubject('');
      setReqMessage('');
      setReqLocation('');
      setSubmittedNotice('Pedido registado com sucesso e encaminhado à equipa SAF Rent a Car.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAuthorizedDriverPdf = async (s: DriverSettlement) => {
    if (!activeDriver) return;
    setPortalSecurityError(null);
    try {
      const token = await getIdToken();
      if (token) {
        const resp = await fetch('/api/tvde/driver-statement/authorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            targetDriverId: s.driverId,
            targetDriverEmail: activeDriver.email || '',
            resourceType: 'pdf',
            resourceId: s.id,
          }),
        });
        if (resp.status === 403) {
          const data = (await resp.json().catch(() => ({}))) as { error?: string };
          setPortalSecurityError(
            data.error || 'Acesso negado (403): apenas pode consultar os seus próprios extratos e anexos.'
          );
          return;
        }
      }
      exportDriverStatementPDF(
        `extrato_${activeDriver.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${s.periodStart}`,
        {
          companyName: activeCompany.companyName || 'SAF Rent a Car',
          companyTradeName: activeCompany.tradeName || 'SAF RENT A CAR',
          companyTaxId: activeCompany.taxId || '',
          companyAddress: activeCompany.address || '',
          currency,
          formatMoney: (v: number) => formatCurrency(v, currency),
          driver: {
            code: activeDriver.clientCode,
            name: activeDriver.name,
            nif: activeDriver.nif,
            phone: activeDriver.phone,
            email: activeDriver.email,
            iban: activeDriver.iban,
            licenseNumber: activeDriver.licenseNumber,
            licenseExpiry: activeDriver.licenseExpiry,
            uberCode: activeDriver.tvdeProfile?.uberCode,
            boltCode: activeDriver.tvdeProfile?.boltCode,
            uberEatsCode: activeDriver.tvdeProfile?.uberEatsCode,
            commissionPct: activeDriver.tvdeProfile?.commissionPct ?? s.commissionPct ?? 100,
            companyPct: activeDriver.tvdeProfile?.companyPct ?? s.companyPct ?? 0,
            weeklyRent: activeDriver.tvdeProfile?.weeklyRent ?? s.weeklyRent ?? 0,
            accumulatedBalance: driverData.netBalance,
          },
          periodLabel: `${s.periodStart} a ${s.periodEnd}`,
          vehiclesHistory: driverData.assignment
            ? [
                {
                  plate: driverData.assignment.vehiclePlate || s.vehiclePlate || '—',
                  startDateTime: driverData.assignment.startDateTime,
                  endDateTime: driverData.assignment.endDateTime || 'Ativo',
                  kmInfo: driverData.assignment.startKm ? `${driverData.assignment.startKm} km` : '—',
                  status: driverData.assignment.endDateTime ? 'Concluído' : 'Ativo',
                },
              ]
            : [],
          settlements: [
            {
              settlementNumber: s.settlementNumber,
              period: `${s.periodStart} a ${s.periodEnd}`,
              vehiclePlate: s.vehiclePlate || '—',
              uberGross: s.uberGross || 0,
              boltGross: s.boltGross || 0,
              uberEatsGross: s.uberEatsGross || 0,
              tips: s.tips || 0,
              incentives: s.incentives || 0,
              platformFeesTotal: s.platformFeesTotal || 0,
              platformCommissionAlreadyDeducted: s.platformCommissionAlreadyDeducted,
              totalGross: s.totalGross || 0,
              driverShare: s.driverShare || 0,
              companyShare: s.companyShare || 0,
              weeklyRent: s.weeklyRent || 0,
              fuelPrioCost: s.fuelPrioCost || 0,
              fuelGalpCost: s.fuelGalpCost || 0,
              electricChargingCost: s.electricChargingCost || 0,
              fuelCost: s.fuelCost || 0,
              viaVerdeCost: s.viaVerdeCost || 0,
              tollsCost: s.tollsCost || 0,
              advances: s.advances || 0,
              approvedFinesCost: s.approvedFinesCost || 0,
              otherAdjustments: s.otherAdjustments || 0,
              adjustmentsNote: s.adjustmentsNote,
              discounts: s.discounts || 0,
              previousBalance: s.previousBalance || 0,
              paymentsMade: s.paymentsMade || 0,
              netSettlement: s.netSettlement || 0,
              newBalance: s.newBalance || 0,
              status: s.status,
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
              unattributedItems: s.unattributedItems?.map((u) => ({
                date: u.date,
                platform: u.platform,
                description: u.description,
                amount: u.amount,
                reason: u.reason,
              })),
            },
          ],
        }
      );
    } catch (err) {
      setPortalSecurityError(err instanceof Error ? err.message : 'Erro ao validar acesso ao extrato.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Portal do Cliente e Motorista TVDE
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Área privada com isolamento rigoroso por titular autorizado — consulta de contratos, faturas, cauções, extratos semanais e pedidos de assistência/avaria.
          </p>
        </div>

        {(isLockedClient || isLockedDriver) && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
            <Lock className="h-3.5 w-3.5" />
            Acesso Privado Restrito aos Seus Registos
          </span>
        )}
      </div>

      {/* Admin Preview / Inbox Switcher */}
      {!isLockedClient && !isLockedDriver && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                setAdminView('client');
                setReqType('roadside_assistance');
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                effectiveMode === 'client'
                  ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
              }`}
            >
              Área do Cliente (Pré-visualização)
            </button>
            <button
              onClick={() => {
                setAdminView('driver');
                setReqType('breakdown_report');
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                effectiveMode === 'driver'
                  ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
              }`}
            >
              Área do Motorista TVDE (Pré-visualização)
            </button>
            <button
              onClick={() => setAdminView('inbox')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                effectiveMode === 'inbox'
                  ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'border border-zinc-200 text-zinc-600 dark:border-zinc-700 dark:text-zinc-300'
              }`}
            >
              Pedidos & Assistências Recebidos ({portalRequests.filter((r) => r.status !== 'closed').length})
            </button>
          </div>

          {effectiveMode === 'client' && (
            <select
              value={activeClient?.id || ''}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  Cliente: {c.name} ({c.email || c.nif || 'S/ Email'})
                </option>
              ))}
            </select>
          )}
          {effectiveMode === 'driver' && (
            <select
              value={activeDriver?.id || ''}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
            >
              {(driverList.length > 0 ? driverList : clients).map((d) => (
                <option key={d.id} value={d.id}>
                  Motorista: {d.name} ({d.email || d.phone || 'S/ Email'})
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* ==================== CLIENT PORTAL VIEW ==================== */}
      {effectiveMode === 'client' && (
        <div className="space-y-6">
          {!activeClient ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70">
              Nenhuma ficha de cliente associada ao e-mail <strong>{userProfile?.email || user?.email}</strong>. Contacte a administração SAF Rent a Car para vincular a sua conta.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Contratos & Reservas</span>
                    <FileText className="h-4 w-4 text-[#C6A15B]" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold">{clientData.contracts.length}</div>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Faturas Emitidas</span>
                    <Receipt className="h-4 w-4 text-blue-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold">{clientData.invoices.length}</div>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Cauções Registadas</span>
                    <Shield className="h-4 w-4 text-emerald-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold">
                    {formatCurrency(
                      clientData.deposits.reduce((a, d) => a + (Number(d.amount) || 0), 0),
                      currency
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Vistorias & Documentos</span>
                    <ClipboardCheck className="h-4 w-4 text-[#C6A15B]" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold">
                    {clientData.inspections.length} / {clientData.documents.length}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Contracts & Invoices */}
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <h3 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Reservas, Contratos & Faturas ({activeClient.name})
                  </h3>
                  <div className="space-y-2 text-xs">
                    {clientData.contracts.length === 0 ? (
                      <p className="text-zinc-500">Sem contratos registados para este cliente.</p>
                    ) : (
                      clientData.contracts.map((c) => (
                        <div key={c.id} className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
                          <div>
                            <div className="font-mono font-semibold text-[#C6A15B]">{c.contractNumber}</div>
                            <div>{c.vehiclePlate} · {c.startDate} → {c.endDate}</div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono font-semibold">{formatCurrency(c.totalValue, currency)}</div>
                            <span className="text-[11px] uppercase text-zinc-500">{c.status}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {clientData.invoices.length > 0 && (
                    <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <h4 className="mb-2 text-xs font-semibold uppercase text-zinc-500">Faturas & Pagamentos</h4>
                      <div className="space-y-1.5 text-xs">
                        {clientData.invoices.map((inv) => (
                          <div key={inv.id} className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-950">
                            <span>
                              <strong className="font-mono">{inv.documentNumber}</strong> ({inv.issueDate})
                            </span>
                            <span className="font-mono font-semibold">{formatCurrency(inv.totalGross, currency)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {clientData.deposits.length > 0 && (
                    <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <h4 className="mb-2 text-xs font-semibold uppercase text-zinc-500">Cauções & Devoluções</h4>
                      <div className="space-y-1.5 text-xs">
                        {clientData.deposits.map((d) => (
                          <div key={d.id} className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-950">
                            <span>{d.depositNumber} · Prev. devolução: {d.expectedRefundDate || '—'}</span>
                            <span className="font-mono font-semibold">{formatCurrency(d.amount, currency)} ({d.status})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Assistance & Communication Form */}
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="mb-3 flex items-center gap-2">
                    <LifeBuoy className="h-4 w-4 text-[#C6A15B]" />
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Pedido de Assistência ou Comunicação Direta
                    </h3>
                  </div>
                  <form onSubmit={handleSubmitRequest} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-500">Tipo de Pedido</label>
                        <select
                          value={reqType}
                          onChange={(e) => setReqType(e.target.value as PortalRequestType)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          <option value="roadside_assistance">Pedido de Assistência na Estrada</option>
                          <option value="booking_extension">Prolongamento de Aluguer</option>
                          <option value="document_request">Pedido de Documento / Fatura</option>
                          <option value="general_message">Comunicação Geral</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-500">Urgência</label>
                        <select
                          value={reqUrgency}
                          onChange={(e) => setReqUrgency(e.target.value as PortalRequest['urgency'])}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          <option value="normal">Normal</option>
                          <option value="high">Alta</option>
                          <option value="emergency">Emergência / Imobilização</option>
                        </select>
                      </div>
                    </div>
                    <input
                      required
                      value={reqSubject}
                      onChange={(e) => setReqSubject(e.target.value)}
                      placeholder="Assunto do pedido..."
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <input
                      value={reqLocation}
                      onChange={(e) => setReqLocation(e.target.value)}
                      placeholder="Localização atual (opcional, recomendado para assistência)"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <textarea
                      required
                      rows={3}
                      value={reqMessage}
                      onChange={(e) => setReqMessage(e.target.value)}
                      placeholder="Descreva o pedido ou situação..."
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    {submittedNotice && (
                      <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                        {submittedNotice}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b59049]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {submitting ? 'A enviar...' : 'Enviar Pedido à Equipa SAF'}
                    </button>
                  </form>

                  {clientData.requests.length > 0 && (
                    <div className="mt-4 space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <h4 className="text-xs font-semibold uppercase text-zinc-500">Histórico de Comunicações</h4>
                      {clientData.requests.map((r) => (
                        <div key={r.id} className="rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800">
                          <div className="flex justify-between font-medium">
                            <span>{r.subject}</span>
                            <span className="uppercase text-zinc-500">{r.status}</span>
                          </div>
                          <p className="mt-1 text-zinc-500">{r.message}</p>
                          {r.adminReply && (
                            <div className="mt-2 rounded bg-emerald-50 p-2 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                              <strong>Resposta SAF ({r.repliedBy}):</strong> {r.adminReply}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== DRIVER TVDE PORTAL VIEW ==================== */}
      {effectiveMode === 'driver' && (
        <div className="space-y-6">
          {!activeDriver ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70">
              Nenhuma ficha de motorista TVDE associada ao e-mail <strong>{userProfile?.email || user?.email}</strong>.
            </div>
          ) : (
            <>
              {/* Driver App Navigation Switcher: Livrete Digital (Controlo de Horas) vs Extratos & Avarias */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white p-1.5 dark:border-zinc-800 dark:bg-zinc-900/70">
                <button
                  type="button"
                  onClick={() => setDriverPortalTab('livrete')}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                    driverPortalTab === 'livrete'
                      ? 'bg-[#0A0A0B] text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                      : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Clock className="h-4 w-4" />
                  Controlo de Horas (Livrete TVDE)
                </button>
                <button
                  type="button"
                  onClick={() => setDriverPortalTab('overview')}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                    driverPortalTab === 'overview'
                      ? 'bg-[#0A0A0B] text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                      : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Wallet className="h-4 w-4" />
                  Extratos, Viatura &amp; Avarias
                </button>
              </div>

              {driverPortalTab === 'livrete' && (
                <DriverTimeClockApp
                  driver={activeDriver}
                  assignedVehicle={driverData.vehicle}
                  availableVehicles={vehicles}
                />
              )}

              {driverPortalTab === 'overview' && (
                <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Viatura Atribuída</span>
                    <Car className="h-4 w-4 text-[#C6A15B]" />
                  </div>
                  <div className="mt-2 font-mono text-lg font-semibold">
                    {driverData.vehicle ? `${driverData.vehicle.plate}` : 'Sem atribuição'}
                  </div>
                  <div className="text-xs text-zinc-500">
                    {driverData.vehicle ? `${driverData.vehicle.brand} ${driverData.vehicle.model}` : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Receitas Plataformas</span>
                    <UserCheck className="h-4 w-4 text-emerald-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold">
                    {formatCurrency(
                      driverData.earnings.reduce((a, e) => a + (Number(e.netAmount) || 0), 0),
                      currency
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Saldo Acertos Semanais</span>
                    <Wallet className="h-4 w-4 text-[#C6A15B]" />
                  </div>
                  <div
                    className={`mt-2 font-mono text-2xl font-semibold ${
                      driverData.netBalance >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {formatCurrency(driverData.netBalance, currency)}
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>Checklists / Documentos</span>
                    <ClipboardCheck className="h-4 w-4 text-blue-500" />
                  </div>
                  <div className="mt-2 font-mono text-2xl font-semibold">
                    {driverData.inspections.length} / {driverData.documents.length}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Weekly Statements & Expenses */}
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <h3 className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Extratos Semanais TVDE ({activeDriver.name})
                  </h3>
                  {portalSecurityError && (
                    <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                      {portalSecurityError}
                    </div>
                  )}
                  <div className="space-y-2 text-xs">
                    {driverData.settlements.length === 0 ? (
                      <p className="text-zinc-500">Ainda não existem extratos semanais fechados para este motorista.</p>
                    ) : (
                      driverData.settlements.map((s) => (
                        <div key={s.id} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                          <div className="flex items-center justify-between">
                            <div>
                              <div className="font-mono font-semibold text-[#C6A15B]">
                                {s.periodStart} → {s.periodEnd}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                Receitas: {formatCurrency(s.netPlatformRevenue ?? s.totalGross ?? 0, currency)} · Aluguer:{' '}
                                {formatCurrency(s.weeklyRent ?? 0, currency)} · PRIO/Elétrico:{' '}
                                {formatCurrency(
                                  (s.fuelPrioCost ?? s.fuelCost ?? 0) + (s.electricChargingCost ?? 0),
                                  currency
                                )}{' '}
                                · Via Verde: {formatCurrency(s.viaVerdeCost ?? s.tollsCost ?? 0, currency)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-sm font-bold text-emerald-600">
                                {formatCurrency(s.netSettlement ?? 0, currency)}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAuthorizedDriverPdf(s)}
                                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#C6A15B] hover:underline cursor-pointer"
                              >
                                <Download className="h-3 w-3" /> Extrato PDF
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {(driverData.isolatedMovements?.length || 0) > 0 && (
                    <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                      <h4 className="mb-2 text-xs font-semibold uppercase text-zinc-500">
                        Os Seus Movimentos &amp; Comprovativos Autorizados ({driverData.isolatedMovements?.length || 0})
                      </h4>
                      <div className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
                        {(driverData.isolatedMovements || []).slice(0, 25).map((mv) => (
                          <div
                            key={mv.id}
                            className="flex items-center justify-between rounded-lg bg-zinc-50 px-3 py-2 dark:bg-zinc-950"
                          >
                            <div>
                              <span className="font-mono text-[11px] text-zinc-500">
                                {(mv.occurredAt || mv.recordDate).replace('T', ' ').slice(0, 16)}
                              </span>{' '}
                              <strong className="uppercase">{mv.platform}</strong>{' '}
                              <span className="text-zinc-500">{mv.stationOrLocation || mv.vehiclePlate || ''}</span>
                            </div>
                            <span className="font-mono font-semibold">
                              {formatCurrency(mv.netAmount || mv.grossAmount, currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Breakdown / Occurrence Report Form */}
                <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                  <div className="mb-3 flex items-center gap-2">
                    <Wrench className="h-4 w-4 text-amber-500" />
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Comunicação de Avaria, Sinistro ou Pedido à Frota
                    </h3>
                  </div>
                  <form onSubmit={handleSubmitRequest} className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-500">Motivo</label>
                        <select
                          value={reqType}
                          onChange={(e) => setReqType(e.target.value as PortalRequestType)}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          <option value="breakdown_report">Comunicação de Avaria</option>
                          <option value="roadside_assistance">Assistência na Estrada / Reboque</option>
                          <option value="document_request">Pedido de Documentos / DUA / Seguro</option>
                          <option value="general_message">Mensagem à Gestão de Frota</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-500">Prioridade</label>
                        <select
                          value={reqUrgency}
                          onChange={(e) => setReqUrgency(e.target.value as PortalRequest['urgency'])}
                          className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          <option value="normal">Normal</option>
                          <option value="high">Alta (Revisão Urgente)</option>
                          <option value="emergency">Emergência / Viatura Imobilizada</option>
                        </select>
                      </div>
                    </div>
                    <input
                      required
                      value={reqSubject}
                      onChange={(e) => setReqSubject(e.target.value)}
                      placeholder="Ex.: Luz de aviso no painel / Barulho nos travões..."
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <input
                      value={reqLocation}
                      onChange={(e) => setReqLocation(e.target.value)}
                      placeholder="Localização / Km atuais da viatura"
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <textarea
                      required
                      rows={3}
                      value={reqMessage}
                      onChange={(e) => setReqMessage(e.target.value)}
                      placeholder="Descreva os sintomas ou necessidade..."
                      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    {submittedNotice && (
                      <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                        {submittedNotice}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#C6A15B] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b59049]"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {submitting ? 'A registar...' : 'Submeter Comunicação de Avaria'}
                    </button>
                  </form>
                </div>
              </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== ADMIN INBOX FOR PORTAL REQUESTS ==================== */}
      {effectiveMode === 'inbox' && isAdmin && (
        <div className="space-y-3">
          {escalateBanner && (
            <div
              className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
                escalateBanner.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
              }`}
            >
              {escalateBanner.msg}
            </div>
          )}
          {portalRequests.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70">
              Sem pedidos ou comunicações de clientes/motoristas pendentes.
            </div>
          ) : (
            portalRequests.map((r) => (
              <div key={r.id} className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-[#C6A15B]" />
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{r.subject}</span>
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] uppercase dark:bg-zinc-800">
                      {r.requesterRole === 'driver' ? 'Motorista' : 'Cliente'} · {r.requesterName}
                    </span>
                    {r.vehiclePlate && (
                      <span className="font-mono text-xs text-[#C6A15B]">{r.vehiclePlate}</span>
                    )}
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-medium ${
                      r.urgency === 'emergency'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
                <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{r.message}</p>
                {r.locationText && <p className="mt-1 text-[11px] text-zinc-500">Localização: {r.locationText}</p>}
                {r.adminReply && (
                  <div className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                    <strong>{r.repliedBy}:</strong> {r.adminReply}
                  </div>
                )}
                {r.status !== 'closed' && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={escalatingId === r.id}
                        onClick={async () => {
                          setEscalatingId(r.id);
                          setEscalateBanner(null);
                          try {
                            const res = await escalatePortalRequestToErp(r.id, 'maintenance');
                            setEscalateBanner({ ok: res.ok, msg: res.message });
                          } finally {
                            setEscalatingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                      >
                        <Wrench className="h-3.5 w-3.5" /> Abrir Ordem de Serviço
                      </button>
                      <button
                        type="button"
                        disabled={escalatingId === r.id}
                        onClick={async () => {
                          setEscalatingId(r.id);
                          setEscalateBanner(null);
                          try {
                            const res = await escalatePortalRequestToErp(r.id, 'insurance_claim');
                            setEscalateBanner({ ok: res.ok, msg: res.message });
                          } finally {
                            setEscalatingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        <Shield className="h-3.5 w-3.5" /> Abrir Participação de Sinistro
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={replyTextById[r.id] || ''}
                        onChange={(e) => setReplyTextById((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="Escreva a resposta ao cliente/motorista..."
                        className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const txt = replyTextById[r.id]?.trim();
                          if (!txt) return;
                          await replyPortalRequest(r.id, txt, 'resolved');
                          setReplyTextById((prev) => ({ ...prev, [r.id]: '' }));
                        }}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        Responder & Resolver
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
