import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Building2,
  Check,
  Copy,
  FileSignature,
  FileText,
  FileUp,
  Globe,
  Hash,
  History,
  Landmark,
  MapPin,
  PenTool,
  Plus,
  Save,
  Scale,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { Modal } from '../components/Modal';
import { RgpdConsentBlock } from '../components/RgpdConsentBlock';
import { useErp } from '../context/ErpContext';
import {
  mergeRgpdStampIntoNotes,
  parseRgpdConsentFromNotes,
  resolveLegalCompanyIdentity,
  type RgpdConsentState,
} from '../lib/rgpdConsent';
import { formatCurrency } from '../i18n/translations';
import { createDefaultBrazilCompany, createDefaultPortugalCompany } from '../lib/companyDefaults';
import {
  TEMPLATE_MINUTA_NOTICE,
  buildImportedContractTemplate,
  duplicateContractTemplate,
  getManagedContractTemplates,
  upsertCompanyContractTemplate,
} from '../lib/contractsEngine';
import { formatSaveError } from '../lib/firebase';
import { isSafeHttpUrl, isSafeImageSrc } from '../lib/rbac';
import {
  BankAccountType,
  CompanyBranch,
  CompanyConfig,
  ContractTemplateConfig,
  ContractType,
  CountryCode,
  DocumentSeriesConfig,
  LanguageCode,
} from '../types/erp';

type ConfigTab = 'identity' | 'fiscal' | 'series' | 'contracts' | 'rules' | 'branches';

const DOC_TYPE_LABELS: Record<DocumentSeriesConfig['docType'], string> = {
  invoice: 'Fatura (FT / FAT)',
  receipt: 'Fatura-Recibo / Recibo',
  credit_note: 'Nota de Crédito',
  contract: 'Contrato de Aluguer',
  quote: 'Orçamento / Proposta',
  transport: 'Guia de Transporte',
};

const TEMPLATE_VARS = [
  '{{numero_contrato}}',
  '{{modelo_contrato}}',
  '{{versao_modelo}}',
  '{{empresa}}',
  '{{nome_comercial}}',
  '{{nif_empresa}}',
  '{{morada_empresa}}',
  '{{cliente}}',
  '{{nif_cliente}}',
  '{{morada_cliente}}',
  '{{operador_contratante}}',
  '{{condutor_principal}}',
  '{{motorista_responsavel}}',
  '{{condutores_adicionais}}',
  '{{viatura}}',
  '{{matricula}}',
  '{{vin}}',
  '{{inicio}}',
  '{{fim}}',
  '{{valor_locacao}}',
  '{{caucao}}',
  '{{total_inicial}}',
  '{{franquia}}',
  '{{plano_pagamentos}}',
  '{{politica_km}}',
  '{{politica_combustivel}}',
  '{{local_entrega}}',
  '{{local_recolha}}',
  '{{data}}',
];

const TEMPLATE_MODALITY_OPTIONS: Array<{ value: ContractType; label: string }> = [
  { value: 'rental', label: 'Aluguer Particular' },
  { value: 'tvde', label: 'Aluguer TVDE (Uber / Bolt)' },
  { value: 'slot', label: 'Locação SLOT' },
  { value: 'uber_eats', label: 'Aluguer Uber Eats' },
  { value: 'leasing', label: 'Longa Duração / Leasing' },
  { value: 'rent_to_own', label: 'Aluguer c/ Opção de Compra' },
  { value: 'comodato', label: 'Comodato' },
  { value: 'service_agreement', label: 'Prestação de Serviços' },
  { value: 'tvde_work', label: 'Trabalho Motorista TVDE' },
  { value: 'handover_term', label: 'Termo Entrega/Devolução' },
];

