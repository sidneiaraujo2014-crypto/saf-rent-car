import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  CreditCard,
  Eye,
  FileCheck,
  FileText,
  History,
  IdCard,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  ScanLine,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency, translations } from '../i18n/translations';
import {
  Client,
  ClientAttachment,
  ClientDrivingLicense,
  ClientEntityKind,
  ClientEventStatus,
  ClientEventType,
  ClientIdDocument,
  ClientStatus,
  ClientType,
} from '../types/erp';
import { ColumnDef, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { RecordAuditHistoryTab } from '../components/RecordAuditHistoryTab';
import { DriverFinancialHistoryTab } from '../components/DriverFinancialHistoryTab';
import { NationalitySelect, SmartIbanInput } from '../components/SmartIdentityInputs';
import { RgpdConsentBlock } from '../components/RgpdConsentBlock';
import { formatSaveError } from '../lib/firebase';
import {
  EMPTY_RGPD_CONSENT,
  mergeRgpdStampIntoNotes,
  parseRgpdConsentFromNotes,
  stripRgpdStampFromNotes,
  type RgpdConsentState,
} from '../lib/rgpdConsent';
import {
  compressImageToDataUrl,
  digitsOnly,
  findDuplicateClients,
  isSafeAttachmentSrc,
  isSafeImageSrc,
  validateCpfOrCnpj,
  validateIban,
  validatePortugueseNif,
} from '../lib/validators';

interface Props {
  initialFilter?: Record<string, string>;
  highlightId?: string;
}

type FormTab = 'general' | 'id_doc' | 'license' | 'attachments';
type DetailTab = 'financial' | 'driver_ledger' | 'rentals' | 'payments' | 'incidents' | 'fines' | 'documents' | 'audit';

interface ClientFormState {
  clientCode: string;
  entityKind: ClientEntityKind;
  name: string;
  type: ClientType;
  nif: string;
  cpfCnpj: string;
  nationality: string;
  birthDate: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  postalCode: string;
  profession: string;
  companyLabel: string;
  iban: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  photoUrl: string;
  creditLimit: number;
  status: ClientStatus;
  notes: string;
  idDocument: ClientIdDocument;
  drivingLicense: ClientDrivingLicense;
  attachments: ClientAttachment[];
}

const makeEmptyForm = (code: string, defaultCountry: 'PT' | 'BR'): ClientFormState => ({
  clientCode: code,
  entityKind: 'individual',
  name: '',
  type: 'client',
  nif: '',
  cpfCnpj: '',
  nationality: defaultCountry === 'BR' ? 'Brasileira' : 'Portuguesa',
  birthDate: '',
  email: '',
  phone: '',
  whatsapp: '',
  address: '',
  postalCode: '',
  profession: '',
  companyLabel: '',
  iban: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  photoUrl: '',
  creditLimit: 0,
  status: 'active',
  notes: '',
  idDocument: {
    docType: defaultCountry === 'BR' ? 'RG / CNH' : 'Cartão de Cidadão',
    number: '',
    issuingCountry: defaultCountry === 'BR' ? 'Brasil' : 'Portugal',
    issueDate: '',
    expiryDate: '',
    frontImageUrl: '',
    backImageUrl: '',
  },
  drivingLicense: {
    number: '',
    issuingCountry: defaultCountry === 'BR' ? 'Brasil' : 'Portugal',
    categories: 'B',
    issueDate: '',
    expiryDate: '',
    restrictions: '',
    frontImageUrl: '',
    backImageUrl: '',
  },
  attachments: [],
});

export const ClientsModule: React.FC<Props> = ({ initialFilter, highlightId }) => {
  const {
    clients,
    contracts,
    transactions,
    documents,
    vehicles,
    clientEvents,
    canWrite,
    saveClient,
    deleteClient,
    saveClientEvent,
    deleteClientEvent,
    getNextClientCode,
    getIdToken,
    language,
    activeCompany,
  } = useErp();
  const t = translations[language];
  const cur = activeCompany.currency || 'EUR';

  const [entityFilter, setEntityFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>(initialFilter?.status || 'all');

  const [modalOpen, setModalOpen] = useState(false);
  const [formTab, setFormTab] = useState<FormTab>('general');
  const [editing, setEditing] = useState<Client | null>(null);
  const [form, setForm] = useState<ClientFormState>(() =>
    makeEmptyForm(getNextClientCode(false), activeCompany.country)
  );
  const [rgpdConsent, setRgpdConsent] = useState<RgpdConsentState>({ ...EMPTY_RGPD_CONSENT });
  const [saving, setSaving] = useState(false);

  // OCR & Authorized Lookup states
  const [ocrLoading, setOcrLoading] = useState<'id_document' | 'driving_license' | null>(null);
  const [lookupLoading, setLookupLoading] = useState<'cnpj' | 'postal' | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; msg: string } | null>(null);

  // Detail 360º Modal
  const [detailClientId, setDetailClientId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('financial');
  const [eventFormOpen, setEventFormOpen] = useState<ClientEventType | null>(null);
  const [eventSaving, setEventSaving] = useState(false);
  const [eventForm, setEventForm] = useState({
    title: '',
    reference: '',
    vehicleId: '',
    date: new Date().toISOString().slice(0, 10),
    amount: 0,
    status: 'open' as ClientEventStatus,
    notes: '',
    autoPostFinance: false,
  });

  useEffect(() => {
    if (initialFilter?.status) setStatusFilter(initialFilter.status);
  }, [initialFilter]);

  const detailClient = useMemo(
    () => (detailClientId ? clients.find((c) => c.id === detailClientId) || null : null),
    [detailClientId, clients]
  );

  const filtered = useMemo(() => {
    return clients.filter((c) => {
      const ek = c.entityKind || 'individual';
      if (entityFilter !== 'all' && ek !== entityFilter) return false;
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      return true;
    });
  }, [clients, entityFilter, typeFilter, statusFilter]);

  // Live data validations
  const nifValidation = useMemo(() => validatePortugueseNif(form.nif), [form.nif]);
  const cpfCnpjValidation = useMemo(() => validateCpfOrCnpj(form.cpfCnpj), [form.cpfCnpj]);
  const ibanValidation = useMemo(() => validateIban(form.iban), [form.iban]);

  // Live duplicate detection
  const duplicateMatches = useMemo(
    () =>
      findDuplicateClients(
        {
          nif: form.nif,
          cpfCnpj: form.cpfCnpj,
          email: form.email,
          phone: form.phone,
          idDocNumber: form.idDocument.number,
          licenseNumber: form.drivingLicense.number,
        },
        clients,
        editing?.id
      ),
    [form, clients, editing?.id]
  );

  // KPI summary
  const summaryStats = useMemo(() => {
    const individuals = clients.filter((c) => (c.entityKind || 'individual') === 'individual').length;
    const companiesCount = clients.filter((c) => c.entityKind === 'company').length;
    const totalCreditLimit = clients.reduce((sum, c) => sum + (Number(c.creditLimit) || 0), 0);
    const openEvents = clientEvents.filter((e) => e.status === 'open' || e.status === 'disputed').length;
    return { individuals, companiesCount, totalCreditLimit, openEvents };
  }, [clients, clientEvents]);

  const openNew = () => {
    setEditing(null);
    setForm(makeEmptyForm(getNextClientCode(false), activeCompany.country));
    setRgpdConsent({ ...EMPTY_RGPD_CONSENT });
    setFormTab('general');
    setFeedback(null);
    setModalOpen(true);
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setRgpdConsent(parseRgpdConsentFromNotes(c.notes));
    setForm({
      clientCode: c.clientCode || getNextClientCode(c.type === 'driver'),
      entityKind: c.entityKind || 'individual',
      name: c.name,
      type: c.type,
      nif: c.nif || '',
      cpfCnpj: c.cpfCnpj || '',
      nationality: c.nationality || (activeCompany.country === 'BR' ? 'Brasileira' : 'Portuguesa'),
      birthDate: c.birthDate || '',
      email: c.email || '',
      phone: c.phone || '',
      whatsapp: c.whatsapp || '',
      address: c.address || '',
      postalCode: c.postalCode || '',
      profession: c.profession || '',
      companyLabel: c.companyLabel || '',
      iban: c.iban || '',
      emergencyContactName: c.emergencyContactName || '',
      emergencyContactPhone: c.emergencyContactPhone || '',
      photoUrl: c.photoUrl || '',
      creditLimit: Number(c.creditLimit) || 0,
      status: c.status,
      notes: stripRgpdStampFromNotes(c.notes),
      idDocument: {
        docType: c.idDocument?.docType || 'Cartão de Cidadão',
        number: c.idDocument?.number || '',
        issuingCountry: c.idDocument?.issuingCountry || (activeCompany.country === 'BR' ? 'Brasil' : 'Portugal'),
        issueDate: c.idDocument?.issueDate || '',
        expiryDate: c.idDocument?.expiryDate || '',
        frontImageUrl: c.idDocument?.frontImageUrl || '',
        backImageUrl: c.idDocument?.backImageUrl || '',
      },
      drivingLicense: {
        number: c.drivingLicense?.number || c.licenseNumber || '',
        issuingCountry: c.drivingLicense?.issuingCountry || (activeCompany.country === 'BR' ? 'Brasil' : 'Portugal'),
        categories: c.drivingLicense?.categories || 'B',
        issueDate: c.drivingLicense?.issueDate || '',
        expiryDate: c.drivingLicense?.expiryDate || c.licenseExpiry || '',
        restrictions: c.drivingLicense?.restrictions || '',
        frontImageUrl: c.drivingLicense?.frontImageUrl || '',
        backImageUrl: c.drivingLicense?.backImageUrl || '',
      },
      attachments: c.attachments || [],
    });
    setFormTab('general');
    setFeedback(null);
    setModalOpen(true);
  };

  const handleImageUpload = async (
    file: File | undefined,
    onLoaded: (dataUrl: string) => void,
    maxDim = 760
  ) => {
    if (!file) return;
    setFeedback(null);
    try {
      const { dataUrl } = await compressImageToDataUrl(file, maxDim, 0.72);
      onLoaded(dataUrl);
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao carregar imagem.',
      });
    }
  };

  const handleAttachmentUpload = async (file: File | undefined, customTitle?: string) => {
    if (!file) return;
    setFeedback(null);
    try {
      let dataUrl = '';
      if (file.type.startsWith('image/')) {
        const compressed = await compressImageToDataUrl(file, 820, 0.72);
        dataUrl = compressed.dataUrl;
      } else if (file.size <= 120_000) {
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Falha ao ler ficheiro.'));
          reader.readAsDataURL(file);
        });
      } else {
        throw new Error('Para anexos não-imagem, o limite é 120 KB. Para fotografias/scans use JPG, PNG ou WebP.');
      }

      const newAtt: ClientAttachment = {
        id: `att_${Date.now().toString(36)}`,
        title: (customTitle || file.name).slice(0, 100),
        fileType: file.type || 'application/octet-stream',
        uploadedAt: new Date().toISOString().slice(0, 10),
        dataUrl,
      };
      setForm((prev) => ({ ...prev, attachments: [...prev.attachments, newAtt].slice(0, 12) }));
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao anexar ficheiro.',
      });
    }
  };

  const runOcrExtraction = async (kind: 'id_document' | 'driving_license') => {
    const frontUrl =
      kind === 'id_document' ? form.idDocument.frontImageUrl : form.drivingLicense.frontImageUrl;
    const backUrl =
      kind === 'id_document' ? form.idDocument.backImageUrl : form.drivingLicense.backImageUrl;

    if (!frontUrl || !frontUrl.startsWith('data:image/')) {
      setFeedback({
        kind: 'err',
        msg: 'Carregue primeiro a imagem da frente do documento para executar a leitura OCR.',
      });
      return;
    }

    setOcrLoading(kind);
    setFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Volte a iniciar sessão.');

      const parseDataUrl = (url: string) => {
        const m = url.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
        if (!m) return null;
        return { mimeType: m[1].toLowerCase(), base64: m[2] };
      };
      const frontParsed = parseDataUrl(frontUrl);
      if (!frontParsed) throw new Error('Formato de imagem inválido para OCR.');
      const backParsed = backUrl ? parseDataUrl(backUrl) : null;

      const resp = await fetch('/api/ocr/extract', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          documentKind: kind,
          mimeType: frontParsed.mimeType,
          imageBase64: frontParsed.base64,
          ...(backParsed ? { backMimeType: backParsed.mimeType, backImageBase64: backParsed.base64 } : {}),
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        extracted?: Record<string, string>;
        error?: string;
        detail?: string;
      };
      if (!resp.ok || !json.ok || !json.extracted) {
        throw new Error(json.error || json.detail || 'Falha na leitura OCR.');
      }

      const ex = json.extracted;
      setForm((prev) => ({
        ...prev,
        name: ex.fullName || prev.name,
        nif: ex.taxId || prev.nif,
        cpfCnpj: ex.cpfCnpj || prev.cpfCnpj,
        nationality: ex.nationality || prev.nationality,
        birthDate: ex.birthDate || prev.birthDate,
        address: ex.address || prev.address,
        postalCode: ex.postalCode || prev.postalCode,
        idDocument: {
          ...prev.idDocument,
          docType: ex.idDocType || prev.idDocument.docType,
          number: ex.idDocNumber || prev.idDocument.number,
          issuingCountry: ex.idIssuingCountry || prev.idDocument.issuingCountry,
          issueDate: ex.idIssueDate || prev.idDocument.issueDate,
          expiryDate: ex.idExpiryDate || prev.idDocument.expiryDate,
        },
        drivingLicense: {
          ...prev.drivingLicense,
          number: ex.licenseNumber || prev.drivingLicense.number,
          issuingCountry: ex.licenseIssuingCountry || prev.drivingLicense.issuingCountry,
          categories: ex.licenseCategories || prev.drivingLicense.categories,
          issueDate: ex.licenseIssueDate || prev.drivingLicense.issueDate,
          expiryDate: ex.licenseExpiryDate || prev.drivingLicense.expiryDate,
          restrictions: ex.licenseRestrictions || prev.drivingLicense.restrictions,
        },
      }));
      setFeedback({
        kind: 'ok',
        msg: 'Leitura OCR concluída! Verifique os campos preenchidos automaticamente antes de guardar.',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro ao executar OCR.',
      });
    } finally {
      setOcrLoading(null);
    }
  };

  const runAuthorizedLookup = async (lookupType: 'br_cnpj' | 'br_cep' | 'pt_cp', queryStr: string) => {
    setLookupLoading(lookupType === 'br_cnpj' ? 'cnpj' : 'postal');
    setFeedback(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/lookup/authorized', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ type: lookupType, query: queryStr }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        source?: string;
        data?: Record<string, string>;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Não foi possível obter dados do serviço autorizado.');
      }
      const d = json.data;
      setForm((prev) => ({
        ...prev,
        entityKind: lookupType === 'br_cnpj' ? 'company' : prev.entityKind,
        name: d.name || prev.name,
        companyLabel: d.companyLabel || prev.companyLabel,
        address: d.address || prev.address,
        postalCode: d.postalCode || prev.postalCode,
        phone: d.phone || prev.phone,
        email: d.email || prev.email,
        profession: d.profession || prev.profession,
      }));
      setFeedback({
        kind: 'ok',
        msg: `Preenchimento automático concluído via ${json.source || 'serviço oficial'}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: err instanceof Error ? err.message : 'Erro na consulta externa.',
      });
    } finally {
      setLookupLoading(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await saveClient(
        {
          clientCode: form.clientCode,
          entityKind: form.entityKind,
          name: form.name,
          type: form.type,
          nif: form.nif,
          cpfCnpj: form.cpfCnpj,
          nationality: form.nationality,
          birthDate: form.birthDate,
          email: form.email,
          phone: form.phone,
          whatsapp: form.whatsapp,
          address: form.address,
          postalCode: form.postalCode,
          profession: form.profession,
          companyLabel: form.companyLabel,
          iban: form.iban,
          emergencyContactName: form.emergencyContactName,
          emergencyContactPhone: form.emergencyContactPhone,
          photoUrl: form.photoUrl,
          creditLimit: Number(form.creditLimit) || 0,
          licenseNumber: form.drivingLicense.number,
          licenseExpiry: form.drivingLicense.expiryDate,
          idDocument: form.idDocument,
          drivingLicense: form.drivingLicense,
          attachments: form.attachments,
          tvdeProfile: editing?.tvdeProfile,
          status: form.status,
          notes: mergeRgpdStampIntoNotes(
            form.notes,
            rgpdConsent,
            activeCompany,
            form.type === 'driver' ? 'Motorista TVDE' : form.type === 'both' ? 'Cliente & Motorista' : 'Cliente'
          ).slice(0, 1480),
        },
        editing?.id
      );
      setModalOpen(false);
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: formatSaveError(err, 'Não foi possível guardar a ficha do cliente na base de dados.'),
      });
    } finally {
      setSaving(false);
    }
  };

  // Detail 360º computed histories
  const detailData = useMemo(() => {
    if (!detailClient) return null;
    const clientTx = transactions.filter((tx) => tx.clientId === detailClient.id);
    const clientPayments = clientTx.filter((tx) => tx.status === 'paid');
    const clientContracts = contracts.filter((ct) => ct.clientId === detailClient.id);
    const clientIncidents = clientEvents.filter(
      (ev) => ev.clientId === detailClient.id && ev.eventType === 'incident'
    );
    const clientFines = clientEvents.filter(
      (ev) => ev.clientId === detailClient.id && ev.eventType === 'fine'
    );
    const clientFleetDocs = documents.filter(
      (docItem) => docItem.entityType === 'client' && docItem.entityId === detailClient.id
    );

    const totalBilled = clientTx
      .filter((tx) => tx.type === 'income' && tx.status !== 'cancelled')
      .reduce((s, tx) => s + tx.amount, 0);
    const totalPaid = clientPayments
      .filter((tx) => tx.type === 'income')
      .reduce((s, tx) => s + tx.amount, 0);
    const totalOpen = clientTx
      .filter((tx) => tx.type === 'income' && (tx.status === 'pending' || tx.status === 'overdue'))
      .reduce((s, tx) => s + tx.amount, 0);

    return {
      clientTx,
      clientPayments,
      clientContracts,
      clientIncidents,
      clientFines,
      clientFleetDocs,
      totalBilled,
      totalPaid,
      totalOpen,
    };
  }, [detailClient, transactions, contracts, clientEvents, documents]);

  const handleSaveClientEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailClient || !eventFormOpen || !eventForm.title.trim()) return;
    setEventSaving(true);
    try {
      const veh = vehicles.find((v) => v.id === eventForm.vehicleId);
      await saveClientEvent(
        {
          eventType: eventFormOpen,
          clientId: detailClient.id,
          clientName: detailClient.name,
          vehicleId: veh?.id || undefined,
          vehiclePlate: veh?.plate || undefined,
          date: eventForm.date,
          title: eventForm.title,
          reference: eventForm.reference,
          amount: Number(eventForm.amount) || 0,
          status: eventForm.status,
          notes: eventForm.notes,
        },
        undefined,
        eventForm.autoPostFinance
      );
      setEventFormOpen(null);
      setEventForm({
        title: '',
        reference: '',
        vehicleId: '',
        date: new Date().toISOString().slice(0, 10),
        amount: 0,
        status: 'open',
        notes: '',
        autoPostFinance: false,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        msg: formatSaveError(err, 'Não foi possível registar a ocorrência/multa na base de dados.'),
      });
    } finally {
      setEventSaving(false);
    }
  };

  const columns: ColumnDef<Client>[] = [
    {
      key: 'code',
      label: 'Código',
      exportValue: (c) => c.clientCode || '',
      render: (c) => (
        <span className="font-mono text-xs text-[#9A7732] dark:text-[#D4AF37] font-semibold">
          {c.clientCode || '—'}
        </span>
      ),
    },
    {
      key: 'name',
      label: 'Cliente / Empresa',
      exportValue: (c) => c.name,
      render: (c) => (
        <div className="flex items-center gap-2.5">
          {isSafeImageSrc(c.photoUrl) ? (
            <img
              src={c.photoUrl}
              alt={c.name}
              className="w-8 h-8 rounded-full object-cover border border-zinc-200 dark:border-zinc-800 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
              {c.entityKind === 'company' ? (
                <Building2 className="w-3.5 h-3.5" />
              ) : (
                <User className="w-3.5 h-3.5" />
              )}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-medium text-zinc-950 dark:text-white truncate">{c.name}</div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {c.entityKind === 'company' ? 'Pessoa Coletiva / Empresa' : 'Pessoa Singular'}
              {c.nationality ? ` · ${c.nationality}` : ''}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Perfil',
      exportValue: (c) => c.type,
      render: (c) => (
        <span className="text-xs text-zinc-700 dark:text-zinc-300">
          {c.type === 'client' ? 'Rent-a-Car' : c.type === 'driver' ? 'Motorista TVDE' : 'Cliente & TVDE'}
        </span>
      ),
    },
    {
      key: 'tax',
      label: 'NIF / CPF-CNPJ',
      exportValue: (c) => [c.nif, c.cpfCnpj].filter(Boolean).join(' / '),
      render: (c) => (
        <div className="font-mono text-xs">
          <div>{c.nif || '—'}</div>
          {c.cpfCnpj && <div className="text-[11px] text-zinc-500">{c.cpfCnpj}</div>}
        </div>
      ),
    },
    {
      key: 'contacts',
      label: 'Telefone / WhatsApp',
      exportValue: (c) => c.phone || c.whatsapp || '',
      render: (c) => (
        <div className="font-mono text-xs">
          <div>{c.phone || '—'}</div>
          {c.whatsapp && c.whatsapp !== c.phone && (
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400">WA: {c.whatsapp}</div>
          )}
        </div>
      ),
    },
    {
      key: 'license',
      label: 'Carta / Validade',
      exportValue: (c) =>
        `${c.drivingLicense?.number || c.licenseNumber || ''} ${c.drivingLicense?.expiryDate || c.licenseExpiry || ''}`.trim(),
      render: (c) => {
        const num = c.drivingLicense?.number || c.licenseNumber;
        const exp = c.drivingLicense?.expiryDate || c.licenseExpiry;
        const expired = exp ? exp < new Date().toISOString().slice(0, 10) : false;
        return (
          <div className="font-mono text-xs">
            <div>{num || '—'}</div>
            {exp && (
              <div className={`text-[11px] ${expired ? 'text-red-500 font-semibold' : 'text-zinc-500'}`}>
                Val.: {exp}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'creditLimit',
      label: 'Limite Crédito',
      align: 'right',
      sortValue: (c) => Number(c.creditLimit) || 0,
      exportValue: (c) => Number(c.creditLimit) || 0,
      render: (c) => (
        <span className="font-mono text-xs tabular-nums">
          {c.creditLimit ? formatCurrency(c.creditLimit, language, cur) : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Estado',
      exportValue: (c) => c.status,
      render: (c) => (
        <span
          className={`text-xs font-medium ${
            c.status === 'active'
              ? 'text-emerald-600 dark:text-emerald-400'
              : c.status === 'overdue'
                ? 'text-red-600 dark:text-red-400'
                : 'text-zinc-500'
          }`}
        >
          {c.status === 'active' ? t.statusActive : c.status === 'overdue' ? t.statusOverdue : t.statusBlocked}
        </span>
      ),
    },
  ];

  const primaryButton = canWrite ? (
    <button
      type="button"
      onClick={openNew}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 whitespace-nowrap cursor-pointer"
    >
      <Plus className="w-3.5 h-3.5" />
      <span>Novo Cliente PF / Empresa</span>
    </button>
  ) : null;

  const postalDigits = digitsOnly(form.postalCode);
  const canLookupPostal = postalDigits.length === 7 || postalDigits.length === 8;
  const canLookupCnpj = digitsOnly(form.cpfCnpj).length === 14;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
            {t.navClients}
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Cadastro completo de pessoas singulares e empresas com OCR de documentos, validação NIF/CPF/CNPJ/IBAN, deteção de duplicados e ficha 360º.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Total Registos</span>
            <span className="text-base font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {clients.length}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Singulares / Empresas</span>
            <span className="text-base font-bold font-mono tabular-nums text-zinc-950 dark:text-white">
              {summaryStats.individuals} / {summaryStats.companiesCount}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Limite Crédito Global</span>
            <span className="text-base font-bold font-mono tabular-nums text-[#9A7732] dark:text-[#D4AF37]">
              {formatCurrency(summaryStats.totalCreditLimit, language, cur)}
            </span>
          </div>
          <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">Sinistros/Multas Abertos</span>
            <span className="text-base font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
              {summaryStats.openEvents}
            </span>
          </div>
        </div>
      </div>

      <DataTable
        tableId="clients_v2"
        title={t.navClients}
        data={filtered}
        columns={columns}
        searchKeys={(c) =>
          `${c.clientCode || ''} ${c.name} ${c.nif || ''} ${c.cpfCnpj || ''} ${c.email || ''} ${c.phone || ''} ${c.whatsapp || ''} ${c.idDocument?.number || ''} ${c.drivingLicense?.number || c.licenseNumber || ''}`
        }
        highlightId={highlightId}
        primaryAction={primaryButton}
        emptyAction={primaryButton}
        filterBar={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="all">Natureza: Todas</option>
              <option value="individual">Pessoa Singular</option>
              <option value="company">Empresa / Pessoa Coletiva</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="all">Perfil: Todos</option>
              <option value="client">Cliente Rent-a-Car</option>
              <option value="driver">Motorista TVDE</option>
              <option value="both">Ambos</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#C6A15B]"
            >
              <option value="all">Estado: Todos</option>
              <option value="active">{t.statusActive}</option>
              <option value="overdue">{t.statusOverdue}</option>
              <option value="blocked">{t.statusBlocked}</option>
            </select>
          </div>
        }
        rowActions={(c) => (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setDetailClientId(c.id);
                setDetailTab('financial');
                setEventFormOpen(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#9A7732] dark:text-[#D4AF37] hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Abrir Ficha 360º"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>360º</span>
            </button>
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => openEdit(c)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title={t.edit}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteClient(c.id)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  title={t.delete}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}
      />

      {/* ==================== CREATE / EDIT CLIENT MODAL (4 TABS + OCR + LOOKUP) ==================== */}
      <Modal
        open={modalOpen}
        size="xl"
        title={editing ? `Editar Cliente · ${editing.clientCode || ''} ${editing.name}` : 'Novo Cadastro de Cliente (PF / Empresa)'}
        subtitle="Validação automática de NIF/CPF/CNPJ/IBAN, deteção de duplicados, OCR documental e preenchimento via serviços autorizados."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Live Duplicate Alert */}
          {duplicateMatches.length > 0 && (
            <div className="p-3 rounded-lg border border-amber-400/70 bg-amber-50/80 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">Possível registo duplicado detetado:</div>
                {duplicateMatches.map((m) => (
                  <div key={m.clientId}>
                    <strong>{m.clientName}</strong> {m.clientCode ? `(${m.clientCode})` : ''} — coincidência em:{' '}
                    <span className="underline">{m.matchedFields.join(', ')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Feedback banner */}
          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                feedback.kind === 'ok'
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              <span>{feedback.msg}</span>
              <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Sub-navigation tabs */}
          <div className="flex flex-wrap gap-1 border-b border-zinc-200 dark:border-zinc-800 pb-2">
            {(
              [
                { id: 'general', label: 'Dados Gerais & Contactos', icon: User },
                { id: 'id_doc', label: 'Doc. Identificação + OCR', icon: IdCard },
                { id: 'license', label: 'Carta de Condução + OCR', icon: CreditCard },
                { id: 'attachments', label: `Anexos (${form.attachments.length}) & Notas`, icon: Paperclip },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = formTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFormTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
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

          {/* TAB 1: DADOS GERAIS & CONTACTOS */}
          {formTab === 'general' && (
            <div className="space-y-4">
              {/* Top row: Photo + Natureza + Code + Perfil */}
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <div className="flex flex-col items-center gap-2 shrink-0">
                  <div className="w-20 h-20 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 overflow-hidden flex items-center justify-center">
                    {isSafeImageSrc(form.photoUrl) ? (
                      <img src={form.photoUrl} alt="Foto cliente" className="w-full h-full object-cover" />
                    ) : (
                      <Camera className="w-6 h-6 text-zinc-400" />
                    )}
                  </div>
                  <label className="text-[11px] font-medium text-[#9A7732] dark:text-[#D4AF37] hover:underline cursor-pointer">
                    <span>Carregar Foto</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) =>
                        handleImageUpload(
                          e.target.files?.[0],
                          (url) => setForm((p) => ({ ...p, photoUrl: url })),
                          400
                        )
                      }
                    />
                  </label>
                </div>

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Código Automático
                    </label>
                    <input
                      value={form.clientCode}
                      onChange={(e) => setForm({ ...form, clientCode: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Tipo de Entidade *
                    </label>
                    <select
                      value={form.entityKind}
                      onChange={(e) => setForm({ ...form, entityKind: e.target.value as ClientEntityKind })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    >
                      <option value="individual">Pessoa Singular</option>
                      <option value="company">Empresa / Pessoa Coletiva</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Perfil Operacional
                    </label>
                    <select
                      value={form.type}
                      onChange={(e) => setForm({ ...form, type: e.target.value as ClientType })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    >
                      <option value="client">Cliente Rent-a-Car</option>
                      <option value="driver">Motorista TVDE</option>
                      <option value="both">Cliente &amp; Motorista</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      {form.entityKind === 'company' ? 'Razão Social / Nome da Empresa *' : 'Nome Completo *'}
                    </label>
                    <input
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Estado</label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value as ClientStatus })}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    >
                      <option value="active">{t.statusActive}</option>
                      <option value="overdue">{t.statusOverdue}</option>
                      <option value="blocked">{t.statusBlocked}</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Fiscal Identifiers: NIF/NIPC + CPF/CNPJ + Lookup */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      NIF / NIPC (Portugal)
                    </label>
                    {form.nif && (
                      <span
                        className={`text-[11px] font-medium ${
                          nifValidation.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                        }`}
                      >
                        {nifValidation.valid ? 'NIF válido' : nifValidation.reason}
                      </span>
                    )}
                  </div>
                  <input
                    value={form.nif}
                    onChange={(e) => setForm({ ...form, nif: e.target.value })}
                    placeholder="Ex.: 515000000"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      CPF / CNPJ (Brasil)
                    </label>
                    {form.cpfCnpj && (
                      <span
                        className={`text-[11px] font-medium ${
                          cpfCnpjValidation.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                        }`}
                      >
                        {cpfCnpjValidation.valid
                          ? `${cpfCnpjValidation.kind} válido`
                          : cpfCnpjValidation.reason}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={form.cpfCnpj}
                      onChange={(e) => setForm({ ...form, cpfCnpj: e.target.value })}
                      placeholder="11 dígitos (CPF) ou 14 (CNPJ)"
                      className="flex-1 px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    />
                    <button
                      type="button"
                      disabled={!canLookupCnpj || lookupLoading !== null}
                      onClick={() => runAuthorizedLookup('br_cnpj', form.cpfCnpj)}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                      title="Consultar dados oficiais do CNPJ via BrasilAPI"
                    >
                      {lookupLoading === 'cnpj' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Consultar CNPJ</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Personal & Professional */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <NationalitySelect
                  label="Nacionalidade"
                  value={form.nationality}
                  onChange={(nationality) => setForm({ ...form, nationality })}
                />
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {form.entityKind === 'company' ? 'Data Constituição' : 'Data de Nascimento'}
                  </label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Profissão / Atividade
                  </label>
                  <input
                    value={form.profession}
                    onChange={(e) => setForm({ ...form, profession: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {form.entityKind === 'company' ? 'Nome Comercial' : 'Empresa'}
                  </label>
                  <input
                    value={form.companyLabel}
                    onChange={(e) => setForm({ ...form, companyLabel: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              {/* Address + Postal Code Authorized Lookup */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Código Postal (PT) / CEP (BR)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      value={form.postalCode}
                      onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                      placeholder="4710-000 ou 01001-000"
                      className="flex-1 min-w-0 px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                    />
                    <button
                      type="button"
                      disabled={!canLookupPostal || lookupLoading !== null}
                      onClick={() =>
                        runAuthorizedLookup(postalDigits.length === 7 ? 'pt_cp' : 'br_cep', form.postalCode)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:border-[#C6A15B] disabled:opacity-40 whitespace-nowrap cursor-pointer"
                      title="Preencher morada automaticamente (GeoAPI.pt / BrasilAPI)"
                    >
                      {lookupLoading === 'postal' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Morada</span>
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Morada Completa
                  </label>
                  <input
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              {/* Contacts: Phone, WhatsApp, Email */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Telefone</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+351 9XX XXX XXX"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">WhatsApp</label>
                  <input
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                    placeholder="+351 9XX XXX XXX"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              {/* Financial & Emergency Contact */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <SmartIbanInput
                    label="IBAN Inteligente"
                    value={form.iban}
                    onChange={(iban) => setForm({ ...form, iban })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Limite de Crédito ({cur})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.creditLimit}
                    onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Contacto Emergência (Nome)
                  </label>
                  <input
                    value={form.emergencyContactName}
                    onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Telefone de Emergência
                  </label>
                  <input
                    value={form.emergencyContactPhone}
                    onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              <RgpdConsentBlock
                value={rgpdConsent}
                onChange={setRgpdConsent}
                company={activeCompany}
                subjectLabel={
                  form.type === 'driver'
                    ? 'Motorista TVDE'
                    : form.type === 'both'
                      ? 'Cliente & Motorista'
                      : 'Cliente'
                }
                compact
              />
            </div>
          )}

          {/* TAB 2: DOCUMENTO DE IDENTIFICAÇÃO + OCR */}
          {formTab === 'id_doc' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-600 dark:text-zinc-300">
                  Carregue frente e verso do documento (CC, BI, Passaporte, Título Residência ou RG) e clique em{' '}
                  <strong>Ler Documento com OCR</strong> para preencher automaticamente.
                </div>
                <button
                  type="button"
                  disabled={ocrLoading !== null || !form.idDocument.frontImageUrl}
                  onClick={() => runOcrExtraction('id_document')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  {ocrLoading === 'id_document' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ScanLine className="w-3.5 h-3.5" />
                  )}
                  <span>Ler Documento com OCR</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Tipo de Documento
                  </label>
                  <select
                    value={form.idDocument.docType || 'Cartão de Cidadão'}
                    onChange={(e) =>
                      setForm({ ...form, idDocument: { ...form.idDocument, docType: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  >
                    <option value="Cartão de Cidadão">Cartão de Cidadão</option>
                    <option value="Bilhete de Identidade">Bilhete de Identidade</option>
                    <option value="Passaporte">Passaporte</option>
                    <option value="Título de Residência">Título de Residência</option>
                    <option value="RG / CNH">RG / CNH (Brasil)</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Número do Documento
                  </label>
                  <input
                    value={form.idDocument.number || ''}
                    onChange={(e) =>
                      setForm({ ...form, idDocument: { ...form.idDocument, number: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    País Emissor
                  </label>
                  <input
                    value={form.idDocument.issuingCountry || ''}
                    onChange={(e) =>
                      setForm({ ...form, idDocument: { ...form.idDocument, issuingCountry: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Data de Emissão
                  </label>
                  <input
                    type="date"
                    value={form.idDocument.issueDate || ''}
                    onChange={(e) =>
                      setForm({ ...form, idDocument: { ...form.idDocument, issueDate: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Data de Validade
                  </label>
                  <input
                    type="date"
                    value={form.idDocument.expiryDate || ''}
                    onChange={(e) =>
                      setForm({ ...form, idDocument: { ...form.idDocument, expiryDate: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(
                  [
                    { side: 'frontImageUrl', label: 'Imagem Frente (Documento ID)' },
                    { side: 'backImageUrl', label: 'Imagem Verso (Documento ID)' },
                  ] as const
                ).map(({ side, label }) => {
                  const val = form.idDocument[side];
                  return (
                    <div
                      key={side}
                      className="p-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
                        {val && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((p) => ({ ...p, idDocument: { ...p.idDocument, [side]: '' } }))
                            }
                            className="text-[11px] text-red-500 hover:underline cursor-pointer"
                          >
                            Remover
                          </button>
                        )}
                      </div>
                      {isSafeImageSrc(val) ? (
                        <img
                          src={val}
                          alt={label}
                          className="w-full h-36 object-contain rounded-lg bg-black/5 dark:bg-black/30"
                        />
                      ) : (
                        <label className="flex flex-col items-center justify-center h-36 cursor-pointer text-zinc-500 hover:text-[#C6A15B] transition-colors">
                          <Upload className="w-5 h-5 mb-1.5" />
                          <span className="text-xs">Clique para carregar (JPG/PNG/WebP)</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) =>
                              handleImageUpload(e.target.files?.[0], (url) =>
                                setForm((p) => ({ ...p, idDocument: { ...p.idDocument, [side]: url } }))
                              )
                            }
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: CARTA DE CONDUÇÃO + OCR */}
          {formTab === 'license' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-600 dark:text-zinc-300">
                  Carregue frente e verso da Carta de Condução / CNH e utilize o OCR para extrair número, categorias, datas e restrições.
                </div>
                <button
                  type="button"
                  disabled={ocrLoading !== null || !form.drivingLicense.frontImageUrl}
                  onClick={() => runOcrExtraction('driving_license')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  {ocrLoading === 'driving_license' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ScanLine className="w-3.5 h-3.5" />
                  )}
                  <span>Ler Carta com OCR</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Número da Carta
                  </label>
                  <input
                    value={form.drivingLicense.number || ''}
                    onChange={(e) =>
                      setForm({ ...form, drivingLicense: { ...form.drivingLicense, number: e.target.value } })
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    País Emissor
                  </label>
                  <input
                    value={form.drivingLicense.issuingCountry || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        drivingLicense: { ...form.drivingLicense, issuingCountry: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Categorias
                  </label>
                  <input
                    value={form.drivingLicense.categories || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        drivingLicense: { ...form.drivingLicense, categories: e.target.value },
                      })
                    }
                    placeholder="Ex.: AM, B1, B"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Data de Emissão
                  </label>
                  <input
                    type="date"
                    value={form.drivingLicense.issueDate || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        drivingLicense: { ...form.drivingLicense, issueDate: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Data de Validade
                  </label>
                  <input
                    type="date"
                    value={form.drivingLicense.expiryDate || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        drivingLicense: { ...form.drivingLicense, expiryDate: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Restrições / Códigos
                  </label>
                  <input
                    value={form.drivingLicense.restrictions || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        drivingLicense: { ...form.drivingLicense, restrictions: e.target.value },
                      })
                    }
                    placeholder="Ex.: 01.01 (Óculos), 997 (TVDE)"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(
                  [
                    { side: 'frontImageUrl', label: 'Fotografia Frente (Carta de Condução)' },
                    { side: 'backImageUrl', label: 'Fotografia Verso (Carta de Condução)' },
                  ] as const
                ).map(({ side, label }) => {
                  const val = form.drivingLicense[side];
                  return (
                    <div
                      key={side}
                      className="p-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50/50 dark:bg-zinc-900/50 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
                        {val && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                drivingLicense: { ...p.drivingLicense, [side]: '' },
                              }))
                            }
                            className="text-[11px] text-red-500 hover:underline cursor-pointer"
                          >
                            Remover
                          </button>
                        )}
                      </div>
                      {isSafeImageSrc(val) ? (
                        <img
                          src={val}
                          alt={label}
                          className="w-full h-36 object-contain rounded-lg bg-black/5 dark:bg-black/30"
                        />
                      ) : (
                        <label className="flex flex-col items-center justify-center h-36 cursor-pointer text-zinc-500 hover:text-[#C6A15B] transition-colors">
                          <Upload className="w-5 h-5 mb-1.5" />
                          <span className="text-xs">Clique para carregar (JPG/PNG/WebP)</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) =>
                              handleImageUpload(e.target.files?.[0], (url) =>
                                setForm((p) => ({
                                  ...p,
                                  drivingLicense: { ...p.drivingLicense, [side]: url },
                                }))
                              )
                            }
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: ANEXOS & OBSERVAÇÕES */}
          {formTab === 'attachments' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-zinc-900 dark:text-white">
                    Documentos Anexados ({form.attachments.length}/12)
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Comprovativos de morada, certidão permanente, comprovativo IBAN ou declarações.
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:border-[#C6A15B] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Anexar Ficheiro</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => handleAttachmentUpload(e.target.files?.[0])}
                  />
                </label>
              </div>

              {form.attachments.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-500 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
                  Ainda sem documentos anexados a este registo.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {form.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-[#C6A15B] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-zinc-900 dark:text-white truncate">
                            {att.title}
                          </div>
                          <div className="text-[11px] text-zinc-500">{att.uploadedAt}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            attachments: p.attachments.filter((a) => a.id !== att.id),
                          }))
                        }
                        className="p-1 text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Observações Internas
                </label>
                <textarea
                  rows={4}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Notas comerciais, preferências de viatura, condições especiais de faturação ou restrições..."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-950 dark:text-white focus:outline-none focus:border-[#C6A15B]"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-200 dark:border-zinc-800">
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

      {/* ==================== FICHA 360º DO CLIENTE ==================== */}
      <Modal
        open={Boolean(detailClient)}
        size="xl"
        title={detailClient ? `Ficha 360º · ${detailClient.name}` : 'Ficha 360º'}
        subtitle={
          detailClient
            ? `${detailClient.clientCode || 'Sem código'} · ${detailClient.entityKind === 'company' ? 'Empresa' : 'Pessoa Singular'} · NIF: ${detailClient.nif || '—'}${detailClient.cpfCnpj ? ` · CPF/CNPJ: ${detailClient.cpfCnpj}` : ''}`
            : undefined
        }
        onClose={() => {
          setDetailClientId(null);
          setEventFormOpen(null);
        }}
      >
        {detailClient && detailData && (
          <div className="space-y-5">
            {/* Top summary card */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-1 flex items-center gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60">
                {isSafeImageSrc(detailClient.photoUrl) ? (
                  <img
                    src={detailClient.photoUrl}
                    alt={detailClient.name}
                    className="w-12 h-12 rounded-full object-cover border border-zinc-200 dark:border-zinc-700"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center">
                    <User className="w-5 h-5 text-zinc-500" />
                  </div>
                )}
                <div className="min-w-0 text-xs">
                  <div className="font-semibold text-zinc-950 dark:text-white truncate">{detailClient.name}</div>
                  <div className="text-zinc-500 truncate">{detailClient.phone || detailClient.email || '—'}</div>
                  <div className="text-[11px] font-mono text-[#9A7732] dark:text-[#D4AF37]">
                    {detailClient.clientCode || '—'}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500">Total Faturado / Pago</div>
                <div className="text-sm font-bold font-mono tabular-nums text-zinc-950 dark:text-white mt-0.5">
                  {formatCurrency(detailData.totalBilled, language, cur)}
                </div>
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                  Recebido: {formatCurrency(detailData.totalPaid, language, cur)}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500">Em Aberto vs Limite Crédito</div>
                <div className="text-sm font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                  {formatCurrency(detailData.totalOpen, language, cur)}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono">
                  Limite: {formatCurrency(Number(detailClient.creditLimit) || 0, language, cur)}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500">Alugueres · Sinistros · Multas</div>
                <div className="text-sm font-bold font-mono tabular-nums text-zinc-950 dark:text-white mt-0.5">
                  {detailData.clientContracts.length} · {detailData.clientIncidents.length} ·{' '}
                  {detailData.clientFines.length}
                </div>
                <div className="text-[11px] text-zinc-500">
                  IBAN: {detailClient.iban ? `${detailClient.iban.slice(0, 12)}…` : '—'}
                </div>
              </div>
            </div>

            {/* 6 History Sub-tabs */}
            <div className="flex flex-wrap gap-1 border-b border-zinc-200 dark:border-zinc-800 pb-2">
              {(
                [
                  { id: 'financial', label: `Financeiro (${detailData.clientTx.length})` },
                  ...((detailClient.type === 'driver' || detailClient.type === 'both')
                    ? [{ id: 'driver_ledger' as const, label: 'Receitas e Despesas' }]
                    : []),
                  { id: 'rentals', label: `Alugueres (${detailData.clientContracts.length})` },
                  { id: 'payments', label: `Pagamentos (${detailData.clientPayments.length})` },
                  { id: 'incidents', label: `Sinistros (${detailData.clientIncidents.length})` },
                  { id: 'fines', label: `Multas (${detailData.clientFines.length})` },
                  {
                    id: 'documents',
                    label: `Documentos (${(detailClient.attachments?.length || 0) + detailData.clientFleetDocs.length})`,
                  },
                  { id: 'audit', label: 'Histórico de alterações' },
                ] as Array<{ id: DetailTab; label: string }>
              ).map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => {
                    setDetailTab(tb.id);
                    setEventFormOpen(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                    detailTab === tb.id
                      ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            {/* Tab: Histórico Financeiro */}
            {detailTab === 'financial' && (
              <div className="overflow-x-auto">
                {detailData.clientTx.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">Sem movimentos financeiros associados a este cliente.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 text-left">
                        <th className="py-2 pr-3">Ref.</th>
                        <th className="py-2 pr-3">Data</th>
                        <th className="py-2 pr-3">Descrição</th>
                        <th className="py-2 pr-3">Estado</th>
                        <th className="py-2 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {detailData.clientTx.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-2 pr-3 font-mono">{tx.reference}</td>
                          <td className="py-2 pr-3 font-mono">{tx.date}</td>
                          <td className="py-2 pr-3">{tx.description}</td>
                          <td className="py-2 pr-3 capitalize">{tx.status}</td>
                          <td
                            className={`py-2 text-right font-mono font-semibold ${
                              tx.type === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : '-'}
                            {formatCurrency(tx.amount, language, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* Tab: Histórico de Alugueres */}
            {detailTab === 'rentals' && (
              <div className="overflow-x-auto">
                {detailData.clientContracts.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">Sem contratos de aluguer registados para este cliente.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 text-left">
                        <th className="py-2 pr-3">Contrato</th>
                        <th className="py-2 pr-3">Viatura</th>
                        <th className="py-2 pr-3">Período</th>
                        <th className="py-2 pr-3">Caução</th>
                        <th className="py-2 pr-3">Estado</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {detailData.clientContracts.map((ct) => (
                        <tr key={ct.id}>
                          <td className="py-2 pr-3 font-mono font-semibold">{ct.contractNumber}</td>
                          <td className="py-2 pr-3 font-mono text-[#9A7732] dark:text-[#D4AF37]">{ct.vehiclePlate}</td>
                          <td className="py-2 pr-3 font-mono">
                            {ct.startDate} → {ct.endDate}
                          </td>
                          <td className="py-2 pr-3 font-mono">{formatCurrency(ct.depositAmount, language, cur)}</td>
                          <td className="py-2 pr-3 capitalize">{ct.status}</td>
                          <td className="py-2 text-right font-mono font-semibold">
                            {formatCurrency(ct.totalValue, language, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* Tab: Histórico de Pagamentos */}
            {detailTab === 'payments' && (
              <div className="overflow-x-auto">
                {detailData.clientPayments.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-6 text-center">Sem pagamentos liquidados registados.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 text-left">
                        <th className="py-2 pr-3">Data Pagamento</th>
                        <th className="py-2 pr-3">Ref.</th>
                        <th className="py-2 pr-3">Método</th>
                        <th className="py-2 pr-3">Descrição</th>
                        <th className="py-2 text-right">Montante</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {detailData.clientPayments.map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-2 pr-3 font-mono">{tx.paidDate || tx.date}</td>
                          <td className="py-2 pr-3 font-mono">{tx.reference}</td>
                          <td className="py-2 pr-3 uppercase">{tx.paymentMethod.replace('_', ' ')}</td>
                          <td className="py-2 pr-3">{tx.description}</td>
                          <td className="py-2 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            {formatCurrency(tx.amount, language, cur)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {/* Tab: Sinistros OR Multas */}
            {(detailTab === 'incidents' || detailTab === 'fines') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-white">
                    <ShieldAlert className="w-4 h-4 text-[#C6A15B]" />
                    <span>{detailTab === 'incidents' ? 'Histórico de Sinistros' : 'Histórico de Multas'}</span>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setEventFormOpen(detailTab === 'incidents' ? 'incident' : 'fine')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{detailTab === 'incidents' ? 'Registar Sinistro' : 'Registar Multa'}</span>
                    </button>
                  )}
                </div>

                {eventFormOpen && (
                  <form
                    onSubmit={handleSaveClientEvent}
                    className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium mb-1">
                          {eventFormOpen === 'incident' ? 'Descrição do Sinistro *' : 'Infração / Multa *'}
                        </label>
                        <input
                          required
                          value={eventForm.title}
                          onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                          placeholder={
                            eventFormOpen === 'incident'
                              ? 'Ex.: Colisão ligeira para-choques traseiro'
                              : 'Ex.: Excesso de velocidade A3 / Portagem SCUT'
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Data *</label>
                        <input
                          type="date"
                          required
                          value={eventForm.date}
                          onChange={(e) => setEventForm({ ...eventForm, date: e.target.value })}
                          className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-medium mb-1">Viatura</label>
                        <select
                          value={eventForm.vehicleId}
                          onChange={(e) => setEventForm({ ...eventForm, vehicleId: e.target.value })}
                          className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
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
                        <label className="block text-xs font-medium mb-1">Nº Processo / Auto</label>
                        <input
                          value={eventForm.reference}
                          onChange={(e) => setEventForm({ ...eventForm, reference: e.target.value })}
                          className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Valor ({cur})</label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={eventForm.amount}
                          onChange={(e) => setEventForm({ ...eventForm, amount: Number(e.target.value) })}
                          className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Estado</label>
                        <select
                          value={eventForm.status}
                          onChange={(e) => setEventForm({ ...eventForm, status: e.target.value as ClientEventStatus })}
                          className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
                        >
                          <option value="open">Em Aberto</option>
                          <option value="disputed">Contestado</option>
                          <option value="paid">Pago</option>
                          <option value="resolved">Resolvido</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={eventForm.autoPostFinance}
                          onChange={(e) => setEventForm({ ...eventForm, autoPostFinance: e.target.checked })}
                          className="accent-[#C6A15B]"
                        />
                        <span>Lançar automaticamente cobrança/franquia em Finanças</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEventFormOpen(null)}
                          className="px-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={eventSaving}
                          className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
                        >
                          {eventSaving ? 'A guardar...' : 'Guardar'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {(() => {
                  const list = detailTab === 'incidents' ? detailData.clientIncidents : detailData.clientFines;
                  if (list.length === 0) {
                    return (
                      <p className="text-xs text-zinc-500 py-6 text-center">
                        Sem {detailTab === 'incidents' ? 'sinistros' : 'multas'} registados para este cliente.
                      </p>
                    );
                  }
                  return (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 text-left">
                          <th className="py-2 pr-3">Data</th>
                          <th className="py-2 pr-3">Descrição</th>
                          <th className="py-2 pr-3">Matrícula</th>
                          <th className="py-2 pr-3">Processo</th>
                          <th className="py-2 pr-3">Estado</th>
                          <th className="py-2 text-right">Valor</th>
                          {canWrite && <th className="py-2 w-8" />}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                        {list.map((ev) => (
                          <tr key={ev.id}>
                            <td className="py-2 pr-3 font-mono">{ev.date}</td>
                            <td className="py-2 pr-3 font-medium">{ev.title}</td>
                            <td className="py-2 pr-3 font-mono text-[#9A7732] dark:text-[#D4AF37]">
                              {ev.vehiclePlate || '—'}
                            </td>
                            <td className="py-2 pr-3 font-mono">{ev.reference || '—'}</td>
                            <td className="py-2 pr-3 capitalize">{ev.status}</td>
                            <td className="py-2 text-right font-mono font-semibold">
                              {formatCurrency(ev.amount, language, cur)}
                            </td>
                            {canWrite && (
                              <td className="py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => deleteClientEvent(ev.id)}
                                  className="p-1 text-zinc-400 hover:text-red-500 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })()}
              </div>
            )}

            {/* Tab: Documentos & Anexos */}
            {detailTab === 'documents' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-white">
                      <IdCard className="w-4 h-4 text-[#C6A15B]" />
                      <span>Documento de Identificação</span>
                    </div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-300 space-y-0.5">
                      <div>Tipo: {detailClient.idDocument?.docType || '—'}</div>
                      <div>Número: <span className="font-mono">{detailClient.idDocument?.number || '—'}</span></div>
                      <div>País: {detailClient.idDocument?.issuingCountry || '—'}</div>
                      <div>
                        Emissão: {detailClient.idDocument?.issueDate || '—'} · Validade:{' '}
                        {detailClient.idDocument?.expiryDate || '—'}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {isSafeImageSrc(detailClient.idDocument?.frontImageUrl) && (
                        <img
                          src={detailClient.idDocument?.frontImageUrl}
                          alt="ID Frente"
                          className="h-24 w-full object-cover rounded-lg border border-zinc-200 dark:border-zinc-800"
                        />
                      )}
                      {isSafeImageSrc(detailClient.idDocument?.backImageUrl) && (
                        <img
                          src={detailClient.idDocument?.backImageUrl}
                          alt="ID Verso"
                          className="h-24 w-full object-cover rounded-lg border border-zinc-200 dark:border-zinc-800"
                        />
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-white">
                      <CreditCard className="w-4 h-4 text-[#C6A15B]" />
                      <span>Carta de Condução</span>
                    </div>
                    <div className="text-xs text-zinc-600 dark:text-zinc-300 space-y-0.5">
                      <div>
                        Número:{' '}
                        <span className="font-mono">
                          {detailClient.drivingLicense?.number || detailClient.licenseNumber || '—'}
                        </span>
                      </div>
                      <div>
                        Categorias: {detailClient.drivingLicense?.categories || '—'} · País:{' '}
                        {detailClient.drivingLicense?.issuingCountry || '—'}
                      </div>
                      <div>
                        Emissão: {detailClient.drivingLicense?.issueDate || '—'} · Validade:{' '}
                        {detailClient.drivingLicense?.expiryDate || detailClient.licenseExpiry || '—'}
                      </div>
                      {detailClient.drivingLicense?.restrictions && (
                        <div>Restrições: {detailClient.drivingLicense.restrictions}</div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {isSafeImageSrc(detailClient.drivingLicense?.frontImageUrl) && (
                        <img
                          src={detailClient.drivingLicense?.frontImageUrl}
                          alt="Carta Frente"
                          className="h-24 w-full object-cover rounded-lg border border-zinc-200 dark:border-zinc-800"
                        />
                      )}
                      {isSafeImageSrc(detailClient.drivingLicense?.backImageUrl) && (
                        <img
                          src={detailClient.drivingLicense?.backImageUrl}
                          alt="Carta Verso"
                          className="h-24 w-full object-cover rounded-lg border border-zinc-200 dark:border-zinc-800"
                        />
                      )}
                    </div>
                  </div>
                </div>

                {(detailClient.attachments?.length || 0) > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5">
                      <FileCheck className="w-4 h-4 text-[#C6A15B]" />
                      <span>Anexos do Cliente</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {detailClient.attachments!.map((att) => (
                        <div
                          key={att.id}
                          className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs"
                        >
                          <span className="truncate font-medium">{att.title}</span>
                          {isSafeAttachmentSrc(att.dataUrl) ? (
                            <a
                              href={att.dataUrl}
                              download={att.title}
                              className="text-[#9A7732] dark:text-[#D4AF37] hover:underline shrink-0 ml-2"
                            >
                              Descarregar
                            </a>
                          ) : (
                            <span className="text-zinc-400 shrink-0 ml-2">Formato bloqueado</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detailData.clientFleetDocs.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-white flex items-center gap-1.5">
                      <History className="w-4 h-4 text-[#C6A15B]" />
                      <span>Documentação de Conformidade Associada</span>
                    </div>
                    <div className="space-y-1.5">
                      {detailData.clientFleetDocs.map((d) => (
                        <div
                          key={d.id}
                          className="p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs"
                        >
                          <span>
                            <strong>{d.title}</strong> {d.documentNumber ? `(${d.documentNumber})` : ''}
                          </span>
                          <span className="font-mono text-zinc-500">Val.: {d.expiryDate}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Todos os dados sincronizados em tempo real com Contratos, Finanças e Documentação.</span>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailClient;
                        setDetailClientId(null);
                        openEdit(target);
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 cursor-pointer"
                    >
                      Editar Ficha Completa
                    </button>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'driver_ledger' && (
              <DriverFinancialHistoryTab
                driverId={detailClient.id}
                driverName={detailClient.name}
              />
            )}

            {detailTab === 'audit' && (
              <RecordAuditHistoryTab
                module={['clients', 'parties']}
                recordId={detailClient.id}
                recordLabel={detailClient.name}
                legacyMeta={{
                  updatedByName: detailClient.updatedByName,
                  updatedBy: detailClient.updatedBy,
                  updatedAt: detailClient.updatedAt,
                  createdAt: detailClient.createdAt,
                }}
              />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
