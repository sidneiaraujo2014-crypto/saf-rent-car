import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Building2,
  Car,
  CheckCircle2,
  CheckSquare,
  ClipboardPaste,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import type {
  ContractStatus,
  PartyEntityType,
  PartyProfileType,
  VehicleFuelType,
  VehicleStatus,
} from '../types/erp';
import {
  analyzeSmartIban,
  convertPortugueseNibToIban,
  digitsOnly,
  formatIbanDisplay,
  normalizeNationality,
} from '../lib/validators';
import { formatPortuguesePlate, normalizePlateKey } from '../lib/checkViaturaEngine';

type SialovEntityKind = 'client' | 'supplier' | 'driver' | 'vehicle' | 'contract';
type TargetMode = 'auto' | SialovEntityKind;

interface ParsedSialovRow {
  rowId: string;
  sourceLabel: string;
  entityKind: SialovEntityKind;
  selected: boolean;
  isDuplicate: boolean;
  duplicateReason?: string;
  // Common display
  primaryLabel: string;
  secondaryLabel: string;
  detailLabel: string;
  // Normalized party fields
  name?: string;
  taxId?: string;
  entityType?: PartyEntityType;
  email?: string;
  phone?: string;
  addressStreet?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  iban?: string;
  ibanBank?: string;
  nationality?: string;
  licenseNumber?: string;
  tvdeCertNumber?: string;
  notes?: string;
  // Normalized vehicle fields
  plate?: string;
  brand?: string;
  model?: string;
  version?: string;
  year?: number;
  vin?: string;
  color?: string;
  fuelType?: VehicleFuelType;
  currentKm?: number;
  dailyRate?: number;
  weeklyRate?: number;
  monthlyRate?: number;
  insuranceProvider?: string;
  insurancePolicyNumber?: string;
  insuranceExpiry?: string;
  inspectionExpiry?: string;
  // Normalized contract fields
  contractNumber?: string;
  clientName?: string;
  clientTaxId?: string;
  startDate?: string;
  endDate?: string;
  rateAmount?: number;
  totalValue?: number;
  depositAmount?: number;
  contractStatus?: ContractStatus;
}

function normalizeHeaderKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeDateToIso(val: unknown): string | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number' && val > 20000 && val < 70000) {
    // Excel serial date
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str) return undefined;
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const ptMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (ptMatch) {
    const year = ptMatch[3].length === 2 ? `20${ptMatch[3]}` : ptMatch[3];
    return `${year}-${ptMatch[2].padStart(2, '0')}-${ptMatch[1].padStart(2, '0')}`;
  }
  return undefined;
}

function parseNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const raw = String(val ?? '').trim();
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[€$£\s]/g, '')
    .replace(/\.(?=\d{3}(?:[,.]|$))/g, '')
    .replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function pickField(record: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = record[alias];
    if (val !== undefined && val.trim() !== '') return val.trim();
  }
  for (const [k, v] of Object.entries(record)) {
    if (!v || !v.trim()) continue;
    if (aliases.some((a) => k === a || k.includes(a))) {
      return v.trim();
    }
  }
  return '';
}

function detectEntityKind(
  headers: string[],
  sourceLabel: string,
  override: TargetMode
): SialovEntityKind {
  if (override !== 'auto') return override;
  const joinedHeaders = headers.join(' ');
  const label = normalizeHeaderKey(sourceLabel);

  if (
    label.includes('viatur') ||
    label.includes('veicul') ||
    label.includes('frota') ||
    label.includes('vehicle') ||
    label.includes('fleet')
  ) {
    return 'vehicle';
  }
  if (label.includes('fornec') || label.includes('supplier') || label.includes('credor')) {
    return 'supplier';
  }
  if (label.includes('motorist') || label.includes('driver') || label.includes('tvde')) {
    return 'driver';
  }
  if (label.includes('contrat') || label.includes('reserv') || label.includes('aluguer')) {
    return 'contract';
  }
  if (label.includes('client') || label.includes('entidad') || label.includes('terceir')) {
    return 'client';
  }

  const hasPlate = /matricul|plate|chassi|vin|cilindrad|combustiv/.test(joinedHeaders);
  const hasContract = /n_contrato|numero_contrato|contrato|data_inicio|data_fim|caucao/.test(joinedHeaders);
  const hasSupplier = /fornecedor|categoria_fornecedor|prazo_pagamento|fornec/.test(joinedHeaders);
  const hasDriver = /cmtvde|certificado_tvde|motorista|uber|bolt/.test(joinedHeaders);

  if (hasContract && (hasPlate || /cliente|locatario/.test(joinedHeaders))) return 'contract';
  if (hasPlate && /marca|modelo|ano|vin|chassi|combustiv|km/.test(joinedHeaders)) return 'vehicle';
  if (hasSupplier) return 'supplier';
  if (hasDriver) return 'driver';
  return 'client';
}

function inferFuelType(raw: string): VehicleFuelType {
  const s = normalizeHeaderKey(raw);
  if (s.includes('eletric') || s.includes('electric') || s === 'ev') return 'electric';
  if (s.includes('plug') || s.includes('phev')) return 'plugin_hybrid';
  if (s.includes('hibrid') || s.includes('hybrid')) return 'hybrid';
  if (s.includes('gpl') || s.includes('lpg')) return 'lpg';
  if (s.includes('gasol') || s.includes('petrol') || s.includes('benzin')) return 'petrol';
  return 'diesel';
}

function inferEntityType(name: string, taxId: string, rawType?: string): PartyEntityType {
  const t = normalizeHeaderKey(rawType || '');
  if (t.includes('empres') || t.includes('coletiv') || t.includes('company') || t.includes('juridic')) {
    return 'company';
  }
  if (t.includes('singul') || t.includes('individ') || t.includes('fisic') || t.includes('partic')) {
    return 'individual';
  }
  const digits = digitsOnly(taxId);
  if (digits.length === 9 && ['5', '6', '9'].includes(digits[0])) return 'company';
  if (/\b(lda|unipessoal|s\.a\.|sa|sociedade|rent a car|automoveis|oficina|seguros)\b/i.test(name)) {
    return 'company';
  }
  return 'individual';
}