export const CompanyConfigModule: React.FC = () => {
  const {
    user,
    userProfile,
    companies,
    visibleCompanies,
    activeCompany,
    setActiveCompanyId,
    saveCompany,
    deleteCompany,
    bankAccounts,
    saveBankAccount,
    hasPermission,
    authorizeContractServerAction,
    language,
    getNextAutoNumber,
  } = useErp();

  const canEdit = hasPermission('settings', 'edit');
  const canManageTemplates =
    hasPermission('contracts', 'manage_templates') || hasPermission('settings', 'manage_templates');
  const canCreate = hasPermission('settings', 'create');
  const canDelete = hasPermission('settings', 'delete');
  const canCreateBank = hasPermission('treasury', 'create');

  const [tab, setTab] = useState<ConfigTab>('identity');
  const [form, setForm] = useState<CompanyConfig>(activeCompany);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Managed contract templates state (Configurações -> Modelos de contrato)
  const managedTemplates = useMemo(
    () => getManagedContractTemplates(form.contractTemplates || []),
    [form.contractTemplates]
  );
  const [selectedTplId, setSelectedTplId] = useState<string>(
    managedTemplates[0]?.id || ''
  );
  const [tplModalityFilter, setTplModalityFilter] = useState<'all' | 'rental' | 'tvde' | 'slot' | 'other'>('all');
  const [showArchivedTpls, setShowArchivedTpls] = useState(false);
  const [tplChangeNote, setTplChangeNote] = useState('');
  const [showTplHistory, setShowTplHistory] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importName, setImportName] = useState('');
  const [importType, setImportType] = useState<ContractType>('tvde');
  const [importFileName, setImportFileName] = useState('');
  const [importBody, setImportBody] = useState('');
  const [importSetDefault, setImportSetDefault] = useState(false);
  const [templatesDirty, setTemplatesDirty] = useState(false);

  // Quick Bank Account modal
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankForm, setBankForm] = useState({
    name: '',
    bankName: '',
    iban: '',
    bicSwift: '',
    accountType: 'checking' as BankAccountType,
    initialBalance: 0,
  });

  // Signature canvas refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<boolean>(false);

  const [companyRgpdConsent, setCompanyRgpdConsent] = useState<RgpdConsentState>(() =>
    parseRgpdConsentFromNotes(activeCompany.fiscalNotes)
  );

  useEffect(() => {
    const resolvedIdentity = resolveLegalCompanyIdentity(activeCompany);
    setForm({
      ...activeCompany,
      taxId: activeCompany.taxId || resolvedIdentity.nif || '',
    });
    setCompanyRgpdConsent(parseRgpdConsentFromNotes(activeCompany.fiscalNotes));
    const list = getManagedContractTemplates(activeCompany.contractTemplates || []);
    setSelectedTplId((prev) =>
      list.some((t) => t.id === prev) ? prev : list[0]?.id || ''
    );
    setTemplatesDirty(false);
    setFormError(null);
  }, [activeCompany]);

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 3200);
  };

  const handleSave = async (e?: React.FormEvent, customForm?: CompanyConfig, customNotice?: string) => {
    e?.preventDefault();
    if (!canEdit && !canManageTemplates) return;
    const targetForm = customForm || form;
    if (!targetForm.companyName.trim() || !targetForm.tradeName.trim()) {
      setFormError('Indique a denominação social e o nome comercial da empresa antes de guardar.');
      setTab('identity');
      return;
    }
    const invalidBranch = (targetForm.branches || []).find((b) => !b.name.trim());
    if (invalidBranch) {
      setFormError('Todas as filiais devem ter um nome definido antes de guardar.');
      setTab('branches');
      return;
    }
    if (targetForm.website && !isSafeHttpUrl(targetForm.website)) {
      setFormError('O website deve começar por https:// ou http://.');
      setTab('identity');
      return;
    }
    if (targetForm.logoUrl && !isSafeImageSrc(targetForm.logoUrl)) {
      setFormError('Formato de logótipo inválido.');
      setTab('identity');
      return;
    }
    if (targetForm.signatureUrl && !isSafeImageSrc(targetForm.signatureUrl)) {
      setFormError('Formato de assinatura inválido.');
      setTab('contracts');
      return;
    }
    if (templatesDirty) {
      const gate = await authorizeContractServerAction('manage_templates', selectedTplId || undefined);
      if (!gate.allowed) {
        setFormError(gate.reason || 'Acesso negado no servidor para gerir modelos de contrato.');
        setTab('contracts');
        return;
      }
    }
    const normalizedBranches: CompanyBranch[] = (targetForm.branches || []).map((b, idx) => {
      const status = b.status === 'archived' || b.active === false ? 'archived' : 'active';
      return {
        ...b,
        id: b.id || `br_${Date.now().toString(36)}_${idx}`,
        companyId: activeCompany.id,
        name: b.name.trim(),
        code: (b.code || '').trim().toUpperCase(),
        address: (b.address || '').trim(),
        postalCode: (b.postalCode || '').trim(),
        city: (b.city || '').trim(),
        phone: (b.phone || '').trim(),
        email: (b.email || '').trim().toLowerCase(),
        status,
        active: status === 'active',
      };
    });
    const payloadToSave: CompanyConfig = {
      ...targetForm,
      fiscalNotes: mergeRgpdStampIntoNotes(
        targetForm.fiscalNotes,
        companyRgpdConsent,
        targetForm,
        'Empresa'
      ).slice(0, 990),
      branches: normalizedBranches,
    };
    setFormError(null);
    setSaving(true);
    try {
      await saveCompany(payloadToSave, activeCompany.id);
      setForm(payloadToSave);
      setTemplatesDirty(false);
      showNotice(customNotice || 'Alterações da empresa e filiais guardadas na base de dados.');
    } catch (err) {
      setFormError(formatSaveError(err, 'Não foi possível guardar as alterações na base de dados.'));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCompany = async (country: CountryCode) => {
    if (!canCreate || !user) return;
    setFormError(null);
    setSaving(true);
    try {
      const preset =
        country === 'BR'
          ? createDefaultBrazilCompany(user.uid)
          : createDefaultPortugalCompany(user.uid, `comp_pt_${Date.now().toString(36)}`);
      if (country === 'PT' && visibleCompanies.some((c) => c.country === 'PT')) {
        preset.companyName = 'Nova Empresa Portugal Lda.';
        preset.tradeName = 'SAF Rent a Car — Filial PT';
      }
      const newId = await saveCompany(preset, preset.id);
      setActiveCompanyId(newId);
      showNotice(
        country === 'BR'
          ? 'Empresa Brasil (BRL) criada e guardada na base de dados.'
          : 'Empresa Portugal (EUR) criada e guardada na base de dados.'
      );
    } catch (err) {
      setFormError(formatSaveError(err, 'Não foi possível criar a empresa na base de dados.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCurrentCompany = async () => {
    if (!canDelete || visibleCompanies.length <= 1) return;
    setFormError(null);
    setSaving(true);
    try {
      const remaining = visibleCompanies.find((c) => c.id !== activeCompany.id);
      await deleteCompany(activeCompany.id);
      if (remaining) setActiveCompanyId(remaining.id);
      showNotice('Empresa eliminada com sucesso.');
    } catch (err) {
      setFormError(formatSaveError(err, 'Não foi possível eliminar a empresa.'));
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoUrl' | 'signatureUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFormError('Selecione uma imagem PNG, JPG ou WEBP.');
      return;
    }
    if (file.size > 160 * 1024) {
      setFormError('A imagem deve ter no máximo 160 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      if (isSafeImageSrc(result)) {
        setForm((prev) => ({ ...prev, [field]: result }));
        setFormError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  // Signature pad handlers
  const getCanvasCoords = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    if ('touches' in e && e.touches.length > 0) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    const me = e as React.MouseEvent<HTMLCanvasElement>;
    return {
      x: (me.clientX - rect.left) * scaleX,
      y: (me.clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!canEdit) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    drawingRef.current = true;
    const { x, y } = getCanvasCoords(e);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moveDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCanvasCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = () => {
    drawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const captureCanvasSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setForm((prev) => ({ ...prev, signatureUrl: dataUrl }));
    showNotice('Assinatura capturada. Clique em Guardar Alterações para persistir.');
  };

  // Document Series Helpers
  const addSeries = () => {
    const newSeries: DocumentSeriesConfig = {
      id: `ser_${Date.now().toString(36)}`,
      docType: 'invoice',
      prefix: form.country === 'BR' ? 'NF-BR' : 'FT-PT',
      year: new Date().getFullYear(),
      nextNumber: 1,
      active: true,
    };
    setForm((prev) => ({ ...prev, documentSeries: [...prev.documentSeries, newSeries] }));
  };

  const updateSeries = (id: string, patch: Partial<DocumentSeriesConfig>) => {
    setForm((prev) => ({
      ...prev,
      documentSeries: prev.documentSeries.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const removeSeries = (id: string) => {
    setForm((prev) => ({
      ...prev,
      documentSeries: prev.documentSeries.filter((s) => s.id !== id),
    }));
  };

  // Managed Contract Template Helpers (Create, Duplicate, Edit w/ Version Control, Default, Archive/Restore, Import SAF Text)
  const actorLabel = userProfile?.displayName || user?.email || 'Administrador SAF';
  const filteredManagedTemplates = useMemo(() => {
    return managedTemplates.filter((tpl) => {
      if (!showArchivedTpls && tpl.status === 'archived') return false;
      if (tplModalityFilter === 'all') return true;
      if (tplModalityFilter === 'other') {
        return tpl.type !== 'rental' && tpl.type !== 'tvde' && tpl.type !== 'slot';
      }
      return tpl.type === tplModalityFilter;
    });
  }, [managedTemplates, showArchivedTpls, tplModalityFilter]);

  const selectedTemplate =
    managedTemplates.find((t) => t.id === selectedTplId) || filteredManagedTemplates[0];

  const applyTemplateMutation = (
    updatedTemplate: ContractTemplateConfig,
    options?: { bumpVersion?: boolean; changeNote?: string }
  ) => {
    setForm((prev) => ({
      ...prev,
      contractTemplates: upsertCompanyContractTemplate({
        existingCompanyTemplates: prev.contractTemplates || [],
        template: updatedTemplate,
        actorName: actorLabel,
        bumpVersion: options?.bumpVersion ?? false,
        changeNote: options?.changeNote,
      }),
    }));
    setTemplatesDirty(true);
  };

  const addTemplate = (modality: ContractType = tplModalityFilter === 'tvde' || tplModalityFilter === 'slot' ? tplModalityFilter : 'rental') => {
    if (!canManageTemplates) return;
    const modLabel =
      modality === 'tvde' ? 'TVDE' : modality === 'slot' ? 'SLOT' : 'Particular';
    const newTpl: ContractTemplateConfig = {
      id: `tpl_${Date.now().toString(36)}`,
      name: `Novo Modelo ${modLabel} SAF`,
      type: modality,
      active: true,
      status: 'active',
      version: 1,
      isDefault: false,
      isDraftMinuta: true,
      legalReviewNote: TEMPLATE_MINUTA_NOTICE,
      body: `CONTRATO DE LOCAÇÃO ${modLabel.toUpperCase()} N.º {{numero_contrato}}\nModelo: {{modelo_contrato}} ({{versao_modelo}})\n\nLOCADORA: {{empresa}} (NIF: {{nif_empresa}}) · {{morada_empresa}}\nCLIENTE / CONTRATANTE: {{cliente}} (NIF: {{nif_cliente}}) · {{morada_cliente}}\n${modality === 'tvde' || modality === 'slot' ? 'OPERADOR CONTRATANTE: {{operador_contratante}} (NIF: {{nif_operador}})\nMOTORISTA RESPONSÁVEL: {{motorista_responsavel}} (Carta: {{carta_motorista_responsavel}})\n' : 'CONDUTOR PRINCIPAL: {{condutor_principal}} (Carta: {{carta_condutor_principal}})\nCONDUTORES ADICIONAIS: {{condutores_adicionais}}\n'}VIATURA: {{viatura}} — Matrícula {{matricula}} (VIN: {{vin}})\nPERÍODO: {{inicio}} a {{fim}} | Entrega: {{local_entrega}} | Devolução: {{local_recolha}}\n\nCONDIÇÕES COMERCIAIS:\nValor da Locação: {{valor_locacao}} (IVA {{taxa_iva}}%)\nCaução Reembolsável (separada da receita): {{caucao}}\nTotal Inicial: {{total_inicial}} | Franquia: {{franquia}}\nPlano de Pagamentos: {{plano_pagamentos}}\nQuilometragem: {{politica_km}} | Combustível: {{politica_combustivel}}\n\n{{local_emissao}}, {{data}}`,
      versionHistory: [],
    };
    applyTemplateMutation(newTpl, { bumpVersion: false });
    setSelectedTplId(newTpl.id);
    showNotice('Novo modelo criado. Clique em Guardar Alterações para publicar.');
  };

  const handleDuplicateTemplate = () => {
    if (!canManageTemplates || !selectedTemplate) return;
    const copy = duplicateContractTemplate(selectedTemplate, actorLabel);
    applyTemplateMutation(copy, { bumpVersion: false });
    setSelectedTplId(copy.id);
    showNotice(`Modelo duplicado como "${copy.name}".`);
  };

  const handleBumpTemplateVersion = () => {
    if (!canManageTemplates || !selectedTemplate) return;
    const bumped: ContractTemplateConfig = {
      ...selectedTemplate,
      version: (selectedTemplate.version || 1) + 1,
      versionHistory: [
        ...(selectedTemplate.versionHistory || []),
        {
          version: selectedTemplate.version || 1,
          updatedAt: selectedTemplate.updatedAt || new Date().toISOString(),
          updatedBy: selectedTemplate.updatedBy || actorLabel,
          note: tplChangeNote.trim() || 'Nova versão publicada para novos contratos',
          body: selectedTemplate.body,
        },
      ].slice(-20),
    };
    applyTemplateMutation(bumped, { bumpVersion: false });
    setTplChangeNote('');
    showNotice(`Versão incrementada para v${bumped.version}. Contratos já assinados permanecem intactos.`);
  };

  const handleSetDefaultTemplate = () => {
    if (!canManageTemplates || !selectedTemplate) return;
    applyTemplateMutation(
      {
        ...selectedTemplate,
        active: true,
        status: 'active',
        isDefault: true,
      },
      { bumpVersion: false }
    );
    showNotice(`"${selectedTemplate.name}" definido como modelo padrão desta modalidade.`);
  };

  const handleToggleArchiveTemplate = () => {
    if (!canManageTemplates || !selectedTemplate) return;
    const nextArchived = selectedTemplate.status !== 'archived';
    applyTemplateMutation(
      {
        ...selectedTemplate,
        active: !nextArchived,
        status: nextArchived ? 'archived' : 'active',
        isDefault: nextArchived ? false : selectedTemplate.isDefault,
      },
      { bumpVersion: false }
    );
    showNotice(
      nextArchived
        ? `Modelo "${selectedTemplate.name}" arquivado (contratos antigos preservados).`
        : `Modelo "${selectedTemplate.name}" reativado.`
    );
  };

  const handleImportFileRead = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);
    if (!importName.trim()) {
      setImportName(file.name.replace(/\.(txt|md|rtf|csv)$/i, ''));
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportBody(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmImportTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageTemplates || !importBody.trim()) return;
    const imported = buildImportedContractTemplate({
      name: importName || 'Contrato Aprovado SAF',
      type: importType,
      rawText: importBody,
      fileName: importFileName || 'texto_colado_saf.txt',
      actorName: actorLabel,
      setAsDefault: importSetDefault,
    });
    applyTemplateMutation(imported, { bumpVersion: false });
    setSelectedTplId(imported.id);
    setImportModalOpen(false);
    setImportName('');
    setImportFileName('');
    setImportBody('');
    setImportSetDefault(false);
    showNotice(`Modelo "${imported.name}" importado. Guarde as alterações para disponibilizar na criação de locações.`);
  };

  const updateTemplate = (id: string, patch: Partial<ContractTemplateConfig>) => {
    if (!canManageTemplates) return;
    const current = managedTemplates.find((t) => t.id === id);
    if (!current) return;
    applyTemplateMutation({ ...current, ...patch }, { bumpVersion: false });
  };

  const removeTemplate = (id: string) => {
    if (!canManageTemplates) return;
    const target = managedTemplates.find((t) => t.id === id);
    if (target?.isBuiltIn) {
      // Built-in templates are archived rather than hard-deleted so historical references stay intact
      applyTemplateMutation({ ...target, active: false, status: 'archived', isDefault: false }, { bumpVersion: false });
      showNotice('Modelo base arquivado (pode ser restaurado a qualquer momento).');
      return;
    }
    const remaining = (form.contractTemplates || []).filter((t) => t.id !== id);
    setForm((prev) => ({ ...prev, contractTemplates: remaining }));
    setTemplatesDirty(true);
    setSelectedTplId(managedTemplates.find((t) => t.id !== id)?.id || '');
  };

  // Branch Helpers
  const addBranch = () => {
    const seq = String((form.branches?.length || 0) + 1).padStart(2, '0');
    const prefix = form.country === 'BR' ? 'BR' : 'PT';
    const newBranch: CompanyBranch = {
      id: `br_${Date.now().toString(36)}`,
      companyId: activeCompany.id,
      name: '',
      code: `${prefix}-${seq}`,
      city: form.city || '',
      address: '',
      postalCode: '',
      phone: '',
      email: '',
      status: 'active',
      active: true,
    };
    setForm((prev) => ({ ...prev, branches: [...prev.branches, newBranch] }));
  };

  const updateBranch = (id: string, patch: Partial<CompanyBranch>) => {
    setForm((prev) => ({
      ...prev,
      branches: prev.branches.map((b) => {
        if (b.id !== id) return b;
        const next: CompanyBranch = { ...b, ...patch, companyId: activeCompany.id };
        if (patch.status !== undefined) {
          next.active = patch.status === 'active';
        } else if (patch.active !== undefined) {
          next.status = patch.active ? 'active' : 'archived';
        }
        return next;
      }),
    }));
  };

  const toggleArchiveBranch = async (branch: CompanyBranch) => {
    if (!canEdit) return;
    const isCurrentlyArchived = branch.status === 'archived' || !branch.active;
    const activeCount = form.branches.filter((b) => b.status !== 'archived' && b.active !== false).length;
    if (!isCurrentlyArchived && activeCount <= 1) {
      setFormError('A empresa deve manter pelo menos uma filial ativa.');
      return;
    }
    const nextStatus = isCurrentlyArchived ? 'active' : 'archived';
    const updatedForm: CompanyConfig = {
      ...form,
      branches: form.branches.map((b) =>
        b.id === branch.id
          ? { ...b, companyId: activeCompany.id, status: nextStatus, active: nextStatus === 'active' }
          : b
      ),
    };
    setForm(updatedForm);
    await handleSave(
      undefined,
      updatedForm,
      nextStatus === 'archived'
        ? `Filial "${branch.name || branch.code}" arquivada e guardada (histórico preservado).`
        : `Filial "${branch.name || branch.code}" reativada e guardada.`
    );
  };

  const removeBranchDraft = (id: string) => {
    const activeCount = form.branches.filter((b) => b.id !== id && b.status !== 'archived' && b.active !== false).length;
    if (activeCount < 1) {
      setFormError('A empresa deve manter pelo menos uma filial ativa.');
      return;
    }
    setForm((prev) => ({
      ...prev,
      branches: prev.branches.filter((b) => b.id !== id),
    }));
  };

  const handleSaveQuickBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateBank) return;
    setFormError(null);
    setSaving(true);
    try {
      await saveBankAccount({
        name: bankForm.name,
        bankName: bankForm.bankName,
        iban: bankForm.iban,
        bicSwift: bankForm.bicSwift,
        accountType: bankForm.accountType,
        initialBalance: Number(bankForm.initialBalance) || 0,
        currentBalance: Number(bankForm.initialBalance) || 0,
        currency: form.currency || 'EUR',
        active: true,
      });
      setBankModalOpen(false);
      setBankForm({ name: '', bankName: '', iban: '', bicSwift: '', accountType: 'checking', initialBalance: 0 });
      showNotice('Conta bancária adicionada à empresa ativa.');
    } catch (err) {
      setFormError(formatSaveError(err, 'Não foi possível guardar a conta bancária.'));
    } finally {
      setSaving(false);
    }
  };

  const isBrazil = form.country === 'BR';
  const inputCls =
    'w-full px-3 py-2 text-sm bg-neutral-50 dark:bg-[#0D0D0F] border border-neutral-200 dark:border-neutral-800 rounded-md focus:outline-none focus:border-[#C5A059] disabled:opacity-60';
  const labelCls = 'block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1';

  return (
    <div className="space-y-5">
      {/* Multi-Company Executive Header */}
      <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-md bg-neutral-900 dark:bg-neutral-800 border border-[#C5A059]/40 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-[#C5A059]" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
                Configuração da Empresa & Gestão Multiempresa
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Entidades independentes para Portugal (EUR / IVA) e Brasil (BRL / CNPJ), com contas, séries, contratos e dados separados.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={() => handleCreateCompany('PT')}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                  Nova Empresa Portugal (EUR)
                </button>
                <button
                  type="button"
                  onClick={() => handleCreateCompany('BR')}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                  Nova Empresa Brasil (BRL)
                </button>
              </>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => handleSave()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] hover:bg-[#B48E46] text-black transition-colors cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'A guardar...' : 'Guardar Alterações'}
              </button>
            )}
          </div>
        </div>

        {/* Company Cards Selector */}
        <div className="mt-4 pt-4 border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {visibleCompanies.map((comp) => {
            const active = comp.id === activeCompany.id;
            const isPersisted = companies.some((stored) => stored.id === comp.id);
            const activeBranchesCount = (comp.branches || []).filter(
              (b) => b.status !== 'archived' && b.active !== false
            ).length;
            return (
              <button
                key={comp.id}
                type="button"
                onClick={() => setActiveCompanyId(comp.id)}
                className={`text-left p-3 rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#C5A059] bg-[#C5A059]/10'
                    : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                    {comp.tradeName}
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C5A059] shrink-0">
                    {comp.country} · {comp.currency}
                  </span>
                </div>
                <p className="text-xs text-neutral-500 truncate mt-0.5">{comp.companyName}</p>
                <div className="flex items-center justify-between text-[11px] text-neutral-500 mt-2">
                  <span>{comp.city || (comp.country === 'BR' ? 'Brasil' : 'Portugal')}</span>
                  <span className="tabular-nums">
                    {comp.country === 'BR' ? 'CNPJ' : 'NIF'}: {comp.taxId || 'Não definido'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] mt-1.5 pt-1.5 border-t border-neutral-200/70 dark:border-neutral-800/70">
                  <span className="text-neutral-500 tabular-nums">
                    {activeBranchesCount} {activeBranchesCount === 1 ? 'filial ativa' : 'filiais ativas'}
                  </span>
                  <span
                    className={
                      isPersisted
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : 'text-amber-600 dark:text-amber-400 font-medium'
                    }
                  >
                    {isPersisted ? 'Guardada na BD' : 'Por guardar na BD'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {savedNotice && (
          <div className="mt-3 px-3 py-2 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <Check className="w-3.5 h-3.5" />
            {savedNotice}
          </div>
        )}
        {formError && (
          <div className="mt-3 px-3 py-2 rounded-md bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300">
            {formError}
          </div>
        )}
      </div>

      {/* Section Navigation Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800 pb-1">
        {(
          [
            { id: 'identity', label: 'Identidade & Contactos', icon: Globe },
            { id: 'fiscal', label: 'Fiscalidade & Bancos', icon: Landmark },
            { id: 'series', label: 'Séries & Numeração', icon: Hash },
            { id: 'contracts', label: 'Contratos & Assinatura', icon: FileSignature },
            { id: 'rules', label: 'Regras, Cauções & Multas', icon: Scale },
            { id: 'branches', label: `Filiais (${form.branches.length})`, icon: MapPin },
          ] as { id: ConfigTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-t-md border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'border-[#C5A059] text-[#C5A059]'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* TAB 1: IDENTITY & CONTACTS */}
        {tab === 'identity' && (
          <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>Razão Social *</label>
                <input
                  required
                  disabled={!canEdit}
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Nome Comercial *</label>
                <input
                  required
                  disabled={!canEdit}
                  value={form.tradeName}
                  onChange={(e) => setForm({ ...form, tradeName: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{isBrazil ? 'CNPJ' : 'NIF / NIPC'}</label>
                <input
                  disabled={!canEdit}
                  value={form.taxId}
                  onChange={(e) => setForm({ ...form, taxId: e.target.value })}
                  placeholder={isBrazil ? '00.000.000/0001-00' : '510000000'}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>País / Jurisdição</label>
                <select
                  disabled={!canEdit}
                  value={form.country}
                  onChange={(e) => {
                    const nextCountry = e.target.value as CountryCode;
                    setForm({
                      ...form,
                      country: nextCountry,
                      currency: nextCountry === 'BR' ? 'BRL' : 'EUR',
                      defaultLanguage: nextCountry === 'BR' ? 'pt-BR' : 'pt-PT',
                    });
                  }}
                  className={inputCls}
                >
                  <option value="PT">Portugal (EUR)</option>
                  <option value="BR">Brasil (BRL)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Moeda</label>
                <select
                  disabled={!canEdit}
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className={inputCls}
                >
                  <option value="EUR">EUR (€)</option>
                  <option value="BRL">BRL (R$)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>Idioma Predefinido</label>
                <select
                  disabled={!canEdit}
                  value={form.defaultLanguage}
                  onChange={(e) =>
                    setForm({ ...form, defaultLanguage: e.target.value as LanguageCode })
                  }
                  className={inputCls}
                >
                  <option value="pt-PT">Português (Portugal)</option>
                  <option value="pt-BR">Português (Brasil)</option>
                  <option value="en">English</option>
                  <option value="fr">Français</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className={labelCls}>Morada / Endereço</label>
                <input
                  disabled={!canEdit}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{isBrazil ? 'CEP' : 'Código Postal'}</label>
                <input
                  disabled={!canEdit}
                  value={form.postalCode}
                  onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                  placeholder={isBrazil ? '01000-000' : '4700-000'}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Cidade</label>
                <input
                  disabled={!canEdit}
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Telefone</label>
                <input
                  disabled={!canEdit}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder={isBrazil ? '+55 11 0000-0000' : '+351 253 000 000'}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>WhatsApp</label>
                <input
                  disabled={!canEdit}
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  placeholder={isBrazil ? '+55 11 90000-0000' : '+351 910 000 000'}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>E-mail Institucional</label>
                <input
                  type="email"
                  disabled={!canEdit}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Website</label>
                <input
                  disabled={!canEdit}
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://safrentacar.pt"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Capital Social</label>
                <input
                  disabled={!canEdit}
                  value={form.shareCapital}
                  onChange={(e) => setForm({ ...form, shareCapital: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div className="md:col-span-2">
                <label className={labelCls}>Dados Comerciais / Conservatória / Inscrição</label>
                <input
                  disabled={!canEdit}
                  value={form.commercialData}
                  onChange={(e) => setForm({ ...form, commercialData: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>{isBrazil ? 'CNAE Principal' : 'CAE Principal'}</label>
                <input
                  disabled={!canEdit}
                  value={form.cae}
                  onChange={(e) => setForm({ ...form, cae: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>

            {/* Logo uploader */}
            <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                {form.logoUrl && isSafeImageSrc(form.logoUrl) ? (
                  <img
                    src={form.logoUrl}
                    alt={form.tradeName}
                    className="w-16 h-16 rounded-md object-contain bg-neutral-950 border border-[#C5A059]/40 p-1"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-md bg-neutral-900 border border-neutral-800 flex items-center justify-center text-xs text-neutral-500">
                    Logo
                  </div>
                )}
                <div>
                  <p className="text-sm font-medium text-neutral-900 dark:text-white">
                    Logótipo Personalizado da Empresa
                  </p>
                  <p className="text-xs text-neutral-500">
                    Aplicado na barra lateral, exportações PDF e cabeçalho de impressão de contratos (PNG/JPG até 160 KB).
                  </p>
                </div>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#C5A059]" />
                    Carregar Logótipo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleImageUpload(e, 'logoUrl')}
                      className="hidden"
                    />
                  </label>
                  {form.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, logoUrl: '' })}
                      className="px-2.5 py-2 text-xs text-red-500 hover:bg-red-500/10 rounded-md cursor-pointer"
                    >
                      Remover
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* RGPD, Veracidade & Autorização Portagens (Sidnei Faria Lda. NIF 517162903 & Christianny Carvalho Lda. NIF 519162590) */}
            <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800">
              <RgpdConsentBlock
                value={companyRgpdConsent}
                onChange={setCompanyRgpdConsent}
                company={form}
                subjectLabel="Empresa & Representante Legal"
                disabled={!canEdit}
              />
            </div>

            {canDelete && visibleCompanies.length > 1 && (
              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 flex justify-end">
                <button
                  type="button"
                  onClick={handleDeleteCurrentCompany}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-500/10 rounded-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Eliminar esta empresa secundária
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: FISCAL & MULTIPLE BANK ACCOUNTS */}
        {tab === 'fiscal' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Configuração Fiscal & Enquadramento ({isBrazil ? 'Brasil' : 'Portugal'})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className={labelCls}>
                    {isBrazil ? 'Regime Tributário' : 'Regime de IVA'}
                  </label>
                  <input
                    disabled={!canEdit}
                    value={form.vatRegime}
                    onChange={(e) => setForm({ ...form, vatRegime: e.target.value })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    {isBrazil ? 'Alíquota Imposto Principal (%)' : 'Taxa de IVA Padrão (%)'}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    disabled={!canEdit}
                    value={form.taxRate}
                    onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Retenção na Fonte (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    disabled={!canEdit}
                    value={form.retentionRate}
                    onChange={(e) => setForm({ ...form, retentionRate: Number(e.target.value) })}
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    {isBrazil ? 'IBAN / Chave PIX Principal' : 'IBAN Principal'}
                  </label>
                  <input
                    disabled={!canEdit}
                    value={form.iban}
                    onChange={(e) => setForm({ ...form, iban: e.target.value })}
                    placeholder={isBrazil ? 'Chave PIX ou IBAN' : 'PT50 0000 0000 0000 0000 0000 0'}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>BIC / SWIFT</label>
                  <input
                    disabled={!canEdit}
                    value={form.bicSwift}
                    onChange={(e) => setForm({ ...form, bicSwift: e.target.value.toUpperCase() })}
                    placeholder="BCOMPTPL"
                    className={inputCls}
                  />
                </div>
                <div className="md:col-span-3">
                  <label className={labelCls}>Notas e Menções Fiscais Obrigatórias</label>
                  <textarea
                    rows={2}
                    disabled={!canEdit}
                    value={form.fiscalNotes}
                    onChange={(e) => setForm({ ...form, fiscalNotes: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>

            {/* Multiple Bank Accounts Linked to Active Company */}
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                    Múltiplas Contas Bancárias — {form.tradeName}
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Sincronizadas automaticamente com a Tesouraria e o Fluxo de Caixa desta empresa.
                  </p>
                </div>
                {canCreateBank && (
                  <button
                    type="button"
                    onClick={() => setBankModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar Conta Bancária
                  </button>
                )}
              </div>

              {bankAccounts.length === 0 ? (
                <p className="text-xs text-neutral-500 py-6 text-center border border-dashed border-neutral-300 dark:border-neutral-800 rounded-md">
                  Nenhuma conta bancária registada para {form.tradeName}. Adicione uma conta para gerir saldos em {form.currency}.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs text-neutral-500">
                        <th className="py-2 pr-3 font-medium">Conta</th>
                        <th className="py-2 pr-3 font-medium">Banco</th>
                        <th className="py-2 pr-3 font-medium">IBAN / PIX</th>
                        <th className="py-2 pr-3 font-medium">BIC/SWIFT</th>
                        <th className="py-2 text-right font-medium">Saldo Atual</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {bankAccounts.map((acc) => (
                        <tr key={acc.id}>
                          <td className="py-2.5 pr-3 font-medium text-neutral-900 dark:text-white">
                            {acc.name}
                          </td>
                          <td className="py-2.5 pr-3 text-neutral-600 dark:text-neutral-400">
                            {acc.bankName}
                          </td>
                          <td className="py-2.5 pr-3 text-xs font-mono text-neutral-600 dark:text-neutral-400">
                            {acc.iban || '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-xs font-mono text-neutral-600 dark:text-neutral-400">
                            {acc.bicSwift || '—'}
                          </td>
                          <td className="py-2.5 text-right font-semibold tabular-nums text-neutral-900 dark:text-white">
                            {formatCurrency(acc.currentBalance, language, acc.currency || form.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: DOCUMENT SERIES & AUTO-NUMBERING */}
        {tab === 'series' && (
          <div className="space-y-5">
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                    Séries de Documentos
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Controlo sequencial de faturas, recibos, notas de crédito, contratos e guias.
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={addSeries}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                    Nova Série
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs text-neutral-500">
                      <th className="py-2 pr-3 font-medium">Tipo de Documento</th>
                      <th className="py-2 pr-3 font-medium">Prefixo</th>
                      <th className="py-2 pr-3 font-medium">Ano</th>
                      <th className="py-2 pr-3 font-medium">Próx. Número</th>
                      <th className="py-2 pr-3 font-medium">Ativa</th>
                      <th className="py-2 text-right font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {form.documentSeries.map((ser) => (
                      <tr key={ser.id}>
                        <td className="py-2 pr-3">
                          <select
                            disabled={!canEdit}
                            value={ser.docType}
                            onChange={(e) =>
                              updateSeries(ser.id, {
                                docType: e.target.value as DocumentSeriesConfig['docType'],
                              })
                            }
                            className={inputCls}
                          >
                            {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            disabled={!canEdit}
                            value={ser.prefix}
                            onChange={(e) =>
                              updateSeries(ser.id, { prefix: e.target.value.toUpperCase() })
                            }
                            className={`${inputCls} font-mono`}
                          />
                        </td>
                        <td className="py-2 pr-3 w-28">
                          <input
                            type="number"
                            disabled={!canEdit}
                            value={ser.year}
                            onChange={(e) => updateSeries(ser.id, { year: Number(e.target.value) })}
                            className={`${inputCls} tabular-nums`}
                          />
                        </td>
                        <td className="py-2 pr-3 w-32">
                          <input
                            type="number"
                            min={1}
                            disabled={!canEdit}
                            value={ser.nextNumber}
                            onChange={(e) =>
                              updateSeries(ser.id, { nextNumber: Math.max(1, Number(e.target.value)) })
                            }
                            className={`${inputCls} tabular-nums`}
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={ser.active}
                            onChange={(e) => updateSeries(ser.id, { active: e.target.checked })}
                            className="accent-[#C5A059] w-4 h-4 cursor-pointer"
                          />
                        </td>
                        <td className="py-2 text-right">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => removeSeries(ser.id)}
                              className="p-1.5 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Auto-numbering */}
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                    Numeração Automática
                  </h3>
                  <p className="text-xs text-neutral-500">
                    Gera automaticamente números sequenciais ao criar contratos e documentos financeiros.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={form.autoNumbering.enabled}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        autoNumbering: { ...form.autoNumbering, enabled: e.target.checked },
                      })
                    }
                    className="accent-[#C5A059] w-4 h-4"
                  />
                  Ativar Numeração Automática
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className={labelCls}>Prefixo de Contratos</label>
                  <input
                    disabled={!canEdit}
                    value={form.autoNumbering.contractPrefix}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        autoNumbering: {
                          ...form.autoNumbering,
                          contractPrefix: e.target.value.toUpperCase(),
                        },
                      })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Prefixo de Faturação</label>
                  <input
                    disabled={!canEdit}
                    value={form.autoNumbering.transactionPrefix}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        autoNumbering: {
                          ...form.autoNumbering,
                          transactionPrefix: e.target.value.toUpperCase(),
                        },
                      })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Dígitos Sequenciais</label>
                  <input
                    type="number"
                    min={3}
                    max={8}
                    disabled={!canEdit}
                    value={form.autoNumbering.padDigits}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        autoNumbering: {
                          ...form.autoNumbering,
                          padDigits: Math.max(3, Math.min(8, Number(e.target.value))),
                        },
                      })
                    }
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={form.autoNumbering.includeYear}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          autoNumbering: { ...form.autoNumbering, includeYear: e.target.checked },
                        })
                      }
                      className="accent-[#C5A059] w-4 h-4"
                    />
                    Incluir Ano ({new Date().getFullYear()})
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center gap-6 text-xs text-neutral-500">
                <span>
                  Próximo Contrato:{' '}
                  <strong className="font-mono text-neutral-900 dark:text-white">
                    {getNextAutoNumber('contract')}
                  </strong>
                </span>
                <span>
                  Próxima Fatura / Lançamento:{' '}
                  <strong className="font-mono text-neutral-900 dark:text-white">
                    {getNextAutoNumber('transaction')}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CONTRACT TEMPLATES & COMPANY SIGNATURE */}
        {tab === 'contracts' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Templates */}
            <div className="lg:col-span-8 bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#C5A059]" />
                    Modelos de Contrato por Modalidade
                  </h3>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    Crie, duplique, edite cláusulas, defina o modelo padrão, controle versões, arquive ou importe textos aprovados pela SAF.
                  </p>
                </div>
                {canManageTemplates && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                    >
                      <FileUp className="w-3.5 h-3.5 text-[#C5A059]" />
                      Importar Texto SAF
                    </button>
                    <button
                      type="button"
                      onClick={() => addTemplate()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Novo Modelo
                    </button>
                  </div>
                )}
              </div>

              {!canManageTemplates && (
                <div className="p-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
                  Apenas perfis com permissão <strong>Gerir modelos de contrato</strong> podem criar, editar, versionar ou arquivar modelos.
                </div>
              )}

              {/* Modality Filter + Archived Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-200 dark:border-neutral-800">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'Todas'],
                      ['rental', 'Particular'],
                      ['tvde', 'TVDE'],
                      ['slot', 'SLOT'],
                      ['other', 'Outros'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setTplModalityFilter(key)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer transition-colors ${
                        tplModalityFilter === key
                          ? 'border-[#C5A059] bg-[#C5A059]/15 text-[#C5A059]'
                          : 'border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showArchivedTpls}
                    onChange={(e) => setShowArchivedTpls(e.target.checked)}
                    className="rounded border-neutral-300"
                  />
                  Mostrar arquivados
                </label>
              </div>

              {/* Template Selector Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {filteredManagedTemplates.map((tpl) => {
                  const selected = tpl.id === selectedTemplate?.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTplId(tpl.id)}
                      className={`text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#C5A059] bg-[#C5A059]/10'
                          : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                          {tpl.name}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 shrink-0">
                          v{tpl.version}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[10px] uppercase tracking-wider text-neutral-500">
                          {tpl.type === 'rental'
                            ? 'Particular'
                            : tpl.type === 'tvde'
                              ? 'TVDE'
                              : tpl.type === 'slot'
                                ? 'SLOT'
                                : tpl.type}
                        </span>
                        {tpl.isDefault && tpl.status === 'active' && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#C5A059]">
                            <Star className="w-2.5 h-2.5 fill-current" /> Padrão
                          </span>
                        )}
                        {tpl.isDraftMinuta && (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400">
                            · Minuta p/ revisão
                          </span>
                        )}
                        {tpl.status === 'archived' && (
                          <span className="text-[10px] text-red-500 font-medium">· Arquivado</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedTemplate && (
                <div className="space-y-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                  {selectedTemplate.isDraftMinuta && (
                    <div className="px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300">
                      {selectedTemplate.legalReviewNote || TEMPLATE_MINUTA_NOTICE}
                    </div>
                  )}

                  {/* Quick Template Action Bar */}
                  {canManageTemplates && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleDuplicateTemplate}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                      >
                        <Copy className="w-3 h-3 text-[#C5A059]" />
                        Duplicar
                      </button>
                      {selectedTemplate.status === 'active' && !selectedTemplate.isDefault && (
                        <button
                          type="button"
                          onClick={handleSetDefaultTemplate}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-[#C5A059]/50 text-[#C5A059] hover:bg-[#C5A059]/10 cursor-pointer"
                        >
                          <Star className="w-3 h-3" />
                          Definir como Padrão
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleArchiveTemplate}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-neutral-200 dark:border-neutral-800 hover:border-amber-500 cursor-pointer"
                      >
                        {selectedTemplate.status === 'archived' ? (
                          <>
                            <ArchiveRestore className="w-3 h-3 text-emerald-500" />
                            Restaurar
                          </>
                        ) : (
                          <>
                            <Archive className="w-3 h-3 text-amber-500" />
                            Arquivar
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTplHistory((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                      >
                        <History className="w-3 h-3 text-[#C5A059]" />
                        Versões ({(selectedTemplate.versionHistory?.length || 0) + 1})
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Nome do Modelo</label>
                      <input
                        disabled={!canManageTemplates}
                        value={selectedTemplate.name}
                        onChange={(e) =>
                          updateTemplate(selectedTemplate.id, { name: e.target.value })
                        }
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Modalidade / Tipo</label>
                      <select
                        disabled={!canManageTemplates}
                        value={selectedTemplate.type}
                        onChange={(e) =>
                          updateTemplate(selectedTemplate.id, {
                            type: e.target.value as ContractType,
                          })
                        }
                        className={inputCls}
                      >
                        {TEMPLATE_MODALITY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Version Control Bar */}
                  {canManageTemplates && (
                    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-md bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800">
                      <span className="text-[11px] font-mono text-neutral-600 dark:text-neutral-300">
                        Versão atual: <strong>v{selectedTemplate.version}</strong>
                      </span>
                      <input
                        value={tplChangeNote}
                        onChange={(e) => setTplChangeNote(e.target.value)}
                        placeholder="Nota da nova versão (ex: atualização cláusula caução)..."
                        className="flex-1 min-w-[180px] px-2.5 py-1 text-xs rounded bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800"
                      />
                      <button
                        type="button"
                        onClick={handleBumpTemplateVersion}
                        className="px-2.5 py-1 text-[11px] font-semibold rounded bg-neutral-900 dark:bg-white text-white dark:text-black hover:opacity-90 cursor-pointer"
                      >
                        Publicar v{selectedTemplate.version + 1}
                      </button>
                    </div>
                  )}

                  {showTplHistory && (
                    <div className="p-3 rounded-md bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 space-y-2">
                      <p className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                        Histórico de versões (contratos assinados guardam a versão exata da assinatura)
                      </p>
                      {(selectedTemplate.versionHistory || []).length === 0 ? (
                        <p className="text-[11px] text-neutral-500">
                          Apenas a versão atual v{selectedTemplate.version} registada.
                        </p>
                      ) : (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto">
                          {[...(selectedTemplate.versionHistory || [])].reverse().map((vh) => (
                            <div
                              key={`${vh.version}-${vh.updatedAt}`}
                              className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800"
                            >
                              <span>
                                <strong className="font-mono text-[#C5A059]">v{vh.version}</strong> · {vh.note || 'Versão anterior'} ({vh.updatedBy})
                              </span>
                              <span className="text-neutral-400 font-mono">
                                {vh.updatedAt.slice(0, 16).replace('T', ' ')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className={labelCls}>Cláusulas e Texto do Contrato</label>
                    <textarea
                      rows={11}
                      disabled={!canManageTemplates}
                      value={selectedTemplate.body}
                      onChange={(e) =>
                        updateTemplate(selectedTemplate.id, { body: e.target.value })
                      }
                      className={`${inputCls} font-mono text-xs leading-relaxed`}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-medium text-neutral-500">
                      Variáveis dinâmicas preenchidas automaticamente (clique para inserir):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {TEMPLATE_VARS.map((v) => (
                        <button
                          key={v}
                          type="button"
                          disabled={!canManageTemplates}
                          onClick={() =>
                            updateTemplate(selectedTemplate.id, {
                              body: `${selectedTemplate.body} ${v}`,
                            })
                          }
                          className="px-2 py-0.5 text-[11px] font-mono rounded bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>

                  {canManageTemplates && !selectedTemplate.isBuiltIn && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeTemplate(selectedTemplate.id)}
                        className="inline-flex items-center gap-1 text-xs text-red-500 hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remover modelo personalizado
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Company Digital Signature */}
            <div className="lg:col-span-4 bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
                <PenTool className="w-4 h-4 text-[#C5A059]" />
                Assinatura Oficial da Empresa
              </h3>
              <p className="text-xs text-neutral-500">
                Desenhe a assinatura da gerência abaixo ou carregue uma imagem PNG/JPG para incluir automaticamente nos contratos impressos.
              </p>

              <div className="border border-neutral-300 dark:border-neutral-700 rounded-md bg-white overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={480}
                  height={160}
                  onMouseDown={startDraw}
                  onMouseMove={moveDraw}
                  onMouseUp={endDraw}
                  onMouseLeave={endDraw}
                  onTouchStart={startDraw}
                  onTouchMove={moveDraw}
                  onTouchEnd={endDraw}
                  className="w-full h-40 touch-none cursor-crosshair block"
                />
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={captureCanvasSignature}
                    className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
                  >
                    Aplicar Desenho
                  </button>
                  <button
                    type="button"
                    onClick={clearCanvas}
                    className="px-3 py-1.5 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 cursor-pointer"
                  >
                    Limpar Quadro
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-[#C5A059]" />
                    Carregar Imagem
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleImageUpload(e, 'signatureUrl')}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800">
                <p className="text-xs font-medium text-neutral-500 mb-2">
                  Assinatura Guardada Atual:
                </p>
                {form.signatureUrl && isSafeImageSrc(form.signatureUrl) ? (
                  <div className="p-3 bg-white border border-neutral-200 rounded-md flex items-center justify-between gap-3">
                    <img
                      src={form.signatureUrl}
                      alt="Assinatura da empresa"
                      className="max-h-20 object-contain"
                    />
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, signatureUrl: '' })}
                        className="text-xs text-red-600 hover:underline cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-500 italic">
                    Nenhuma assinatura configurada ainda.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: RENTAL RULES, DEPOSITS & PENALTIES */}
        {tab === 'rules' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Regras de Aluguer */}
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Regras de Aluguer
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Idade Mínima</label>
                  <input
                    type="number"
                    min={18}
                    disabled={!canEdit}
                    value={form.rentalRules.minDriverAge}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rentalRules: { ...form.rentalRules, minDriverAge: Number(e.target.value) },
                      })
                    }
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Anos Mín. Carta</label>
                  <input
                    type="number"
                    min={0}
                    disabled={!canEdit}
                    value={form.rentalRules.minLicenseYears}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rentalRules: {
                          ...form.rentalRules,
                          minLicenseYears: Number(e.target.value),
                        },
                      })
                    }
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Km Incluídos / Dia</label>
                  <input
                    type="number"
                    min={0}
                    disabled={!canEdit}
                    value={form.rentalRules.includedDailyKm}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rentalRules: {
                          ...form.rentalRules,
                          includedDailyKm: Number(e.target.value),
                        },
                      })
                    }
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Taxa Km Extra ({form.currency})</label>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    disabled={!canEdit}
                    value={form.rentalRules.extraKmRate}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        rentalRules: { ...form.rentalRules, extraKmRate: Number(e.target.value) },
                      })
                    }
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
              </div>
              <div>
                <label className={labelCls}>Política de Combustível</label>
                <input
                  disabled={!canEdit}
                  value={form.rentalRules.fuelPolicy}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rentalRules: { ...form.rentalRules, fuelPolicy: e.target.value },
                    })
                  }
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Tolerância na Entrega (Horas)</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={form.rentalRules.gracePeriodHours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rentalRules: {
                        ...form.rentalRules,
                        gracePeriodHours: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Condições Gerais Resumidas</label>
                <textarea
                  rows={3}
                  disabled={!canEdit}
                  value={form.rentalRules.termsSummary}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rentalRules: { ...form.rentalRules, termsSummary: e.target.value },
                    })
                  }
                  className={inputCls}
                />
              </div>
            </div>

            {/* Configuração de Cauções */}
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Configuração de Cauções
              </h3>
              <div>
                <label className={labelCls}>Caução Padrão Rent-a-Car ({form.currency})</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={form.depositConfig.defaultRentalDeposit}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      depositConfig: {
                        ...form.depositConfig,
                        defaultRentalDeposit: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Caução Padrão TVDE ({form.currency})</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={form.depositConfig.defaultTvdeDeposit}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      depositConfig: {
                        ...form.depositConfig,
                        defaultTvdeDeposit: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Prazo de Devolução (Dias Úteis)</label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={form.depositConfig.refundBusinessDays}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      depositConfig: {
                        ...form.depositConfig,
                        refundBusinessDays: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Métodos de Retenção Aceites</label>
                <textarea
                  rows={3}
                  disabled={!canEdit}
                  value={form.depositConfig.acceptedMethods}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      depositConfig: {
                        ...form.depositConfig,
                        acceptedMethods: e.target.value,
                      },
                    })
                  }
                  className={inputCls}
                />
              </div>
            </div>

            {/* Multas e Juros */}
            <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Multas e Juros de Mora
              </h3>
              <div>
                <label className={labelCls}>Taxa Anual de Juros de Mora (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  disabled={!canEdit}
                  value={form.penaltiesConfig.lateInterestAnnualPct}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      penaltiesConfig: {
                        ...form.penaltiesConfig,
                        lateInterestAnnualPct: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>
                  Taxa Administrativa de Identificação de Multas ({form.currency})
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  disabled={!canEdit}
                  value={form.penaltiesConfig.fineAdminFee}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      penaltiesConfig: {
                        ...form.penaltiesConfig,
                        fineAdminFee: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>Penalização por Atraso na Entrega (% / Hora)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  disabled={!canEdit}
                  value={form.penaltiesConfig.lateReturnHourlyPct}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      penaltiesConfig: {
                        ...form.penaltiesConfig,
                        lateReturnHourlyPct: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>
                  Taxa Administrativa de Portagens / Pedágios ({form.currency})
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  disabled={!canEdit}
                  value={form.penaltiesConfig.tollAdminFee}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      penaltiesConfig: {
                        ...form.penaltiesConfig,
                        tollAdminFee: Number(e.target.value),
                      },
                    })
                  }
                  className={`${inputCls} tabular-nums`}
                />
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
              <h4 className="text-xs font-semibold text-neutral-900 dark:text-white">
                Alertas Internos de Vencimento de Documentos (Pessoas e Empresas)
              </h4>
              <p className="text-xs text-neutral-500">
                Defina os prazos (em dias antes da validade, separados por vírgula) para disparar alertas internos de Documento de Identificação e Carta de Condução. Padrão: 30, 15, 7, 0.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className={labelCls}>Dias de Antecedência (ex: 30, 15, 7, 0)</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={(form.documentAlertDays?.length ? form.documentAlertDays : [30, 15, 7, 0]).join(', ')}
                    onChange={(e) => {
                      const parsed = e.target.value
                        .split(',')
                        .map((s) => Number(s.trim()))
                        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 365);
                      setForm({
                        ...form,
                        documentAlertDays: parsed.length > 0 ? Array.from(new Set(parsed)).sort((a, b) => b - a) : [30, 15, 7, 0],
                      });
                    }}
                    placeholder="30, 15, 7, 0"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div className="flex items-end pb-1 text-xs text-neutral-500">
                  Atualmente configurado para alertar a{' '}
                  <strong className="mx-1 text-neutral-900 dark:text-white">
                    {(form.documentAlertDays?.length ? form.documentAlertDays : [30, 15, 7, 0]).join(', ')}
                  </strong>{' '}
                  dias da validade (incluindo o dia do vencimento quando 0 está incluído).
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: BRANCHES / FILIAIS */}
        {tab === 'branches' && (
          <div className="bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
                  Filiais & Agências — {form.tradeName}
                </h3>
                <p className="text-xs text-neutral-500">
                  Vinculadas à empresa <span className="font-mono text-neutral-700 dark:text-neutral-300">{activeCompany.id}</span>. Permitem segmentar operações, permissões e filtros no topo do sistema.
                </p>
              </div>
              {canEdit && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addBranch}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-[#C5A059] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                    Nova Filial
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSave(undefined, undefined, 'Filiais guardadas na base de dados com sucesso.')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#C5A059] hover:bg-[#B48E46] text-black cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'A guardar...' : 'Guardar Filiais'}
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {form.branches.map((branch) => {
                const isArchived = branch.status === 'archived' || branch.active === false;
                const isSavedInCompany = activeCompany.branches.some((b) => b.id === branch.id);
                return (
                  <div
                    key={branch.id}
                    className={`p-4 rounded-md border space-y-3 ${
                      isArchived
                        ? 'border-neutral-200/70 dark:border-neutral-800/70 bg-neutral-50/70 dark:bg-neutral-950/40 opacity-80'
                        : 'border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800/80">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                          {branch.name || 'Nova Filial (por guardar)'}
                        </span>
                        {branch.code && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                            {branch.code}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                            isArchived
                              ? 'bg-neutral-200 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isArchived ? 'Arquivada' : 'Ativa'}
                        </span>
                        {!isSavedInCompany && (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium">
                            Alteração por guardar
                          </span>
                        )}
                      </div>
                      {canEdit && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => toggleArchiveBranch(branch)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-neutral-200 dark:border-neutral-700 hover:border-[#C5A059] cursor-pointer disabled:opacity-50"
                            title={isArchived ? 'Reativar filial' : 'Arquivar filial preservando histórico'}
                          >
                            {isArchived ? (
                              <>
                                <ArchiveRestore className="w-3.5 h-3.5 text-emerald-500" />
                                Reativar
                              </>
                            ) : (
                              <>
                                <Archive className="w-3.5 h-3.5 text-amber-500" />
                                Arquivar
                              </>
                            )}
                          </button>
                          {!isSavedInCompany && form.branches.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeBranchDraft(branch.id)}
                              className="p-1.5 text-red-500 hover:bg-red-500/10 rounded cursor-pointer"
                              title="Remover rascunho não guardado"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                      <div className="md:col-span-4">
                        <label className={labelCls}>Nome da Filial *</label>
                        <input
                          disabled={!canEdit}
                          value={branch.name}
                          onChange={(e) => updateBranch(branch.id, { name: e.target.value })}
                          placeholder="Ex.: Filial Porto Aeroporto"
                          className={inputCls}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className={labelCls}>Código</label>
                        <input
                          disabled={!canEdit}
                          value={branch.code || ''}
                          onChange={(e) => updateBranch(branch.id, { code: e.target.value.toUpperCase() })}
                          placeholder="Ex.: OPO-02"
                          className={`${inputCls} font-mono uppercase`}
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className={labelCls}>Cidade</label>
                        <input
                          disabled={!canEdit}
                          value={branch.city}
                          onChange={(e) => updateBranch(branch.id, { city: e.target.value })}
                          placeholder="Ex.: Porto"
                          className={inputCls}
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className={labelCls}>Estado</label>
                        <select
                          disabled={!canEdit}
                          value={isArchived ? 'archived' : 'active'}
                          onChange={(e) =>
                            updateBranch(branch.id, {
                              status: e.target.value === 'archived' ? 'archived' : 'active',
                            })
                          }
                          className={inputCls}
                        >
                          <option value="active">Ativa</option>
                          <option value="archived">Arquivada</option>
                        </select>
                      </div>

                      <div className="md:col-span-5">
                        <label className={labelCls}>Morada</label>
                        <input
                          disabled={!canEdit}
                          value={branch.address || ''}
                          onChange={(e) => updateBranch(branch.id, { address: e.target.value })}
                          placeholder="Ex.: Rua Exemplo, 120"
                          className={inputCls}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className={labelCls}>Código Postal</label>
                        <input
                          disabled={!canEdit}
                          value={branch.postalCode || ''}
                          onChange={(e) => updateBranch(branch.id, { postalCode: e.target.value })}
                          placeholder={isBrazil ? 'Ex.: 01310-100' : 'Ex.: 4700-000'}
                          className={inputCls}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className={labelCls}>Telefone</label>
                        <input
                          disabled={!canEdit}
                          value={branch.phone || ''}
                          onChange={(e) => updateBranch(branch.id, { phone: e.target.value })}
                          placeholder={isBrazil ? '+55 11 99999-0000' : '+351 253 000 000'}
                          className={inputCls}
                        />
                      </div>
                      <div className="md:col-span-3">
                        <label className={labelCls}>E-mail</label>
                        <input
                          type="email"
                          disabled={!canEdit}
                          value={branch.email || ''}
                          onChange={(e) => updateBranch(branch.id, { email: e.target.value })}
                          placeholder="Ex.: porto@safrentacar.pt"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </form>

      {/* Quick Add Bank Account Modal */}
      <Modal
        open={bankModalOpen}
        onClose={() => setBankModalOpen(false)}
        title={`Nova Conta Bancária — ${form.tradeName}`}
      >
        <form onSubmit={handleSaveQuickBank} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Nome da Conta *</label>
              <input
                required
                value={bankForm.name}
                onChange={(e) => setBankForm({ ...bankForm, name: e.target.value })}
                placeholder="Ex: Conta Principal Operacional"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Instituição Bancária *</label>
              <input
                required
                value={bankForm.bankName}
                onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                placeholder={isBrazil ? 'Ex: Itaú / Bradesco / Banco Inter' : 'Ex: Millennium BCP / Santander'}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>{isBrazil ? 'IBAN / Agência & Conta / PIX' : 'IBAN'}</label>
              <input
                value={bankForm.iban}
                onChange={(e) => setBankForm({ ...bankForm, iban: e.target.value })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>BIC / SWIFT</label>
              <input
                value={bankForm.bicSwift}
                onChange={(e) => setBankForm({ ...bankForm, bicSwift: e.target.value.toUpperCase() })}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Tipo</label>
              <select
                value={bankForm.accountType}
                onChange={(e) =>
                  setBankForm({ ...bankForm, accountType: e.target.value as BankAccountType })
                }
                className={inputCls}
              >
                <option value="checking">Conta à Ordem / Corrente</option>
                <option value="savings">Poupança / Reserva</option>
                <option value="cash">Caixa Física</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Saldo Inicial ({form.currency})</label>
              <input
                type="number"
                step="0.01"
                value={bankForm.initialBalance}
                onChange={(e) =>
                  setBankForm({ ...bankForm, initialBalance: Number(e.target.value) })
                }
                className={`${inputCls} tabular-nums`}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBankModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
            >
              Criar Conta
            </button>
          </div>
        </form>
      </Modal>

      {/* Import SAF-Approved Contract Text Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Importar Texto Contratual Aprovado pela SAF"
      >
        <form onSubmit={handleConfirmImportTemplate} className="space-y-4">
          <p className="text-xs text-neutral-500">
            Carregue um ficheiro de texto (.txt / .md) ou cole o texto contratual aprovado pela SAF Rent a Car. Pode usar variáveis como {'{{cliente}}'}, {'{{matricula}}'}, {'{{valor_locacao}}'} e {'{{caucao}}'} sem alterar código.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Nome do Modelo *</label>
              <input
                required
                value={importName}
                onChange={(e) => setImportName(e.target.value)}
                placeholder="Ex: Contrato TVDE Semanal 2026 (Aprovado)"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Modalidade *</label>
              <select
                value={importType}
                onChange={(e) => setImportType(e.target.value as ContractType)}
                className={inputCls}
              >
                {TEMPLATE_MODALITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>Carregar ficheiro de texto (.txt / .md)</label>
            <input
              type="file"
              accept=".txt,.md,.text"
              onChange={handleImportFileRead}
              className="block w-full text-xs text-neutral-600 dark:text-neutral-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-neutral-200 dark:file:border-neutral-700 file:text-xs file:font-medium file:bg-neutral-50 dark:file:bg-neutral-900 cursor-pointer"
            />
            {importFileName && (
              <p className="text-[11px] text-[#C5A059] mt-1">Ficheiro carregado: {importFileName}</p>
            )}
          </div>

          <div>
            <label className={labelCls}>Texto Contratual Aprovado *</label>
            <textarea
              required
              rows={9}
              value={importBody}
              onChange={(e) => setImportBody(e.target.value)}
              placeholder="Cole aqui as cláusulas aprovadas pela SAF Rent a Car..."
              className={`${inputCls} font-mono text-xs leading-relaxed`}
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={importSetDefault}
              onChange={(e) => setImportSetDefault(e.target.checked)}
              className="accent-[#C5A059]"
            />
            Definir este modelo importado como padrão da modalidade selecionada
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-md border border-neutral-200 dark:border-neutral-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#C5A059] text-black hover:bg-[#B48E46] cursor-pointer"
            >
              Importar Modelo
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
