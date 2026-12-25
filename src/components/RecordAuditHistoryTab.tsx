import React, { useMemo, useState } from 'react';
import {
  Bot,
  Clock,
  Cpu,
  History,
  Lock,
  ShieldAlert,
  User,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ORIGIN_LABELS,
  computeAuditFieldDiffs,
  formatAuditDateTime,
  getLegacyAuditSummary,
  resolveCompanyTimezone,
} from '../lib/auditEngine';
import { AuditLog } from '../types/erp';

interface RecordAuditHistoryTabProps {
  /** Primary module or list of related modules (e.g. ['parties', 'clients']) */
  module: AuditLog['module'] | AuditLog['module'][];
  recordId: string;
  recordLabel?: string;
  vehiclePlate?: string;
  contractNumber?: string;
  legacyMeta?: {
    updatedByName?: string;
    updatedBy?: string;
    updatedAt?: unknown;
    createdAt?: unknown;
  };
}

function formatDiffValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Sim' : 'Não';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

export const RecordAuditHistoryTab: React.FC<RecordAuditHistoryTabProps> = ({
  module,
  recordId,
  recordLabel,
  vehiclePlate,
  contractNumber,
  legacyMeta,
}) => {
  const { auditLogs, activeCompany, users } = useErp();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const timezone = useMemo(() => resolveCompanyTimezone(activeCompany), [activeCompany]);
  const moduleList = useMemo(
    () => (Array.isArray(module) ? module : [module]),
    [module]
  );

  const userStatusByUid = useMemo(() => {
    const map = new Map<string, { active: boolean; displayName: string }>();
    for (const u of users) {
      map.set(u.uid || u.id, { active: u.active, displayName: u.displayName });
    }
    return map;
  }, [users]);

  const matchingLogs = useMemo(() => {
    const normPlate = vehiclePlate?.replace(/[\s-]/g, '').toUpperCase() || '';
    const normContract = contractNumber?.trim().toUpperCase() || '';

    return auditLogs
      .filter((log) => {
        if (log.recordId === recordId && moduleList.includes(log.module)) return true;
        if (log.recordId === recordId) return true;
        if (
          normPlate &&
          moduleList.includes('vehicles') &&
          log.vehiclePlate &&
          log.vehiclePlate.replace(/[\s-]/g, '').toUpperCase() === normPlate &&
          (log.module === 'vehicles' || log.origin === 'integration')
        ) {
          return true;
        }
        if (
          normContract &&
          moduleList.includes('contracts') &&
          log.contractNumber &&
          log.contractNumber.trim().toUpperCase() === normContract
        ) {
          return true;
        }
        return false;
      })
      .sort((a, b) => {
        const ta = a.utcTimestamp || '';
        const tb = b.utcTimestamp || '';
        return tb.localeCompare(ta);
      });
  }, [auditLogs, moduleList, recordId, vehiclePlate, contractNumber]);

  const legacySummary = useMemo(() => getLegacyAuditSummary(legacyMeta), [legacyMeta]);

  const renderOriginBadge = (log: AuditLog) => {
    const origin = log.origin || 'user';
    if (origin === 'integration') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-[11px] font-medium text-sky-700 dark:text-sky-300">
          <Cpu className="w-3 h-3" />
          Integração{log.integrationName ? `: ${log.integrationName}` : ''}
        </span>
      );
    }
    if (origin === 'automation') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-500/10 border border-purple-500/30 text-[11px] font-medium text-purple-700 dark:text-purple-300">
          <Bot className="w-3 h-3" />
          {AUDIT_ORIGIN_LABELS.automation}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-[11px] text-neutral-600 dark:text-neutral-300">
        <User className="w-3 h-3" />
        Utilizador
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-md bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 text-xs">
        <div className="flex items-center gap-2 text-neutral-700 dark:text-neutral-300">
          <History className="w-4 h-4 text-[#C5A059] shrink-0" />
          <span>
            <strong>Histórico de alterações</strong>
            {recordLabel ? ` — ${recordLabel}` : ''} · Fuso horário da empresa:{' '}
            <span className="font-mono text-[#C5A059]">{timezone}</span>
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500 shrink-0">
          <Lock className="w-3 h-3 text-[#C5A059]" />
          Registo protegido e imutável
        </span>
      </div>

      {matchingLogs.length === 0 ? (
        <div className="p-6 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-800 text-center space-y-2">
          {!legacySummary.available ? (
            <>
              <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                Histórico indisponível
              </p>
              <p className="text-xs text-neutral-500 max-w-md mx-auto">
                Este registo antigo não possui autor ou data de alteração registados no histórico de auditoria. Todas as novas alterações serão registadas automaticamente com autor, data/hora e comparação Antes/Depois.
              </p>
            </>
          ) : (
            <>
              <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                Sem eventos detalhados adicionais na auditoria.
              </p>
              <p className="text-xs text-neutral-500">
                Último registo legado: <strong>{legacyMeta?.updatedByName || legacyMeta?.updatedBy}</strong> ·{' '}
                <span className="tabular-nums">
                  {formatAuditDateTime(legacyMeta?.updatedAt || legacyMeta?.createdAt, timezone)}
                </span>
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {matchingLogs.map((log) => {
            const { diffs } = computeAuditFieldDiffs(
              log.beforeData,
              log.afterData
            );
            const isExpanded = expandedId === log.id || matchingLogs.length <= 3;
            const actorStatus = userStatusByUid.get(log.actorUid);
            const isDeactivatedActor = actorStatus && !actorStatus.active;
            const displayTime = formatAuditDateTime(
              log.utcTimestamp || log.createdAt,
              timezone
            );

            return (
              <div
                key={log.id}
                className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-hidden"
              >
                <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-neutral-50/70 dark:bg-neutral-900/40">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#C5A059]">
                        {AUDIT_ACTION_LABELS[log.action] || log.action}
                      </span>
                      {renderOriginBadge(log)}
                      {log.outcome === 'denied' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/10 border border-red-500/30 text-[11px] font-medium text-red-600 dark:text-red-400">
                          <ShieldAlert className="w-3 h-3" />
                          Bloqueado
                        </span>
                      )}
                      {log.branchName && (
                        <span className="text-[11px] text-neutral-500">
                          Filial: {log.branchName}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                      <span>
                        Autor:{' '}
                        <strong className="text-neutral-900 dark:text-white">
                          {log.actorName || 'Sistema'}
                        </strong>
                        {log.actorEmail ? ` (${log.actorEmail})` : ''}
                        {isDeactivatedActor && (
                          <span className="ml-1 text-[10px] text-red-500 font-medium">
                            [Conta desativada]
                          </span>
                        )}
                      </span>
                      {log.origin === 'integration' && log.triggeredByName && (
                        <span>
                          Iniciado por:{' '}
                          <strong className="text-neutral-900 dark:text-white">
                            {log.triggeredByName}
                          </strong>
                        </span>
                      )}
                    </div>
                    {log.reason && (
                      <p className="text-xs text-neutral-500">Motivo: {log.reason}</p>
                    )}
                    {log.details && !log.reason && (
                      <p className="text-xs text-neutral-500">{log.details}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="inline-flex items-center gap-1 text-xs tabular-nums text-neutral-500">
                      <Clock className="w-3.5 h-3.5" />
                      {displayTime}
                    </span>
                    {diffs.length > 0 && matchingLogs.length > 3 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedId(expandedId === log.id ? null : log.id)
                        }
                        className="px-2 py-1 text-[11px] rounded border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                      >
                        {expandedId === log.id ? 'Ocultar' : `Campos (${diffs.length})`}
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && diffs.length > 0 && (
                  <div className="overflow-x-auto border-t border-neutral-200 dark:border-neutral-800">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-neutral-50 dark:bg-[#0D0D0F] border-b border-neutral-200 dark:border-neutral-800 text-left text-neutral-500">
                          <th className="py-1.5 px-3 font-medium w-1/4">Campo</th>
                          <th className="py-1.5 px-3 font-medium w-[37.5%]">Antes (Mascarado)</th>
                          <th className="py-1.5 px-3 font-medium w-[37.5%]">Depois (Mascarado)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {diffs.map((d) => (
                          <tr key={d.field}>
                            <td className="py-1.5 px-3 font-mono text-neutral-700 dark:text-neutral-300">
                              {d.field}
                            </td>
                            <td className="py-1.5 px-3 text-neutral-500 break-all">
                              {formatDiffValue(d.before)}
                            </td>
                            <td className="py-1.5 px-3 text-neutral-900 dark:text-white font-medium break-all">
                              {formatDiffValue(d.after)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