function normalizeSmartIbanValue(raw: string): { iban?: string; bank?: string } {
  const cleaned = raw.trim();
  if (!cleaned) return {};
  const digits = digitsOnly(cleaned);
  let candidate = cleaned;
  if (digits.length === 21 && !cleaned.toUpperCase().startsWith('PT')) {
    const converted = convertPortugueseNibToIban(digits);
    if (converted) candidate = converted;
  }
  const analysis = analyzeSmartIban(candidate);
  return {
    iban: formatIbanDisplay(analysis.clean || candidate),
    bank: analysis.bankName,
  };
}

function parseDelimitedText(text: string): string[][] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const sample = lines[0];
  const tabCount = (sample.match(/\t/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;
  const delimiter = tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
    ? '\t'
    : semiCount >= commaCount && semiCount > 0
      ? ';'
      : ',';

  return lines.map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  });
}

function parseHtmlTables(html: string): Array<{ label: string; rows: string[][] }> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const tables = Array.from(doc.querySelectorAll('table'));
  const results: Array<{ label: string; rows: string[][] }> = [];
  tables.forEach((table, idx) => {
    const trs = Array.from(table.querySelectorAll('tr'));
    const matrix: string[][] = [];
    trs.forEach((tr) => {
      const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
        (cell.textContent || '').replace(/\s+/g, ' ').trim()
      );
      if (cells.some((c) => c.length > 0)) matrix.push(cells);
    });
    if (matrix.length >= 2) {
      results.push({ label: `Tabela HTML ${idx + 1}`, rows: matrix });
    }
  });
  return results;
}

function matrixToRecords(matrix: string[][]): { headers: string[]; records: Record<string, string>[] } {
  if (matrix.length < 2) return { headers: [], records: [] };
  // Find first row with >= 2 non-empty cells as header
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 6); i++) {
    const nonEmpty = matrix[i].filter((c) => String(c || '').trim().length > 0).length;
    if (nonEmpty >= 2) {
      headerRowIdx = i;
      break;
    }
  }
  const rawHeaders = matrix[headerRowIdx].map((h, idx) => {
    const normalized = normalizeHeaderKey(String(h || ''));
    return normalized || `col_${idx + 1}`;
  });
  const records: Record<string, string>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every((c) => !String(c || '').trim())) continue;
    const obj: Record<string, string> = {};
    rawHeaders.forEach((h, idx) => {
      obj[h] = String(row[idx] ?? '').trim();
    });
    records.push(obj);
  }
  return { headers: rawHeaders, records };
}

const ENTITY_META: Record<
  SialovEntityKind,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  client: {
    label: 'Cliente',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
    icon: Users,
  },
  supplier: {
    label: 'Fornecedor',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800',
    icon: Building2,
  },
  driver: {
    label: 'Motorista TVDE',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    icon: Users,
  },
  vehicle: {
    label: 'Viatura',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    icon: Car,
  },
  contract: {
    label: 'Contrato',
    badgeClass: 'bg-zinc-100 text-zinc-700 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700',
    icon: FileText,
  },
};

