import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Columns3,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  Table2,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { translations } from '../i18n/translations';
import { ExportColumn, exportToCSV, exportToExcel, exportToPDF } from '../lib/exportUtils';

export interface ColumnDef<T> {
  key: string;
  label: string;
  align?: 'left' | 'right';
  defaultVisible?: boolean;
  sortValue?: (row: T) => string | number;
  exportValue: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T extends { id: string }> {
  tableId: string;
  title: string;
  data: T[];
  columns: ColumnDef<T>[];
  searchKeys?: (row: T) => string;
  filterBar?: React.ReactNode;
  primaryAction?: React.ReactNode;
  rowActions?: (row: T) => React.ReactNode;
  highlightId?: string;
  emptyAction?: React.ReactNode;
}

export function DataTable<T extends { id: string }>({
  tableId,
  title,
  data,
  columns,
  searchKeys,
  filterBar,
  primaryAction,
  rowActions,
  highlightId,
  emptyAction,
}: DataTableProps<T>) {
  const { language, companySettings } = useErp();
  const t = translations[language];

  const storageKey = `saf_erp_cols_${tableId}`;
  const [visibleKeys, setVisibleKeys] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return columns.filter((c) => c.defaultVisible !== false).map((c) => c.key);
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [showColMenu, setShowColMenu] = useState(false);
  const colMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(visibleKeys));
  }, [storageKey, visibleKeys]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setShowColMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const visibleColumns = useMemo(
    () => columns.filter((c) => visibleKeys.includes(c.key)),
    [columns, visibleKeys]
  );

  const toggleColumn = (key: string) => {
    setVisibleKeys((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const processedRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let rows = data;
    if (q && searchKeys) {
      rows = rows.filter((r) => searchKeys(r).toLowerCase().includes(q));
    }
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        const getVal = col.sortValue || col.exportValue;
        rows = [...rows].sort((a, b) => {
          const va = getVal(a);
          const vb = getVal(b);
          if (typeof va === 'number' && typeof vb === 'number') {
            return sortDir === 'asc' ? va - vb : vb - va;
          }
          return sortDir === 'asc'
            ? String(va).localeCompare(String(vb))
            : String(vb).localeCompare(String(va));
        });
      }
    }
    return rows;
  }, [data, searchTerm, searchKeys, sortKey, sortDir, columns]);

  const exportCols: ExportColumn<T>[] = useMemo(
    () =>
      visibleColumns.map((c) => ({
        key: c.key,
        label: c.label,
        getValue: c.exportValue,
      })),
    [visibleColumns]
  );

  const safeFile = `SAF_${tableId}_${new Date().toISOString().slice(0, 10)}`;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {searchKeys && (
            <div className="relative min-w-[220px] flex-1 max-w-xs">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t.search}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
          )}
          {filterBar}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Column customizer */}
          <div className="relative" ref={colMenuRef}>
            <button
              type="button"
              onClick={() => setShowColMenu((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors whitespace-nowrap"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>{t.columns}</span>
            </button>
            {showColMenu && (
              <div className="absolute right-0 mt-1.5 w-56 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 shadow-lg p-2 z-30">
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-2 py-1">
                  {t.columns}
                </p>
                <div className="max-h-60 overflow-y-auto space-y-0.5 mt-1">
                  {columns.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 rounded cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={visibleKeys.includes(col.key)}
                        onChange={() => toggleColumn(col.key)}
                        className="accent-[#C6A15B] rounded"
                      />
                      <span className="truncate">{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => exportToExcel(safeFile, title, processedRows, exportCols)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t.exportExcel}</span>
          </button>

          <button
            type="button"
            onClick={() => exportToCSV(safeFile, processedRows, exportCols)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors whitespace-nowrap"
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>{t.exportCSV}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportToPDF(
                safeFile,
                title,
                `${companySettings.tradeName} — ${companySettings.companyName}`,
                `${companySettings.city || 'Braga'}, ${companySettings.country || 'Portugal'} · ${new Date().toLocaleDateString('pt-PT')}`,
                processedRows,
                exportCols
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t.exportPDF}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-[#C6A15B] transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t.print}</span>
          </button>

          {primaryAction}
        </div>
      </div>

      {/* Print header */}
      <div className="hidden print-only mb-4 pb-3 border-b border-zinc-300">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">{companySettings.tradeName} — {title}</h2>
            <p className="text-xs text-zinc-600">
              {companySettings.companyName} · {companySettings.address || 'Braga, Portugal'} {companySettings.nif ? `· NIF ${companySettings.nif}` : ''}
            </p>
          </div>
          <p className="text-xs font-mono text-zinc-600">{new Date().toLocaleString('pt-PT')}</p>
        </div>
      </div>

      {/* Table Container */}
      <div className="bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {processedRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{t.emptyTitle}</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-md mx-auto">
              {t.emptySubtitle}
            </p>
            {emptyAction && <div className="mt-5 flex justify-center">{emptyAction}</div>}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60">
                  {visibleColumns.map((col) => (
                    <th
                      key={col.key}
                      onClick={() => handleSort(col.key)}
                      className={`px-4 py-3 text-xs font-semibold text-zinc-500 dark:text-zinc-400 cursor-pointer select-none hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        {col.label}
                        {sortKey === col.key &&
                          (sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#C6A15B]" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#C6A15B]" />
                          ))}
                      </span>
                    </th>
                  ))}
                  {rowActions && (
                    <th className="px-4 py-3 text-xs font-semibold text-zinc-500 dark:text-zinc-400 text-right whitespace-nowrap no-print">
                      {t.actions}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {processedRows.map((row) => {
                  const isHighlighted = highlightId && row.id === highlightId;
                  return (
                    <tr
                      key={row.id}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-[#C6A15B]/12 dark:bg-[#C6A15B]/15'
                          : 'hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40'
                      }`}
                    >
                      {visibleColumns.map((col) => (
                        <td
                          key={col.key}
                          className={`px-4 py-3 text-sm text-zinc-800 dark:text-zinc-200 whitespace-nowrap ${
                            col.align === 'right' ? 'text-right font-mono tabular-nums' : 'text-left'
                          }`}
                        >
                          {col.render(row)}
                        </td>
                      ))}
                      {rowActions && (
                        <td className="px-4 py-3 text-right whitespace-nowrap no-print">
                          {rowActions(row)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Count footer */}
      <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 px-1 tabular-nums">
        <span>
          {processedRows.length} / {data.length}
        </span>
      </div>
    </div>
  );
}
