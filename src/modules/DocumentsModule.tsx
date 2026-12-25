import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency, translations } from '../i18n/translations';
import { FleetDocEntityType, FleetDocType, FleetDocument } from '../types/erp';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { formatSaveError } from '../lib/firebase';

export const DocumentsModule: React.FC<{ highlightId?: string }> = ({ highlightId }) => {
  const {
    documents,
    vehicles,
    clients,
    canWrite,
    saveDocument,
    deleteDocument,
    language,
    companySettings,
  } = useErp();
  const t = translations[language];
  const cur = companySettings.currency || 'EUR';

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FleetDocument | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);

  const [form, setForm] = useState({
    title: '',
    docType: 'insurance' as FleetDocType,
    entityType: 'vehicle' as FleetDocEntityType,
    entityId: '',
    entityLabel: '',
    documentNumber: '',
    issueDate: todayStr,
    expiryDate: '',
    cost: 0,
    provider: '',
    notes: '',
  });

  const docTypeLabels: Record<FleetDocType, string> = {
    insurance: 'Seguro Automóvel',
    ipo: 'Inspeção Periódica (IPO)',
    iuc: 'IUC',
    tvde_license: 'Licença TVDE',
    driver_license: 'Carta de Condução',
    dua: 'DUA / Livrete',
    contract_doc: 'Documento Contratual',
    other: 'Outro',
  };

  const daysUntil = (dateStr: string) => {
    const exp = new Date(`${dateStr}T00:00:00`);
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.ceil((exp.getTime() - now.getTime()) / 86400000);
  };

  const openNew = () => {
    setEditing(null);
    const v = vehicles[0];
    setForm({
      title: '',
      docType: 'insurance',
      entityType: v ? 'vehicle' : 'company',
      entityId: v?.id || '',
      entityLabel: v ? `${v.plate} (${v.brand} ${v.model})` : companySettings.tradeName,
      documentNumber: '',
      issueDate: todayStr,
      expiryDate: todayStr,
      cost: 0,
      provider: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (d: FleetDocument) => {
    setEditing(d);
    setForm({
      title: d.title,
      docType: d.docType,
      entityType: d.entityType,
      entityId: d.entityId || '',
      entityLabel: d.entityLabel,
      documentNumber: d.documentNumber || '',
      issueDate: d.issueDate || '',
      expiryDate: d.expiryDate,
      cost: d.cost || 0,
      provider: d.provider || '',
      notes: d.notes || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.expiryDate) return;
    setSaveError(null);
    setSaving(true);
    try {
      await saveDocument(
        {
          title: form.title,
          docType: form.docType,
          entityType: form.entityType,
          entityId: form.entityId || undefined,
          entityLabel: form.entityLabel || companySettings.tradeName,
          documentNumber: form.documentNumber,
          issueDate: form.issueDate,
          expiryDate: form.expiryDate,
          cost: Number(form.cost) || 0,
          provider: form.provider,
          notes: form.notes,
        },
        editing?.id
      );
      setModalOpen(false);
    } catch (err) {
      setSaveError(formatSaveError(err, 'Não foi possível guardar o documento na base de dados.'));
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<FleetDocument>[] = [
    {
      key: 'title',
      label: 'Documento',
      exportValue: (d) => d.title,
      render: (d) => <span className="font-medium text-zinc-950 dark:text-white">{d.title}</span>,
    },
    {
      key: 'docType',
      label: 'Tipo',
      exportValue: (d) => docTypeLabels[d.docType],
      render: (d) => <span className="text-xs text-zinc-600 dark:text-zinc-300">{docTypeLabels[d.docType]}</span>,
    },
    {
      key: 'entityLabel',
      label: 'Viatura / Entidade',
      exportValue: (d) => d.entityLabel,
      render: (d) => <span className="font-mono text-xs">{d.entityLabel}</span>,
    },
    {
      key: 'documentNumber',
      label: 'Nº Apólice / Doc',
      exportValue: (d) => d.documentNumber || '',
      render: (d) => <span className="font-mono text-xs text-zinc-500">{d.documentNumber || '—'}</span>,
    },
    {
      key: 'expiryDate',
      label: 'Validade',
      exportValue: (d) => d.expiryDate,
      render: (d) => {
        const diff = daysUntil(d.expiryDate);
        const tone =
          diff < 0
            ? 'text-red-600 dark:text-red-400 font-semibold'
            : diff <= 30
              ? 'text-amber-600 dark:text-amber-400 font-semibold'
              : 'text-emerald-600 dark:text-emerald-400';
        return (
          <span className={`font-mono text-xs ${tone}`}>
            {d.expiryDate} ({diff < 0 ? `Expirado há ${Math.abs(diff)}d` : `${diff}d`})
          </span>
        );
      },
    },
    {
      key: 'cost',
      label: 'Custo',
      align: 'right',
      sortValue: (d) => d.cost || 0,
      exportValue: (d) => d.cost || 0,
      render: (d) => (d.cost ? formatCurrency(d.cost, language, cur) : '—'),
    },
  ];

  const primaryButton = canWrite ? (
    <button
      type="button"
      onClick={openNew}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
    >
      <Plus className="w-3.5 h-3.5" />
      <span>Novo Documento</span>
    </button>
  ) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
          {t.navDocuments}
        </h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
          Controlo de validades de Seguros, IPO, IUC, Licenças TVDE e documentação de motoristas com alertas automáticos a 30 dias.
        </p>
      </div>

      <DataTable
        tableId="documents"
        title={t.navDocuments}
        data={documents}
        columns={columns}
        searchKeys={(d) => `${d.title} ${d.entityLabel} ${d.documentNumber || ''} ${d.provider || ''}`}
        highlightId={highlightId}
        primaryAction={primaryButton}
        emptyAction={primaryButton}
        rowActions={
          canWrite
            ? (d) => (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(d)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDocument(d.id)}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )
            : undefined
        }
      />

      <Modal
        open={modalOpen}
        title={editing ? `Editar Documento · ${editing.title}` : 'Registar Documento / Validade'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {saveError && (
            <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
              {saveError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Título *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Seguro Frota Fidelidade / IPO Anual"
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Tipo de Documento</label>
              <select
                value={form.docType}
                onChange={(e) => setForm({ ...form, docType: e.target.value as FleetDocType })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              >
                {Object.entries(docTypeLabels).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Associar a</label>
              <select
                value={form.entityType}
                onChange={(e) => {
                  const et = e.target.value as FleetDocEntityType;
                  setForm({
                    ...form,
                    entityType: et,
                    entityId: '',
                    entityLabel: et === 'company' ? companySettings.tradeName : '',
                  });
                }}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              >
                <option value="vehicle">Viatura</option>
                <option value="client">Cliente / Motorista</option>
                <option value="company">Empresa</option>
              </select>
            </div>

            {form.entityType === 'vehicle' ? (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Viatura</label>
                <select
                  value={form.entityId}
                  onChange={(e) => {
                    const v = vehicles.find((item) => item.id === e.target.value);
                    setForm({
                      ...form,
                      entityId: e.target.value,
                      entityLabel: v ? `${v.plate} (${v.brand} ${v.model})` : '',
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                >
                  <option value="">Selecionar viatura...</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} — {v.brand} {v.model}
                    </option>
                  ))}
                </select>
              </div>
            ) : form.entityType === 'client' ? (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Cliente / Motorista</label>
                <select
                  value={form.entityId}
                  onChange={(e) => {
                    const c = clients.find((item) => item.id === e.target.value);
                    setForm({
                      ...form,
                      entityId: e.target.value,
                      entityLabel: c ? c.name : '',
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                >
                  <option value="">Selecionar...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Entidade</label>
                <input
                  value={form.entityLabel}
                  onChange={(e) => setForm({ ...form, entityLabel: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Nº Documento / Apólice</label>
              <input
                value={form.documentNumber}
                onChange={(e) => setForm({ ...form, documentNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Data Emissão</label>
              <input
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Data Validade *</label>
              <input
                type="date"
                required
                value={form.expiryDate}
                onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Entidade Emissora / Seguradora</label>
              <input
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Custo Anual ({cur})</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={form.cost}
                onChange={(e) => setForm({ ...form, cost: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'A guardar...' : t.save}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