export const SialovBackupMigrationPanel: React.FC = () => {
  const {
    activeCompany,
    parties,
    clients,
    suppliers,
    vehicles,
    contracts,
    saveParty,
    saveVehicle,
    saveContract,
    hasPermission,
    isAdmin,
  } = useErp();

  const canImport = isAdmin || hasPermission('security_backup', 'edit') || hasPermission('parties', 'create');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [targetMode, setTargetMode] = useState<TargetMode>('auto');
  const [pasteText, setPasteText] = useState('');
  const [rows, setRows] = useState<ParsedSialovRow[]>([]);
  const [filterKind, setFilterKind] = useState<'all' | SialovEntityKind>('all');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Lookup sets for instant duplicate detection against live SAF ERP data
  const existingLookups = useMemo(() => {
    const nifSet = new Set<string>();
    const emailSet = new Set<string>();
    const nameSet = new Set<string>();
    const plateSet = new Set<string>();
    const vinSet = new Set<string>();
    const contractNumSet = new Set<string>();

    parties.forEach((p) => {
      const nif = digitsOnly(p.taxId || '');
      if (nif.length >= 8) nifSet.add(nif);
      if (p.email) emailSet.add(p.email.trim().toLowerCase());
      if (p.name) nameSet.add(p.name.trim().toLowerCase());
    });
    clients.forEach((c) => {
      const nif = digitsOnly(c.nif || '');
      if (nif.length >= 8) nifSet.add(nif);
      if (c.email) emailSet.add(c.email.trim().toLowerCase());
      if (c.name) nameSet.add(c.name.trim().toLowerCase());
    });
    suppliers.forEach((s) => {
      const nif = digitsOnly(s.nif || '');
      if (nif.length >= 8) nifSet.add(nif);
      if (s.email) emailSet.add(s.email.trim().toLowerCase());
      if (s.name) nameSet.add(s.name.trim().toLowerCase());
    });
    vehicles.forEach((v) => {
      const pk = normalizePlateKey(v.plate || '');
      if (pk) plateSet.add(pk);
      if (v.vin) vinSet.add(v.vin.trim().toUpperCase());
    });
    contracts.forEach((c) => {
      if (c.contractNumber) contractNumSet.add(c.contractNumber.trim().toUpperCase());
    });

    return { nifSet, emailSet, nameSet, plateSet, vinSet, contractNumSet };
  }, [parties, clients, suppliers, vehicles, contracts]);

  const buildParsedRows = (
    records: Record<string, string>[],
    headers: string[],
    sourceLabel: string,
    override: TargetMode
  ): ParsedSialovRow[] => {
    const kind = detectEntityKind(headers, sourceLabel, override);
    const created: ParsedSialovRow[] = [];

    records.forEach((rec, idx) => {
      const rowId = `${sourceLabel}-${idx}-${Math.random().toString(36).slice(2, 7)}`;

      if (kind === 'vehicle') {
        const rawPlate = pickField(rec, [
          'matricula',
          'plate',
          'viatura',
          'veiculo',
          'license_plate',
          'registo',
        ]);
        const brand = pickField(rec, ['marca', 'brand', 'fabricante']);
        const model = pickField(rec, ['modelo', 'model']);
        if (!rawPlate && !brand && !model) return;
        const formattedPlate = rawPlate ? formatPortuguesePlate(rawPlate) : `SEM-MAT-${idx + 1}`;
        const plateKey = normalizePlateKey(formattedPlate);
        const vin = pickField(rec, ['vin', 'chassi', 'quadro', 'numero_quadro']).toUpperCase() || undefined;
        const year = parseNumber(pickField(rec, ['ano', 'year', 'ano_fabrico'])) || new Date().getFullYear();
        const currentKm = parseNumber(pickField(rec, ['km', 'quilometros', 'quilometragem', 'odometro', 'mileage'])) || 0;
        const dailyRate = parseNumber(pickField(rec, ['diaria', 'tarifa_diaria', 'daily_rate', 'preco_dia'])) || 35;
        const weeklyRate = parseNumber(pickField(rec, ['semanal', 'tarifa_semanal', 'weekly_rate', 'valor_semanal']));
        const monthlyRate = parseNumber(pickField(rec, ['mensal', 'tarifa_mensal', 'monthly_rate']));
        const color = pickField(rec, ['cor', 'color']) || undefined;
        const version = pickField(rec, ['versao', 'version', 'acabamento']) || undefined;
        const fuelRaw = pickField(rec, ['combustivel', 'fuel', 'energia']);
        const insuranceProvider = pickField(rec, ['seguradora', 'seguro', 'insurance']) || undefined;
        const insurancePolicyNumber = pickField(rec, ['apolice', 'policy']) || undefined;
        const insuranceExpiry = normalizeDateToIso(pickField(rec, ['validade_seguro', 'fim_seguro', 'insurance_expiry']));
        const inspectionExpiry = normalizeDateToIso(pickField(rec, ['ipo', 'inspecao', 'validade_ipo', 'inspection_expiry']));

        let isDuplicate = false;
        let duplicateReason: string | undefined;
        if (plateKey && existingLookups.plateSet.has(plateKey)) {
          isDuplicate = true;
          duplicateReason = `Matrícula ${formattedPlate} já existe`;
        } else if (vin && existingLookups.vinSet.has(vin)) {
          isDuplicate = true;
          duplicateReason = `VIN ${vin} já existe`;
        }

        created.push({
          rowId,
          sourceLabel,
          entityKind: 'vehicle',
          selected: !isDuplicate,
          isDuplicate,
          duplicateReason,
          primaryLabel: formattedPlate,
          secondaryLabel: `${brand || 'Marca N/D'} ${model || ''}`.trim(),
          detailLabel: `${year} · ${currentKm.toLocaleString('pt-PT')} km · ${dailyRate.toFixed(0)}€/dia`,
          plate: formattedPlate,
          brand: brand || 'N/D',
          model: model || 'N/D',
          version,
          year,
          vin,
          color,
          fuelType: inferFuelType(fuelRaw),
          currentKm,
          dailyRate,
          weeklyRate,
          monthlyRate,
          insuranceProvider,
          insurancePolicyNumber,
          insuranceExpiry,
          inspectionExpiry,
          notes: `Migrado do SIALOV (${sourceLabel})`,
        });
        return;
      }

      if (kind === 'contract') {
        const contractNumber =
          pickField(rec, ['n_contrato', 'numero_contrato', 'contrato', 'codigo', 'referencia', 'contract_number']) ||
          `SIALOV-${new Date().getFullYear()}-${String(idx + 1).padStart(4, '0')}`;
        const clientName = pickField(rec, ['cliente', 'locatario', 'nome_cliente', 'nome', 'motorista']);
        const rawPlate = pickField(rec, ['matricula', 'viatura', 'veiculo', 'plate']);
        if (!clientName && !rawPlate) return;

        const formattedPlate = rawPlate ? formatPortuguesePlate(rawPlate) : '';
        const clientTaxId = digitsOnly(pickField(rec, ['nif', 'nipc', 'contribuinte', 'tax_id']));
        const startDate =
          normalizeDateToIso(pickField(rec, ['data_inicio', 'inicio', 'levantamento', 'start_date', 'data'])) ||
          new Date().toISOString().slice(0, 10);
        const endDate =
          normalizeDateToIso(pickField(rec, ['data_fim', 'fim', 'devolucao', 'end_date'])) || startDate;
        const totalValue = parseNumber(pickField(rec, ['total', 'valor_total', 'valor', 'montante'])) || 0;
        const rateAmount = parseNumber(pickField(rec, ['tarifa', 'diaria', 'valor_semanal', 'renda'])) || totalValue;
        const depositAmount = parseNumber(pickField(rec, ['caucao', 'deposito', 'deposit'])) || 0;
        const rawStatus = normalizeHeaderKey(pickField(rec, ['estado', 'status', 'situacao']));
        const contractStatus: ContractStatus = rawStatus.includes('cancel')
          ? 'cancelled'
          : rawStatus.includes('fech') || rawStatus.includes('conclu') || rawStatus.includes('termin')
            ? 'completed'
            : rawStatus.includes('reserv')
              ? 'reserved'
              : 'active';

        const isDuplicate = existingLookups.contractNumSet.has(contractNumber.toUpperCase());
        created.push({
          rowId,
          sourceLabel,
          entityKind: 'contract',
          selected: !isDuplicate,
          isDuplicate,
          duplicateReason: isDuplicate ? `Contrato ${contractNumber} já existe` : undefined,
          primaryLabel: contractNumber,
          secondaryLabel: `${clientName || 'Cliente N/D'}${formattedPlate ? ` · ${formattedPlate}` : ''}`,
          detailLabel: `${startDate} → ${endDate} · ${totalValue.toFixed(2)} € (Caução ${depositAmount.toFixed(0)} €)`,
          contractNumber,
          clientName: clientName || 'Cliente SIALOV',
          clientTaxId: clientTaxId || undefined,
          plate: formattedPlate || undefined,
          startDate,
          endDate,
          rateAmount,
          totalValue,
          depositAmount,
          contractStatus,
          notes: `Migrado do SIALOV (${sourceLabel})`,
        });
        return;
      }

      // Party: client | supplier | driver
      const name = pickField(rec, [
        'nome',
        'nome_completo',
        'razao_social',
        'denominacao',
        'designacao',
        'cliente',
        'fornecedor',
        'motorista',
        'entidade',
        'name',
      ]);
      const rawTaxId = pickField(rec, ['nif', 'nipc', 'contribuinte', 'tax_id', 'vat', 'cnpj', 'cpf']);
      const email = pickField(rec, ['email', 'e_mail', 'correio']);
      if (!name && !rawTaxId && !email) return;

      const cleanTaxId = digitsOnly(rawTaxId);
      const phone = pickField(rec, ['telefone', 'telemovel', 'contacto', 'phone', 'mobile', 'whatsapp']);
      const street = pickField(rec, ['morada', 'endereco', 'rua', 'address']);
      const postalCode = pickField(rec, ['codigo_postal', 'cp', 'postal_code', 'cep']);
      const city = pickField(rec, ['localidade', 'cidade', 'concelho', 'city']);
      const country = pickField(rec, ['pais', 'country']) || 'PT';
      const rawIban = pickField(rec, ['iban', 'nib', 'conta_bancaria']);
      const smartIban = normalizeSmartIbanValue(rawIban);
      const rawNationality = pickField(rec, ['nacionalidade', 'nationality']);
      const nationality = rawNationality ? normalizeNationality(rawNationality) : undefined;
      const licenseNumber = pickField(rec, ['carta_conducao', 'carta', 'n_carta', 'driving_license', 'licenca']) || undefined;
      const tvdeCertNumber = pickField(rec, ['cmtvde', 'certificado_tvde', 'tvde']) || undefined;
      const entityType = inferEntityType(name, cleanTaxId, pickField(rec, ['tipo', 'tipo_entidade', 'natureza']));

      let isDuplicate = false;
      let duplicateReason: string | undefined;
      if (cleanTaxId.length >= 8 && existingLookups.nifSet.has(cleanTaxId)) {
        isDuplicate = true;
        duplicateReason = `NIF/NIPC ${cleanTaxId} já existe`;
      } else if (email && existingLookups.emailSet.has(email.toLowerCase())) {
        isDuplicate = true;
        duplicateReason = `Email já existe`;
      } else if (name && existingLookups.nameSet.has(name.toLowerCase())) {
        isDuplicate = true;
        duplicateReason = `Nome idêntico já existe`;
      }

      const details: string[] = [];
      if (cleanTaxId) details.push(`NIF ${cleanTaxId}`);
      if (phone) details.push(phone);
      if (nationality) details.push(nationality);
      if (smartIban.iban) details.push(smartIban.bank ? `IBAN (${smartIban.bank})` : 'IBAN');

      created.push({
        rowId,
        sourceLabel,
        entityKind: kind,
        selected: !isDuplicate,
        isDuplicate,
        duplicateReason,
        primaryLabel: name || email || cleanTaxId,
        secondaryLabel: email || street || city || (entityType === 'company' ? 'Empresa' : 'Singular'),
        detailLabel: details.join(' · ') || 'Sem detalhes adicionais',
        name: name || email || `Registo SIALOV ${idx + 1}`,
        taxId: cleanTaxId,
        entityType,
        email: email || undefined,
        phone: phone || undefined,
        addressStreet: street || '',
        postalCode: postalCode || '',
        city: city || '',
        country: country.length === 2 ? country.toUpperCase() : 'PT',
        iban: smartIban.iban,
        ibanBank: smartIban.bank,
        nationality,
        licenseNumber,
        tvdeCertNumber,
        notes: `Migrado do SIALOV (${sourceLabel})`,
      });
    });

    return created;
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setFeedback(null);

    const parsedAll: ParsedSialovRow[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith('.json')) {
          const text = await file.text();
          const data = JSON.parse(text);
          const list = Array.isArray(data)
            ? data
            : typeof data === 'object' && data !== null
              ? Object.values(data).find((v) => Array.isArray(v)) || []
              : [];
          if (Array.isArray(list) && list.length > 0) {
            const firstKeys = Object.keys(list[0] as Record<string, unknown>).map(normalizeHeaderKey);
            const records = (list as Record<string, unknown>[]).map((item) => {
              const out: Record<string, string> = {};
              Object.entries(item).forEach(([k, v]) => {
                out[normalizeHeaderKey(k)] = v === null || v === undefined ? '' : String(v).trim();
              });
              return out;
            });
            parsedAll.push(...buildParsedRows(records, firstKeys, file.name, targetMode));
          }
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          const html = await file.text();
          const tables = parseHtmlTables(html);
          tables.forEach((tbl) => {
            const { headers, records } = matrixToRecords(tbl.rows);
            parsedAll.push(...buildParsedRows(records, headers, `${file.name} · ${tbl.label}`, targetMode));
          });
        } else if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
          const text = await file.text();
          if (/<table[\s>]/i.test(text)) {
            const tables = parseHtmlTables(text);
            tables.forEach((tbl) => {
              const { headers, records } = matrixToRecords(tbl.rows);
              parsedAll.push(...buildParsedRows(records, headers, `${file.name} · ${tbl.label}`, targetMode));
            });
          } else {
            const matrix = parseDelimitedText(text);
            const { headers, records } = matrixToRecords(matrix);
            parsedAll.push(...buildParsedRows(records, headers, file.name, targetMode));
          }
        } else {
          // .xlsx / .xls (note: SIALOV ASP.NET WebForms sometimes exports HTML inside .xls)
          const buf = await file.arrayBuffer();
          const headText = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, 2048));
          if (/<html|<table/i.test(headText)) {
            const fullHtml = new TextDecoder('utf-8', { fatal: false }).decode(buf);
            const tables = parseHtmlTables(fullHtml);
            tables.forEach((tbl) => {
              const { headers, records } = matrixToRecords(tbl.rows);
              parsedAll.push(...buildParsedRows(records, headers, `${file.name} · ${tbl.label}`, targetMode));
            });
          } else {
            const wb = XLSX.read(buf, { type: 'array' });
            wb.SheetNames.forEach((sheetName) => {
              const sheet = wb.Sheets[sheetName];
              const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' }) as string[][];
              const { headers, records } = matrixToRecords(matrix);
              const label = wb.SheetNames.length > 1 ? `${file.name} [${sheetName}]` : file.name;
              parsedAll.push(...buildParsedRows(records, headers, label, targetMode));
            });
          }
        }
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'erro de leitura'}`);
      }
    }

    if (fileInputRef.current) fileInputRef.current.value = '';

    if (parsedAll.length > 0) {
      setRows((prev) => [...prev, ...parsedAll]);
      setFeedback({
        ok: true,
        msg: `${parsedAll.length} registo(s) analisados de ${files.length} ficheiro(s) SIALOV.${errors.length ? ` Avisos: ${errors.join('; ')}` : ''}`,
      });
    } else {
      setFeedback({
        ok: false,
        msg: errors.length
          ? `Não foi possível ler os ficheiros: ${errors.join('; ')}`
          : 'Nenhum registo estruturado encontrado nos ficheiros selecionados. Verifique se o ficheiro tem cabeçalhos de coluna.',
      });
    }
  };

  const handleAnalyzePaste = () => {
    setFeedback(null);
    const trimmed = pasteText.trim();
    if (!trimmed) return;
    let parsed: ParsedSialovRow[] = [];

    if (/<table[\s>]/i.test(trimmed)) {
      const tables = parseHtmlTables(trimmed);
      tables.forEach((tbl) => {
        const { headers, records } = matrixToRecords(tbl.rows);
        parsed.push(...buildParsedRows(records, headers, `Tabela Colada (${tbl.label})`, targetMode));
      });
    } else {
      const matrix = parseDelimitedText(trimmed);
      const { headers, records } = matrixToRecords(matrix);
      parsed = buildParsedRows(records, headers, 'Tabela Colada SIALOV', targetMode);
    }

    if (parsed.length === 0) {
      setFeedback({
        ok: false,
        msg: 'Não foram detetadas linhas válidas. Copie incluindo a linha de cabeçalho (ex.: Nome, NIF, Email, Matrícula) diretamente da tabela do SIALOV.',
      });
      return;
    }

    setRows((prev) => [...prev, ...parsed]);
    setPasteText('');
    setFeedback({
      ok: true,
      msg: `${parsed.length} registo(s) extraídos da tabela colada do SIALOV. Reveja e escolha o que pretende gravar.`,
    });
  };

  const visibleRows = useMemo(
    () => (filterKind === 'all' ? rows : rows.filter((r) => r.entityKind === filterKind)),
    [rows, filterKind]
  );

  const counts = useMemo(() => {
    const byKind: Record<SialovEntityKind, number> = {
      client: 0,
      supplier: 0,
      driver: 0,
      vehicle: 0,
      contract: 0,
    };
    let selectedTotal = 0;
    let newTotal = 0;
    rows.forEach((r) => {
      byKind[r.entityKind]++;
      if (r.selected) selectedTotal++;
      if (!r.isDuplicate) newTotal++;
    });
    return { byKind, selectedTotal, newTotal };
  }, [rows]);

  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every((r) => r.selected);

  const toggleAllVisible = () => {
    const visibleIds = new Set(visibleRows.map((r) => r.rowId));
    const nextVal = !allVisibleSelected;
    setRows((prev) => prev.map((r) => (visibleIds.has(r.rowId) ? { ...r, selected: nextVal } : r)));
  };

  const selectAllRows = () => setRows((prev) => prev.map((r) => ({ ...r, selected: true })));
  const selectOnlyNewRows = () => setRows((prev) => prev.map((r) => ({ ...r, selected: !r.isDuplicate })));
  const deselectAllRows = () => setRows((prev) => prev.map((r) => ({ ...r, selected: false })));

  const handleImportSelected = async () => {
    const toImport = rows.filter((r) => r.selected);
    if (toImport.length === 0 || !canImport) return;
    setImporting(true);
    setFeedback(null);
    setProgress({ current: 0, total: toImport.length });

    let savedParties = 0;
    let savedVehicles = 0;
    let savedContracts = 0;
    const failed: string[] = [];
    const importedIds = new Set<string>();

    // Import parties & vehicles first so contracts can resolve IDs
    const ordered = [
      ...toImport.filter((r) => r.entityKind !== 'contract'),
      ...toImport.filter((r) => r.entityKind === 'contract'),
    ];

    const createdPartyMap = new Map<string, string>();
    const createdVehicleMap = new Map<string, { id: string; plate: string }>();

    for (let i = 0; i < ordered.length; i++) {
      const row = ordered[i];
      setProgress({ current: i + 1, total: ordered.length });
      try {
        if (row.entityKind === 'client' || row.entityKind === 'supplier' || row.entityKind === 'driver') {
          const profiles: PartyProfileType[] =
            row.entityKind === 'supplier'
              ? ['supplier']
              : row.entityKind === 'driver'
                ? ['driver']
                : ['client'];
          const partyId = await saveParty({
            entityType: row.entityType || 'individual',
            profiles,
            name: row.name || row.primaryLabel,
            taxId: row.taxId || '',
            taxCountry: row.country || 'PT',
            address: {
              street: row.addressStreet || '',
              postalCode: row.postalCode || '',
              city: row.city || '',
              country: row.country || 'PT',
            },
            phone: row.phone,
            email: row.email,
            iban: row.iban,
            nationality: row.nationality,
            drivingLicense: row.licenseNumber
              ? {
                  number: row.licenseNumber,
                  issuingCountry: row.country || 'PT',
                  categories: ['B'],
                }
              : undefined,
            tvdeProfile:
              row.entityKind === 'driver'
                ? {
                    tvdeCertificateNumber: row.tvdeCertNumber,
                    billingModel: 'rent',
                  }
                : undefined,
            status: 'active',
            notes: row.notes,
          });
          createdPartyMap.set((row.name || '').toLowerCase(), partyId);
          if (row.taxId) createdPartyMap.set(row.taxId, partyId);
          savedParties++;
          importedIds.add(row.rowId);
        } else if (row.entityKind === 'vehicle') {
          const plate = row.plate || row.primaryLabel;
          const vehicleId = await saveVehicle({
            plate,
            plateCountry: 'PT',
            brand: row.brand || 'N/D',
            model: row.model || 'N/D',
            version: row.version,
            year: row.year || new Date().getFullYear(),
            color: row.color,
            vin: row.vin,
            fuelType: row.fuelType || 'diesel',
            status: 'available' as VehicleStatus,
            currentKm: row.currentKm || 0,
            dailyRate: row.dailyRate || 35,
            weeklyRate: row.weeklyRate,
            monthlyRate: row.monthlyRate,
            insuranceProvider: row.insuranceProvider,
            insurancePolicyNumber: row.insurancePolicyNumber,
            insuranceExpiry: row.insuranceExpiry,
            inspectionExpiry: row.inspectionExpiry,
            notes: row.notes,
          });
          createdVehicleMap.set(normalizePlateKey(plate), { id: vehicleId, plate });
          savedVehicles++;
          importedIds.add(row.rowId);
        } else if (row.entityKind === 'contract') {
          const plateKey = row.plate ? normalizePlateKey(row.plate) : '';
          const matchedVehicle =
            (plateKey && createdVehicleMap.get(plateKey)) ||
            vehicles.find((v) => normalizePlateKey(v.plate) === plateKey);
          const matchedParty =
            parties.find(
              (p) =>
                (row.clientTaxId && digitsOnly(p.taxId) === row.clientTaxId) ||
                (row.clientName && p.name.toLowerCase() === row.clientName.toLowerCase())
            );
          const matchedClientId =
            (row.clientTaxId && createdPartyMap.get(row.clientTaxId)) ||
            (row.clientName && createdPartyMap.get(row.clientName.toLowerCase())) ||
            matchedParty?.linkedClientId ||
            matchedParty?.id ||
            clients.find((c) => c.name.toLowerCase() === (row.clientName || '').toLowerCase())?.id ||
            '';

          await saveContract(
            {
              contractNumber: row.contractNumber || row.primaryLabel,
              vehicleId: matchedVehicle?.id || '',
              vehiclePlate: matchedVehicle?.plate || row.plate || 'N/D',
              clientId: matchedClientId,
              partyId: matchedParty?.id || matchedClientId || undefined,
              clientName: row.clientName || 'Cliente SIALOV',
              type: 'rental',
              startDate: row.startDate || new Date().toISOString().slice(0, 10),
              endDate: row.endDate || row.startDate || new Date().toISOString().slice(0, 10),
              billingCycle: 'daily',
              rateAmount: row.rateAmount || 0,
              totalValue: row.totalValue || 0,
              depositAmount: row.depositAmount || 0,
              depositStatus: (row.depositAmount || 0) > 0 ? 'held' : 'pending',
              status: row.contractStatus || 'active',
              notes: row.notes,
            },
            undefined,
            false
          );
          savedContracts++;
          importedIds.add(row.rowId);
        }
      } catch (err) {
        failed.push(`${row.primaryLabel}: ${err instanceof Error ? err.message : 'erro ao gravar'}`);
      }
    }

    setRows((prev) => prev.filter((r) => !importedIds.has(r.rowId)));
    setImporting(false);
    setProgress({ current: 0, total: 0 });
    setFeedback({
      ok: failed.length === 0,
      msg: `Migração SIALOV concluída: ${savedParties} pessoa(s)/empresa(s), ${savedVehicles} viatura(s) e ${savedContracts} contrato(s) gravados no SAF.${
        failed.length ? ` Falhas (${failed.length}): ${failed.slice(0, 3).join(' · ')}` : ''
      }`,
    });
  };

  const handleExportSafExcelBackup = () => {
    const wb = XLSX.utils.book_new();

    const clientRows = parties
      .filter((p) => p.profiles.includes('client'))
      .map((p) => ({
        Codigo: p.partyCode || p.id,
        Tipo: p.entityType === 'company' ? 'Empresa' : 'Singular',
        Nome: p.name,
        NIF_NIPC: p.taxId,
        Email: p.email || '',
        Telefone: p.phone || '',
        Nacionalidade: p.nationality || '',
        IBAN: p.iban || '',
        Morada: p.address?.street || '',
        CodigoPostal: p.address?.postalCode || '',
        Cidade: p.address?.city || '',
        Pais: p.address?.country || 'PT',
        CartaConducao: p.drivingLicense?.number || '',
        Estado: p.status,
      }));

    const supplierRows = parties
      .filter((p) => p.profiles.includes('supplier'))
      .map((p) => ({
        Codigo: p.partyCode || p.id,
        Nome: p.name,
        NIF_NIPC: p.taxId,
        Categoria: p.supplierCategory || '',
        Email: p.email || '',
        Telefone: p.phone || '',
        IBAN: p.iban || '',
        PrazoPagamento: p.paymentTerms || '',
        Morada: p.address?.street || '',
        Cidade: p.address?.city || '',
        Estado: p.status,
      }));

    const driverRows = parties
      .filter((p) => p.profiles.includes('driver'))
      .map((p) => ({
        Codigo: p.partyCode || p.id,
        Nome: p.name,
        NIF: p.taxId,
        Email: p.email || '',
        Telefone: p.phone || '',
        Nacionalidade: p.nationality || '',
        IBAN: p.iban || '',
        CartaConducao: p.drivingLicense?.number || '',
        CMTVDE: p.tvdeProfile?.tvdeCertificateNumber || '',
        ModeloFaturacao: p.tvdeProfile?.billingModel || '',
        Estado: p.status,
      }));

    const vehicleRows = vehicles.map((v) => ({
      Codigo: v.internalCode || v.id,
      Matricula: v.plate,
      Marca: v.brand,
      Modelo: v.model,
      Versao: v.version || '',
      Ano: v.year,
      Cor: v.color || '',
      VIN: v.vin || '',
      Combustivel: v.fuelType,
      Quilometragem: v.currentKm,
      Diaria_EUR: v.dailyRate,
      Semanal_EUR: v.weeklyRate || '',
      Mensal_EUR: v.monthlyRate || '',
      Seguradora: v.insuranceProvider || '',
      ValidadeSeguro: v.insuranceExpiry || '',
      ValidadeIPO: v.inspectionExpiry || '',
      Estado: v.status,
    }));

    const contractRows = contracts.map((c) => ({
      NumeroContrato: c.contractNumber,
      Cliente: c.clientName,
      Matricula: c.vehiclePlate,
      Tipo: c.type,
      DataInicio: c.startDate,
      DataFim: c.endDate,
      ValorTotal_EUR: c.totalValue,
      Caucao_EUR: c.depositAmount,
      EstadoCaucao: c.depositStatus,
      Estado: c.status,
    }));

    const appendSheet = (name: string, data: Record<string, unknown>[]) => {
      const ws = XLSX.utils.json_to_sheet(data.length > 0 ? data : [{ Aviso: 'Sem registos nesta folha' }]);
      XLSX.utils.book_append_sheet(wb, ws, name);
    };

    appendSheet('Clientes', clientRows);
    appendSheet('Fornecedores', supplierRows);
    appendSheet('Motoristas', driverRows);
    appendSheet('Viaturas', vehicleRows);
    appendSheet('Contratos', contractRows);

    const dateTag = new Date().toISOString().slice(0, 10);
    const slug = (activeCompany.tradeName || 'saf').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    XLSX.writeFile(wb, `backup-saf-multifolhas-${slug}-${dateTag}.xlsx`);

    setFeedback({
      ok: true,
      msg: `Backup Excel Multi-Folhas exportado (${clientRows.length} clientes, ${supplierRows.length} fornecedores, ${driverRows.length} motoristas, ${vehicleRows.length} viaturas, ${contractRows.length} contratos).`,
    });
  };

  return (
    <div className="space-y-5">
      {/* Hero Banner: SIALOV Migration + Full SAF Multi-Sheet Excel Backup */}
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-[#C6A15B]" />
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Backup & Migração SIALOV → SAF Rent a Car ERP
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              Copie e importe <strong>Clientes, Fornecedores, Motoristas, Viaturas e Contratos</strong> exportados ou copiados diretamente do{' '}
              <span className="font-medium text-zinc-900 dark:text-zinc-200">SIALOV</span>, com normalização automática de{' '}
              <strong>IBAN Inteligente</strong>, <strong>Nacionalidade</strong>, <strong>Matrículas PT</strong> e deteção anti-duplicados — escolhendo tudo ou apenas o que deseja gravar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://sialov.com/saf/Pages/StartPage.aspx"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-zinc-800"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#C6A15B]" />
              Abrir Portal SIALOV
            </a>
            <button
              type="button"
              onClick={handleExportSafExcelBackup}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C6A15B] px-3.5 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#b59049]"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar Backup Excel SAF (5 Folhas)
            </button>
          </div>
        </div>

        {/* 3-Step Safe Guide */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#C6A15B]">1. Aceder ao SIALOV</div>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              Inicie sessão diretamente no seu navegador em <code>sialov.com/saf</code> (as suas credenciais nunca são pedidas nem guardadas aqui).
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#C6A15B]">2. Exportar ou Copiar Tabela</div>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              Exporte para Excel/CSV/HTML (Clientes, Fornecedores, Viaturas, Contratos) ou selecione a listagem no ecrã e prima <strong>Ctrl+C</strong>.
            </p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#C6A15B]">3. Rever & Escolher o que Gravar</div>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              Carregue 1 ou vários ficheiros ou cole abaixo. Use <strong>Tudo</strong>, <strong>Só Novos</strong> ou caixas linha a linha antes de importar.
            </p>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Dual Ingestion Grid: Multi-File Upload + Direct Clipboard Table Paste */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Card A: Upload Files */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Upload className="h-4 w-4 text-[#C6A15B]" />
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Carregar Ficheiros Exportados do SIALOV
              </h4>
            </div>
            <select
              value={targetMode}
              onChange={(e) => setTargetMode(e.target.value as TargetMode)}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
            >
              <option value="auto">Destino: Auto-detetar</option>
              <option value="client">Forçar: Clientes</option>
              <option value="supplier">Forçar: Fornecedores</option>
              <option value="driver">Forçar: Motoristas TVDE</option>
              <option value="vehicle">Forçar: Viaturas</option>
              <option value="contract">Forçar: Contratos</option>
            </select>
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Aceita múltiplos ficheiros em simultâneo: <strong>.xlsx, .xls (incluindo HTML SIALOV), .csv, .tsv, .html e .json</strong>. Todas as folhas do Excel são analisadas automaticamente.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.tsv,.html,.htm,.json,.txt"
            onChange={handleFilesSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={!canImport || importing}
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50/70 px-4 py-7 text-center transition hover:border-[#C6A15B] hover:bg-[#C6A15B]/5 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950/60"
          >
            <FileSpreadsheet className="h-7 w-7 text-[#C6A15B]" />
            <span className="mt-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Selecionar 1 ou vários ficheiros SIALOV
            </span>
            <span className="mt-0.5 text-[11px] text-zinc-500">
              Clientes · Fornecedores · Motoristas · Viaturas · Contratos
            </span>
          </button>
        </div>

        {/* Card B: Paste Table directly from SIALOV */}
        <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex items-center gap-2">
            <ClipboardPaste className="h-4 w-4 text-[#C6A15B]" />
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Colar Tabela Diretamente do SIALOV (Ctrl+V)
            </h4>
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Selecione as linhas (incluindo cabeçalhos) no ecrã do SIALOV, prima <strong>Ctrl+C</strong> e cole aqui. Reconhece separação por tabulação, ponto-e-vírgula, vírgula ou HTML.
          </p>
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Nome\tNIF\tEmail\tTelefone\tNacionalidade\tIBAN\nJoão Silva\t234567890\tjoao@email.pt\t912345678\tBRASILEIRO\t003501230001234567890'}
            className="mt-3 w-full rounded-xl border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-[11px] text-zinc-800 placeholder:text-zinc-400 focus:border-[#C6A15B] focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          />
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">
              NIB (21 dígitos) é convertido automaticamente em IBAN PT50.
            </span>
            <button
              type="button"
              disabled={!pasteText.trim() || importing}
              onClick={handleAnalyzePaste}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Analisar Tabela Colada
            </button>
          </div>
        </div>
      </div>

      {/* Preview & Selection Table */}
      {rows.length > 0 && (
        <div className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/70">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Filter className="h-3.5 w-3.5 text-[#C6A15B]" />
                Pré-visualização ({rows.length} registos)
              </span>
              {(
                [
                  { id: 'all', label: `Todos (${rows.length})` },
                  { id: 'client', label: `Clientes (${counts.byKind.client})` },
                  { id: 'supplier', label: `Fornecedores (${counts.byKind.supplier})` },
                  { id: 'driver', label: `Motoristas (${counts.byKind.driver})` },
                  { id: 'vehicle', label: `Viaturas (${counts.byKind.vehicle})` },
                  { id: 'contract', label: `Contratos (${counts.byKind.contract})` },
                ] as const
              )
                .filter((f) => f.id === 'all' || counts.byKind[f.id] > 0)
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterKind(f.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      filterKind === f.id
                        ? 'bg-zinc-900 text-white dark:bg-[#C6A15B] dark:text-zinc-950'
                        : 'border border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectAllRows}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
                Tudo ({rows.length})
              </button>
              <button
                type="button"
                onClick={selectOnlyNewRows}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#C6A15B]" />
                Só Novos ({counts.newTotal})
              </button>
              <button
                type="button"
                onClick={deselectAllRows}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Square className="h-3.5 w-3.5 text-zinc-400" />
                Nenhum (0)
              </button>
              <button
                type="button"
                onClick={() => setRows([])}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300 dark:hover:bg-rose-950/30"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar Lista
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950">
                <tr>
                  <th className="w-10 px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                      aria-label="Selecionar todas as linhas visíveis"
                      className="h-3.5 w-3.5 accent-[#C6A15B]"
                    />
                  </th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5">Registo</th>
                  <th className="px-3 py-2.5">Dados Normalizados</th>
                  <th className="px-3 py-2.5">Estado SAF</th>
                  <th className="px-3 py-2.5">Origem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {visibleRows.map((row) => {
                  const meta = ENTITY_META[row.entityKind];
                  return (
                    <tr
                      key={row.rowId}
                      className={`transition ${
                        row.selected
                          ? 'bg-[#C6A15B]/5 dark:bg-[#C6A15B]/10'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/30'
                      }`}
                    >
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={() =>
                            setRows((prev) =>
                              prev.map((r) => (r.rowId === row.rowId ? { ...r, selected: !r.selected } : r))
                            )
                          }
                          className="h-3.5 w-3.5 accent-[#C6A15B]"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={row.entityKind}
                          onChange={(e) => {
                            const nextKind = e.target.value as SialovEntityKind;
                            setRows((prev) =>
                              prev.map((r) => (r.rowId === row.rowId ? { ...r, entityKind: nextKind } : r))
                            );
                          }}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}
                        >
                          <option value="client">Cliente</option>
                          <option value="supplier">Fornecedor</option>
                          <option value="driver">Motorista TVDE</option>
                          <option value="vehicle">Viatura</option>
                          <option value="contract">Contrato</option>
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{row.primaryLabel}</div>
                        <div className="text-[11px] text-zinc-500">{row.secondaryLabel}</div>
                      </td>
                      <td className="px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-300">
                        {row.detailLabel}
                      </td>
                      <td className="px-3 py-2">
                        {row.isDuplicate ? (
                          <span
                            title={row.duplicateReason}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                          >
                            Já existe
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                            Novo
                          </span>
                        )}
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-2 text-[11px] text-zinc-500" title={row.sourceLabel}>
                        {row.sourceLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Footer Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/60">
            <div className="text-xs text-zinc-600 dark:text-zinc-400">
              <strong>{counts.selectedTotal}</strong> de {rows.length} registo(s) selecionados para gravar em{' '}
              <strong>{activeCompany.tradeName}</strong>.
            </div>
            <button
              type="button"
              disabled={!canImport || importing || counts.selectedTotal === 0}
              onClick={handleImportSelected}
              className="inline-flex items-center gap-2 rounded-xl bg-[#C6A15B] px-5 py-2.5 text-xs font-semibold text-zinc-950 shadow-sm hover:bg-[#b59049] disabled:opacity-50"
            >
              {importing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  A importar {progress.current} / {progress.total}…
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Importar Selecionados para o SAF ({counts.selectedTotal})
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
