import React, { useMemo, useState } from 'react';
import {
  Bot,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Filter,
  History,
  Lock,
  Plug,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import { useErp } from '../context/ErpContext';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ORIGIN_LABELS,
  computeAuditFieldDiffs,
  extractUtcIsoString,
  filterAuditLogs,
  formatAuditDateTime,
  resolveCompanyTimezone,
} from '../lib/auditEngine';
import { ALL_MODULES } from '../lib/rbac';
import type { AuditLog, ModuleId } from '../types/erp';

interface SystemAuditModuleProps {
  onNavigateModule?: (moduleId: ModuleId, filterPreset?: Record<string, string>, highlightId?: string) => void;
}

const VALID_NAV_MODULES = new Set<string>(ALL_MODULES.map((m) => m.id));

export const SystemAuditModule: React.FC<SystemAuditModuleProps> = ({ onNavigateModule }) => {
  const {
    auditLogs,
    users,
    companies,
    activeCompany,
    deletedRecords,
    restoreRecord,
    permanentDeleteRecord,
    hasPermission,
    isAdmin,
    logAuditExport,
  } = useErp();

  const canViewAudit = isAdmin || hasPermission('audit', 'view') || hasPermission('audit', 'view_audit');
  const canExportAudit = isAdmin || hasPermission('audit', 'export_audit') || hasPermission('audit', 'export');
  const canRestore = isAdmin || hasPermission('audit', 'restore');
  const tz = resolveCompanyTimezone(activeCompany);

  const [subTab, setSubTab] = useState<'events' | 'recycle'>('events');
  const [search, setSearch] = useState('');
  const [actorUid, setActorUid] = useState('all');
  const [companyId, setCompanyId] = useState('all');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [originFilter, setOriginFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [contractNumber, setContractNumber] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<AuditLog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const actorOptions = useMemo(() => {
    const map = new Map<string, { uid: string; label: string; active?: boolean }>();
    for (const u of users) {
      map.set(u.uid || u.id, {
        uid: u.uid || u.id,
        label: `${u.displayName}${u.active ? '' : ' (Desativado)'}`,
        active: u.active,
      });
    }
    for (const log of auditLogs) {
      if (log.actorUid && !map.has(log.actorUid)) {
        map.set(log.actorUid, { uid: log.actorUid, label: log.actorName || log.actorEmail });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [users, auditLogs]);

  const filteredLogs = useMemo(
    () =>
      filterAuditLogs(auditLogs, {
        search,
        actorUid,
        companyId,
        module: moduleFilter,
        action: actionFilter,
        origin: originFilter,
        dateFrom,
        dateTo,
        vehiclePlate,
        contractNumber,
      }),
    [auditLogs, search, actorUid, companyId, moduleFilter, actionFilter, originFilter, dateFrom, dateTo, vehiclePlate, contractNumber]
  );

  const stats = useMemo(() => {
    const denied = filteredLogs.filter((l) => l.outcome === 'denied' || l.action === 'access_denied').length;
    const integrations = filteredLogs.filter((l) => l.origin === 'integration').length;
    const permChanges = filteredLogs.filter((l) => l.action === 'permission_change' || l.action === 'user_deactivated').length;
    return { total: filteredLogs.length, denied, integrations, permChanges };
  }, [filteredLogs]);

  const handleExport = async (format: 'csv' | 'json') => {
    if (!canExportAudit) return;
    const filterParts = [
      actorUid !== 'all' ? `user=${actorUid}` : '',
      moduleFilter !== 'all' ? `mod=${moduleFilter}` : '',
      actionFilter !== 'all' ? `act=${actionFilter}` : '',
      dateFrom ? `from=${dateFrom}` : '',
      dateTo ? `to=${dateTo}` : '',
      vehiclePlate ? `plate=${vehiclePlate}` : '',
      contractNumber ? `contract=${contractNumber}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    const timestampTag = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    let blob: Blob;
    let filename: string;

    if (format === 'json') {
      const safeRows = filteredLogs.map((l) => ({
        id: l.id,
        utcTimestamp: extractUtcIsoString(l.utcTimestamp || l.createdAt),
        localTime: formatAuditDateTime(l.utcTimestamp || l.createdAt, tz),
        timezone: tz,
        actorUid: l.actorUid,
        actorName: l.actorName,
        origin: l.origin || 'user',
        integrationName: l.integrationName || null,
        triggeredByName: l.triggeredByName || null,
        companyName: l.companyName || l.companyId || null,
        branchName: l.branchName || l.branchId || null,
        module: l.module,
        action: l.action,
        outcome: l.outcome || 'success',
        recordId: l.recordId,
        recordLabel: l.recordLabel,
        vehiclePlate: l.vehiclePlate || null,
        contractNumber: l.contractNumber || null,
        changedFields: l.changedFields || [],
        beforeData: l.beforeData || null,
        afterData: l.afterData || null,
        addedPermissions: l.addedPermissions || [],
        removedPermissions: l.removedPermissions || [],
        reason: l.reason || null,
        details: l.details || null,
      }));
      blob = new Blob([JSON.stringify(safeRows, null, 2)], { type: 'application/json;charset=utf-8' });
      filename = `saf-auditoria-${timestampTag}.json`;
    } else {
      const headers = [
        'Data/Hora Local',
        'UTC',
        'Responsavel',
        'Origem',
        'Integracao',
        'Iniciado Por',
        'Empresa',
        'Filial',
        'Modulo',
        'Acao',
        'Resultado',
        'Registo',
        'Matricula',
        'Contrato',
        'Campos Alterados',
        'Motivo/Detalhes',
      ];
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        headers.map(esc).join(';'),
        ...filteredLogs.map((l) =>
          [
            formatAuditDateTime(l.utcTimestamp || l.createdAt, tz),
            extractUtcIsoString(l.utcTimestamp || l.createdAt) || '',
            l.actorName,
            AUDIT_ORIGIN_LABELS[l.origin || 'user'],
            l.integrationName || '',
            l.triggeredByName || '',
            l.companyName || l.companyId || '',
            l.branchName || l.branchId || '',
            l.module,
            AUDIT_ACTION_LABELS[l.action] || l.action,
            l.outcome || 'success',
            l.recordLabel,
            l.vehiclePlate || '',
            l.contractNumber || '',
            (l.changedFields || []).join(', '),
            l.reason || l.details || '',
          ]
            .map(esc)
            .join(';')
        ),
      ];
      blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      filename = `saf-auditoria-${timestampTag}.csv`;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);

    // Record who exported the audit log and when!
    await logAuditExport({ format, recordCount: filteredLogs.length, filterSummary: filterParts });
    setNotice(`Auditoria exportada em ${format.toUpperCase()} (${filteredLogs.length} eventos) e registada no histórico.`);
    setTimeout(() => setNotice(null), 4000);
  };

  if (!canViewAudit) {
    return (
      <div className="bg-white dark:bg-[#111114] border border-red-500/30 rounded-xl p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-red-500 mx-auto" />
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">Acesso Restrito à Auditoria do Sistema</h2>
        <p className="text-xs text-neutral-500">
          O seu perfil não possui permissão específica "Consultar auditoria".
        </p>
      </div>
    );
  }

  const inputCls =
    'w-full px-3 py-1.5 text-xs bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 rounded-md focus:outline-none focus:border-[#C5A059]';

  const selectedDiffs = selectedEvent
    ? computeAuditFieldDiffs(selectedEvent.beforeData, selectedEvent.afterData).diffs
    : [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-md bg-neutral-900 dark:bg-neutral-800 border border-[#C5A059]/40 flex items-center justify-center shrink-0">
              <History className="w-5 h-5 text-[#C5A059]" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
                Auditoria do Sistema (Registo Imutável)
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Rasto completo de criações, alterações, aprovações, liquidações, permissões, acessos negados e integrações. Datas guardadas em UTC e apresentadas em <strong className="text-neutral-700 dark:text-neutral-300">{tz}</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <Lock className="w-3.5 h-3.5" />
              Imutável (Sem Edição/Exclusão)
            </span>
            {canExportAudit && (
              <>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-neutral-200 dark:border-neutral-800 text-xs font-medium hover:border-[#C5A059] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#C5A059]" />
                  Exportar CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('json')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C5A059] text-black text-xs font-semibold hover:bg-[#B48E46] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Exportar JSON
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
          <div className="p-3 rounded-md bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800">
            <p className="text-[11px] text-neutral-500">Eventos Filtrados</p>
            <p className="text-lg font-semibold font-mono text-neutral-900 dark:text-white mt-0.5">{stats.total}</p>
          </div>
          <div className="p-3 rounded-md bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800">
            <p className="text-[11px] text-neutral-500">Alterações de Permissões</p>
            <p className="text-lg font-semibold font-mono text-[#C5A059] mt-0.5">{stats.permChanges}</p>
          </div>
          <div className="p-3 rounded-md bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800">
            <p className="text-[11px] text-neutral-500">Eventos de Integrações</p>
            <p className="text-lg font-semibold font-mono text-sky-600 dark:text-sky-400 mt-0.5">{stats.integrations}</p>
          </div>
          <div className="p-3 rounded-md bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800">
            <p className="text-[11px] text-neutral-500">Tentativas Negadas</p>
            <p className="text-lg font-semibold font-mono text-red-600 dark:text-red-400 mt-0.5">{stats.denied}</p>
          </div>
        </div>

        {notice && (
          <div className="mt-3 px-3 py-2 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-neutral-200 dark:border-neutral-800 pb-1">
        <button
          type="button"
          onClick={() => setSubTab('events')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 cursor-pointer ${
            subTab === 'events'
              ? 'border-[#C5A059] text-[#C5A059]'
              : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          Eventos de Auditoria ({filteredLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('recycle')}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 cursor-pointer ${
            subTab === 'recycle'
              ? 'border-[#C5A059] text-[#C5A059]'
              : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Registos Arquivados / Reciclagem ({deletedRecords.length})
        </button>
      </div>

      {subTab === 'events' && (
        <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
          {/* Multi-criteria Filter Bar */}
          <div className="space-y-3 pb-3 border-b border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              <Filter className="w-3.5 h-3.5 text-[#C5A059]" />
              Filtros de Pesquisa
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Pesquisar utilizador, registo, motivo, integração..."
                  className={`${inputCls} pl-8`}
                />
              </div>
              <select value={actorUid} onChange={(e) => setActorUid(e.target.value)} className={inputCls}>
                <option value="all">Todos os Utilizadores</option>
                {actorOptions.map((a) => (
                  <option key={a.uid} value={a.uid}>
                    {a.label}
                  </option>
                ))}
              </select>
              <select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className={inputCls}>
                <option value="all">Todos os Módulos</option>
                {ALL_MODULES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
                <option value="companies">Empresas</option>
              </select>
              <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} className={inputCls}>
                <option value="all">Todas as Ações</option>
                {Object.entries(AUDIT_ACTION_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                title="Data inicial"
                className={inputCls}
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                title="Data final"
                className={inputCls}
              />
              <input
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
                placeholder="Matrícula (ex: AA-11-BB)"
                className={inputCls}
              />
              <input
                value={contractNumber}
                onChange={(e) => setContractNumber(e.target.value)}
                placeholder="N.º Contrato"
                className={inputCls}
              />
              <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className={inputCls}>
                <option value="all">Todas as Empresas</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.tradeName}
                  </option>
                ))}
              </select>
              <select value={originFilter} onChange={(e) => setOriginFilter(e.target.value)} className={inputCls}>
                <option value="all">Todas as Origens</option>
                <option value="user">Utilizador</option>
                <option value="integration">Integração (Cartrack/Uber/Via Verde)</option>
                <option value="automation">Rotina Automática</option>
              </select>
            </div>
          </div>

          {/* Events Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-neutral-500">
                  <th className="py-2 pr-3 font-medium">Data / Hora ({tz})</th>
                  <th className="py-2 pr-3 font-medium">Responsável & Origem</th>
                  <th className="py-2 pr-3 font-medium">Empresa / Módulo</th>
                  <th className="py-2 pr-3 font-medium">Ação & Resultado</th>
                  <th className="py-2 pr-3 font-medium">Registo / Ref.</th>
                  <th className="py-2 pr-3 font-medium">Campos Alterados</th>
                  <th className="py-2 text-right font-medium">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {filteredLogs.map((log) => {
                  const modLabel = ALL_MODULES.find((m) => m.id === log.module)?.label || log.module;
                  const canJump = Boolean(onNavigateModule && VALID_NAV_MODULES.has(log.module) && log.recordId);
                  const isDenied = log.outcome === 'denied' || log.action === 'access_denied';
                  const isIntegration = log.origin === 'integration';
                  const isAuto = log.origin === 'automation';
                  const formattedTime = formatAuditDateTime(log.utcTimestamp || log.createdAt, tz);
                  const authorMissing = !log.actorName && !log.integrationName;

                  return (
                    <tr key={log.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/30">
                      <td className="py-2.5 pr-3 whitespace-nowrap font-mono text-neutral-600 dark:text-neutral-400">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3 text-neutral-400 shrink-0" />
                          <span>{formattedTime}</span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {authorMissing ? (
                          <span className="text-neutral-400 italic">Histórico indisponível</span>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5">
                              {isIntegration ? (
                                <Plug className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                              ) : isAuto ? (
                                <Bot className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                              ) : (
                                <User className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                              )}
                              <span className="font-semibold text-neutral-900 dark:text-white">
                                {isIntegration ? `Integração ${log.integrationName || 'Externa'}` : log.actorName}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-500">
                              {isIntegration && log.triggeredByName
                                ? `Iniciado por: ${log.triggeredByName}`
                                : AUDIT_ORIGIN_LABELS[log.origin || 'user']}
                            </p>
                          </>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-neutral-800 dark:text-neutral-200">{modLabel}</p>
                        <p className="text-[11px] text-neutral-500">
                          {log.companyName || activeCompany.tradeName}
                          {log.branchName ? ` · ${log.branchName}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`inline-block font-semibold ${
                            isDenied
                              ? 'text-red-600 dark:text-red-400'
                              : log.action === 'permission_change' || log.action === 'user_deactivated'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-[#C5A059]'
                          }`}
                        >
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </span>
                        <p className="text-[11px] text-neutral-500">
                          {isDenied ? 'Negado' : log.outcome === 'failed' ? 'Falhou' : 'Sucesso'}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 max-w-[210px]">
                        <p className="font-medium text-neutral-900 dark:text-white truncate">{log.recordLabel}</p>
                        <p className="text-[11px] text-neutral-500 truncate">
                          {log.vehiclePlate ? `Mat. ${log.vehiclePlate}` : ''}
                          {log.vehiclePlate && log.contractNumber ? ' · ' : ''}
                          {log.contractNumber ? `Ctr. ${log.contractNumber}` : ''}
                          {!log.vehiclePlate && !log.contractNumber ? `ID: ${log.recordId}` : ''}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 max-w-[180px] text-neutral-600 dark:text-neutral-400">
                        {log.addedPermissions?.length || log.removedPermissions?.length ? (
                          <span className="font-mono text-[11px]">
                            <span className="text-emerald-600 dark:text-emerald-400">+{log.addedPermissions?.length || 0}</span>
                            {' / '}
                            <span className="text-red-600 dark:text-red-400">-{log.removedPermissions?.length || 0}</span> perm.
                          </span>
                        ) : (
                          <span className="truncate block">
                            {log.changedFields && log.changedFields.length > 0
                              ? log.changedFields.slice(0, 4).join(', ')
                              : log.reason || log.details || '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedEvent(log)}
                            title="Ver Antes e Depois lado a lado"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Antes / Depois
                          </button>
                          {canJump && (
                            <button
                              type="button"
                              onClick={() => onNavigateModule?.(log.module as ModuleId, undefined, log.recordId)}
                              title="Abrir registo no módulo"
                              className="p-1.5 rounded border border-neutral-200 dark:border-neutral-800 text-[#C5A059] hover:border-[#C5A059] cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-neutral-500">
                      Nenhum evento de auditoria encontrado para os filtros aplicados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recycle Bin Tab */}
      {subTab === 'recycle' && (
        <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              Registos Arquivados (Restauro Auditado)
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Todas as operações de arquivo e restauro ficam permanentemente registadas na auditoria do sistema.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-neutral-500">
                  <th className="py-2 pr-3 font-medium">Módulo</th>
                  <th className="py-2 pr-3 font-medium">Registo</th>
                  <th className="py-2 pr-3 font-medium">Arquivado por</th>
                  <th className="py-2 pr-3 font-medium">Data ({tz})</th>
                  <th className="py-2 text-right font-medium">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {deletedRecords.map((item) => (
                  <tr key={`${item.collection}-${item.id}`}>
                    <td className="py-2.5 pr-3 font-medium">{item.module}</td>
                    <td className="py-2.5 pr-3 text-neutral-900 dark:text-white font-semibold">{item.label}</td>
                    <td className="py-2.5 pr-3 text-neutral-500">{item.deletedByName || 'Histórico indisponível'}</td>
                    <td className="py-2.5 pr-3 font-mono text-neutral-500">
                      {formatAuditDateTime(item.deletedAt, tz)}
                    </td>
                    <td className="py-2.5 text-right space-x-1.5">
                      {canRestore && (
                        <button
                          type="button"
                          onClick={() => restoreRecord(item.collection, item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restaurar
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => permanentDeleteRecord(item.collection, item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Eliminar Definitivamente
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {deletedRecords.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-neutral-500">
                      Não existem registos arquivados na reciclagem.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Side-by-Side Before / After Audit Detail Modal */}
      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title="Detalhe do Evento de Auditoria (Antes vs Depois)"
        size="lg"
      >
        {selectedEvent && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-md bg-neutral-900 text-neutral-200 border border-[#C5A059]/30 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#C5A059]" />
                <span>
                  Registo imutável <strong>{selectedEvent.id}</strong> — protegido contra edição e exclusão, inclusive para Administradores.
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#C5A059]">
                UTC: {extractUtcIsoString(selectedEvent.utcTimestamp || selectedEvent.createdAt) || '—'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-md bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800">
              <div>
                <p className="text-[11px] text-neutral-500">Responsável</p>
                <p className="font-semibold text-neutral-900 dark:text-white">
                  {selectedEvent.origin === 'integration'
                    ? `Integração ${selectedEvent.integrationName || 'Externa'}`
                    : selectedEvent.actorName || 'Histórico indisponível'}
                </p>
                {selectedEvent.triggeredByName && (
                  <p className="text-[11px] text-sky-600 dark:text-sky-400">
                    Iniciado por: {selectedEvent.triggeredByName}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[11px] text-neutral-500">Data / Hora Local ({tz})</p>
                <p className="font-mono font-semibold text-neutral-900 dark:text-white">
                  {formatAuditDateTime(selectedEvent.utcTimestamp || selectedEvent.createdAt, tz)}
                </p>
                <p className="text-[11px] text-neutral-500">
                  Origem: {AUDIT_ORIGIN_LABELS[selectedEvent.origin || 'user']}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-neutral-500">Módulo · Ação · Resultado</p>
                <p className="font-semibold text-[#C5A059]">
                  {ALL_MODULES.find((m) => m.id === selectedEvent.module)?.label || selectedEvent.module} ·{' '}
                  {AUDIT_ACTION_LABELS[selectedEvent.action] || selectedEvent.action}
                </p>
                <p className="text-[11px] text-neutral-500">
                  {selectedEvent.companyName || activeCompany.tradeName}
                  {selectedEvent.branchName ? ` · ${selectedEvent.branchName}` : ''}
                </p>
              </div>
            </div>

            {(selectedEvent.reason || selectedEvent.details) && (
              <div className="p-3 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114]">
                <p className="text-[11px] text-neutral-500 mb-1">Motivo / Descrição</p>
                <p className="text-neutral-800 dark:text-neutral-200">
                  {selectedEvent.reason || selectedEvent.details}
                </p>
              </div>
            )}

            {/* Added / Removed Permissions Diff */}
            {(selectedEvent.addedPermissions?.length || selectedEvent.removedPermissions?.length) ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-md border border-emerald-500/30 bg-emerald-500/5">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-300 mb-1.5">
                    Permissões Adicionadas ({selectedEvent.addedPermissions?.length || 0})
                  </p>
                  {selectedEvent.addedPermissions && selectedEvent.addedPermissions.length > 0 ? (
                    <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                      {selectedEvent.addedPermissions.map((p) => (
                        <span key={p} className="px-1.5 py-0.5 rounded bg-emerald-500/15 font-mono text-[10px]">
                          +{p}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-neutral-500">Nenhuma</p>
                  )}
                </div>
                <div className="p-3 rounded-md border border-red-500/30 bg-red-500/5">
                  <p className="font-semibold text-red-700 dark:text-red-300 mb-1.5">
                    Permissões Retiradas ({selectedEvent.removedPermissions?.length || 0})
                  </p>
                  {selectedEvent.removedPermissions && selectedEvent.removedPermissions.length > 0 ? (
                    <div className="flex flex-wrap gap-1 max-h-40 overflow-y-auto">
                      {selectedEvent.removedPermissions.map((p) => (
                        <span key={p} className="px-1.5 py-0.5 rounded bg-red-500/15 font-mono text-[10px]">
                          -{p}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-neutral-500">Nenhuma</p>
                  )}
                </div>
              </div>
            ) : null}

            {/* Side-by-side Before vs After Masked Values */}
            <div className="border border-neutral-200 dark:border-neutral-800 rounded-md overflow-hidden">
              <div className="px-3 py-2 bg-neutral-50 dark:bg-neutral-900/70 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                  Comparação Lado a Lado (Valores Mascarados)
                </span>
                <span className="text-[11px] text-neutral-500">
                  Palavras-passe, tokens e chaves API nunca são registados
                </span>
              </div>
              {selectedDiffs.length > 0 ? (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-neutral-500 bg-neutral-50/50 dark:bg-neutral-950">
                      <th className="py-2 px-3 font-medium w-1/4">Campo</th>
                      <th className="py-2 px-3 font-medium w-[37.5%] text-red-600 dark:text-red-400">Antes</th>
                      <th className="py-2 px-3 font-medium w-[37.5%] text-emerald-600 dark:text-emerald-400">Depois</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {selectedDiffs.map((d) => (
                      <tr key={d.field}>
                        <td className="py-2 px-3 font-mono font-medium text-neutral-700 dark:text-neutral-300">
                          {d.field}
                        </td>
                        <td className="py-2 px-3 bg-red-500/5 text-neutral-700 dark:text-neutral-300 break-words">
                          {d.before}
                        </td>
                        <td className="py-2 px-3 bg-emerald-500/5 text-neutral-900 dark:text-white font-medium break-words">
                          {d.after}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="p-4 text-center text-neutral-500">
                  Sem diferenças de campos registadas para este evento.
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
