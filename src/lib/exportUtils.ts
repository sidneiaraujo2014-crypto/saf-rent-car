import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import type {
  CompanyConfig,
  DreReport,
  InvoiceDocument,
  JournalEntry,
  SncAccount,
} from '../types/erp';
import type { ComputedReportResult } from './reportsEngine';
import { INVOICE_DOC_META } from './saftPt';

export interface ExportColumn<T> {
  key: string;
  label: string;
  getValue: (row: T) => string | number;
}

export function exportToCSV<T>(
  filename: string,
  rows: T[],
  columns: ExportColumn<T>[]
): void {
  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const header = columns.map((c) => escapeCsv(c.label)).join(';');
  const body = rows
    .map((row) => columns.map((c) => escapeCsv(c.getValue(row))).join(';'))
    .join('\n');

  const bom = '\uFEFF';
  const blob = new Blob([bom + header + '\n' + body], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportToExcel<T>(
  filename: string,
  sheetName: string,
  rows: T[],
  columns: ExportColumn<T>[]
): void {
  const data = rows.map((row) => {
    const obj: Record<string, string | number> = {};
    for (const col of columns) {
      obj[col.label] = col.getValue(row);
    }
    return obj;
  });

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, `${filename}.xlsx`);
}

export function exportToPDF<T>(
  filename: string,
  title: string,
  companyTitle: string,
  subtitle: string,
  rows: T[],
  columns: ExportColumn<T>[]
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 297, 24, 'F');

  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13);
  doc.text(companyTitle, 14, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text(title, 14, 18);

  doc.setTextColor(180, 180, 185);
  doc.setFontSize(8);
  doc.text(subtitle, 283, 18, { align: 'right' });

  autoTable(doc, {
    startY: 30,
    head: [columns.map((c) => c.label)],
    body: rows.map((row) => columns.map((c) => String(c.getValue(row) ?? ''))),
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      textColor: [24, 24, 27],
    },
    headStyles: {
      fillColor: [24, 24, 27],
      textColor: [198, 161, 91],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 248, 250],
    },
    margin: { left: 14, right: 14 },
  });

  doc.save(`${filename}.pdf`);
}

export interface DriverStatementPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  currency: string;
  formatMoney: (value: number) => string;
  driver: {
    code?: string;
    name: string;
    nif?: string;
    phone?: string;
    email?: string;
    iban?: string;
    licenseNumber?: string;
    licenseExpiry?: string;
    uberCode?: string;
    boltCode?: string;
    uberEatsCode?: string;
    tvdeCert?: string;
    tvdeCertExpiry?: string;
    criminalRecordRef?: string;
    criminalRecordExpiry?: string;
    commissionPct: number;
    companyPct: number;
    weeklyRent: number;
    accumulatedBalance: number;
  };
  periodLabel: string;
  vehiclesHistory: Array<{
    plate: string;
    startDateTime: string;
    endDateTime: string;
    kmInfo: string;
    status: string;
  }>;
  settlements: Array<{
    settlementNumber?: string;
    period: string;
    vehiclePlate: string;
    uberGross: number;
    boltGross: number;
    uberEatsGross: number;
    tips?: number;
    incentives?: number;
    platformFeesTotal?: number;
    platformCommissionAlreadyDeducted?: boolean;
    totalGross: number;
    driverShare: number;
    companyShare: number;
    weeklyRent: number;
    fuelPrioCost?: number;
    fuelGalpCost?: number;
    electricChargingCost?: number;
    fuelCost: number;
    viaVerdeCost?: number;
    tollsCost: number;
    advances: number;
    approvedFinesCost?: number;
    otherAdjustments?: number;
    adjustmentsNote?: string;
    discounts: number;
    previousBalance?: number;
    paymentsMade: number;
    netSettlement: number;
    newBalance: number;
    status: string;
    approvalStatus?: string;
    approvedBy?: string;
    weekClosed?: boolean;
    closedBy?: string;
    paymentHistory?: Array<{
      date: string;
      direction: string;
      method: string;
      amount: number;
      reference?: string;
    }>;
    unattributedItems?: Array<{
      date: string;
      platform: string;
      description: string;
      amount: number;
      reason: string;
    }>;
  }>;
}

export function exportDriverStatementPDF(filename: string, payload: DriverStatementPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  // Header band (Black & Gold SAF identity)
  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 30, 'F');

  doc.setTextColor(198, 161, 91);
  doc.setFontSize(14);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 12);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text('EXTRATO SEMANAL E INDIVIDUAL DE MOTORISTA TVDE', 14, 19);

  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF/CNPJ: ${payload.companyTaxId || '—'}`, 14, 25);
  doc.text(`Período: ${payload.periodLabel}`, 196, 12, { align: 'right' });
  doc.text(`Emitido em: ${new Date().toLocaleString('pt-PT')}`, 196, 19, { align: 'right' });

  // Driver identity box
  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 35, 182, 34, 2, 2, 'FD');

  doc.setTextColor(24, 24, 27);
  doc.setFontSize(10);
  doc.text(`${payload.driver.name} ${payload.driver.code ? `(${payload.driver.code})` : ''}`, 18, 42);

  doc.setFontSize(8);
  doc.setTextColor(80, 80, 90);
  doc.text(`NIF: ${payload.driver.nif || '—'}   |   Tel.: ${payload.driver.phone || '—'}   |   Email: ${payload.driver.email || '—'}`, 18, 48);
  doc.text(`IBAN: ${payload.driver.iban || '—'}`, 18, 53);
  doc.text(
    `Uber: ${payload.driver.uberCode || '—'}   |   Bolt: ${payload.driver.boltCode || '—'}   |   Uber Eats: ${payload.driver.uberEatsCode || '—'}`,
    18,
    58
  );
  doc.text(
    `Cert. TVDE: ${payload.driver.tvdeCert || '—'} (Val.: ${payload.driver.tvdeCertExpiry || '—'})   |   Reg. Criminal: ${payload.driver.criminalRecordRef || '—'} (Val.: ${payload.driver.criminalRecordExpiry || '—'})`,
    18,
    63
  );
  doc.text(
    `Regras: Motorista ${payload.driver.commissionPct}% / Comissão SAF ${payload.driver.companyPct}% · Aluguer Semanal: ${fmt(payload.driver.weeklyRent)}`,
    18,
    67.5
  );

  // Accumulated balance badge on top right of driver box
  doc.setTextColor(154, 119, 50);
  doc.setFontSize(8);
  doc.text('SALDO ACUMULADO', 192, 42, { align: 'right' });
  doc.setFontSize(12);
  doc.text(fmt(payload.driver.accumulatedBalance), 192, 49, { align: 'right' });

  let cursorY = 75;

  // If single settlement, render full itemized Section 19 statement
  if (payload.settlements.length === 1) {
    const s = payload.settlements[0];
    doc.setTextColor(24, 24, 27);
    doc.setFontSize(10);
    doc.text(
      `1. Demonstração Detalhada do Acerto Semanal ${s.settlementNumber ? `(${s.settlementNumber})` : ''}`,
      14,
      cursorY
    );
    cursorY += 3;

    const alreadyDeducted = s.platformCommissionAlreadyDeducted ?? true;
    const itemizedRows: string[][] = [
      ['Receitas Uber', fmt(s.uberGross), 'Receita plataforma'],
      ['Receitas Bolt', fmt(s.boltGross), 'Receita plataforma'],
      ['Receitas Uber Eats', fmt(s.uberEatsGross), 'Receita plataforma'],
      ['Gorjetas', fmt(s.tips || 0), 'Crédito 100% / incluído'],
      ['Incentivos / Bónus', fmt(s.incentives || 0), 'Crédito plataforma'],
      [
        'Comissões das Plataformas (Informativo / Dedução)',
        alreadyDeducted ? `${fmt(s.platformFeesTotal || 0)} (já deduzidas)` : `-${fmt(s.platformFeesTotal || 0)}`,
        alreadyDeducted ? 'Sem duplo desconto' : 'Deduzidas da base bruta',
      ],
      ['Comissão SAF Rent a Car', `-${fmt(s.companyShare)}`, 'Retenção empresa'],
      ['Quota do Motorista', fmt(s.driverShare), 'Base líquida motorista'],
      ['Aluguer Semanal da Viatura', `-${fmt(s.weeklyRent)}`, `Viatura ${s.vehiclePlate || '—'}`],
      ['Combustível PRIO', `-${fmt(s.fuelPrioCost ?? s.fuelCost)}`, 'Cartão PRIO'],
      ['Combustível GALP', `-${fmt(s.fuelGalpCost || 0)}`, 'Cartão GALP'],
      ['Carregamentos Elétricos (EV)', `-${fmt(s.electricChargingCost || 0)}`, 'Energia EV'],
      ['Via Verde / Portagens', `-${fmt(s.viaVerdeCost ?? s.tollsCost)}`, 'Identificador Via Verde'],
      ['Adiantamentos', `-${fmt(s.advances)}`, 'Vales / transferências'],
      ['Multas Aprovadas', `-${fmt(s.approvedFinesCost || 0)}`, 'Processos autorizados'],
      ['Outros Descontos', `-${fmt(s.discounts)}`, 'Deduções adicionais'],
      [
        'Outros Ajustes Autorizados',
        fmt(s.otherAdjustments || 0),
        s.adjustmentsNote || 'Ajustes semanais',
      ],
      ['VALOR LÍQUIDO DA SEMANA', fmt(s.netSettlement), s.netSettlement >= 0 ? 'A pagar ao motorista' : 'A receber do motorista'],
      ['Saldo Anterior Transitado', fmt(s.previousBalance || 0), 'Conta corrente anterior'],
      ['Pagamentos / Recebimentos Efetuados', fmt(s.paymentsMade), 'Movimentos liquidados'],
      ['SALDO FINAL ACUMULADO', fmt(s.newBalance), s.status],
    ];

    autoTable(doc, {
      startY: cursorY,
      head: [['Rubrica do Acerto Semanal', 'Valor', 'Observação / Regra']],
      body: itemizedRows,
      styles: { fontSize: 7.5, cellPadding: 2, textColor: [24, 24, 27] },
      headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 248, 250] },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });

    const afterItemY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 190;
    cursorY = afterItemY + 6;
    doc.setFontSize(7.5);
    doc.setTextColor(70, 70, 80);
    doc.text(
      `Aprovação Admin: ${s.approvalStatus === 'approved' ? `Aprovado por ${s.approvedBy || 'Admin'}` : 'Pendente'}   |   Fecho Semanal: ${s.weekClosed ? `Fechado por ${s.closedBy || 'Admin'}` : 'Semana Aberta'}`,
      14,
      cursorY
    );
    cursorY += 6;

    const unattributed = (s as unknown as {
      unattributedItems?: Array<{ date: string; platform: string; description: string; amount: number; reason: string }>;
    }).unattributedItems;
    if (Array.isArray(unattributed) && unattributed.length > 0) {
      if (cursorY > 235) {
        doc.addPage();
        cursorY = 20;
      }
      doc.setTextColor(180, 83, 9);
      doc.setFontSize(9);
      doc.text('Movimentos "Por atribuir" (excluídos do saldo até revisão)', 14, cursorY);
      cursorY += 3;
      autoTable(doc, {
        startY: cursorY,
        head: [['Data', 'Origem', 'Descrição', 'Motivo', 'Valor']],
        body: unattributed.map((u) => [u.date, u.platform, u.description, u.reason, fmt(u.amount)]),
        styles: { fontSize: 7, cellPadding: 1.8, textColor: [24, 24, 27] },
        headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontStyle: 'bold' },
        margin: { left: 14, right: 14 },
      });
      cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY) + 6;
    }

    if (s.paymentHistory && s.paymentHistory.length > 0) {
      if (cursorY > 240) {
        doc.addPage();
        cursorY = 20;
      }
      doc.setTextColor(24, 24, 27);
      doc.setFontSize(9.5);
      doc.text('Histórico de Pagamentos do Acerto', 14, cursorY);
      cursorY += 3;
      autoTable(doc, {
        startY: cursorY,
        head: [['Data', 'Sentido', 'Método', 'Referência', 'Montante']],
        body: s.paymentHistory.map((p) => [
          p.date,
          p.direction === 'paid_to_driver' ? 'Pago ao Motorista' : 'Recebido do Motorista',
          p.method,
          p.reference || '—',
          fmt(p.amount),
        ]),
        styles: { fontSize: 7, cellPadding: 1.8, textColor: [24, 24, 27] },
        headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
        margin: { left: 14, right: 14 },
      });
      const afterPayY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY + 20;
      cursorY = afterPayY + 8;
    }
  } else {
    // Summary table across multiple settlements
    doc.setTextColor(24, 24, 27);
    doc.setFontSize(10);
    doc.text('1. Discriminação de Acertos Semanais', 14, cursorY);
    cursorY += 3;

    autoTable(doc, {
      startY: cursorY,
      head: [[
        'Período',
        'Viatura',
        'Uber',
        'Bolt',
        'U.Eats',
        'Gorj.+Inc.',
        'Quota Mot.',
        'Alug.',
        'Comb.+VV',
        'Mult.+Ad.',
        'Pago',
        'Líquido',
        'Saldo',
      ]],
      body: payload.settlements.map((s) => [
        s.period,
        s.vehiclePlate || '—',
        fmt(s.uberGross),
        fmt(s.boltGross),
        fmt(s.uberEatsGross),
        fmt((s.tips || 0) + (s.incentives || 0)),
        fmt(s.driverShare),
        fmt(s.weeklyRent),
        fmt(s.fuelCost + s.tollsCost),
        fmt(s.advances + (s.approvedFinesCost || 0) + s.discounts),
        fmt(s.paymentsMade),
        fmt(s.netSettlement),
        fmt(s.newBalance),
      ]),
      styles: { fontSize: 6.2, cellPadding: 1.6, textColor: [24, 24, 27] },
      headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 248, 250] },
      margin: { left: 14, right: 14 },
    });

    const lastTableY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140;
    cursorY = lastTableY + 10;
  }

  if (cursorY > 245) {
    doc.addPage();
    cursorY = 20;
  }

  // Section 2: Vehicle assignment history with Date & Time
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(10);
  doc.text('2. Histórico de Viaturas Associadas (Data e Hora)', 14, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    head: [['Matrícula', 'Início (Data e Hora)', 'Fim (Data e Hora)', 'Quilometragem', 'Estado']],
    body:
      payload.vehiclesHistory.length > 0
        ? payload.vehiclesHistory.map((v) => [v.plate, v.startDateTime, v.endDateTime, v.kmInfo, v.status])
        : [['—', 'Sem associações registadas', '—', '—', '—']],
    styles: { fontSize: 7.5, cellPadding: 2.2, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    margin: { left: 14, right: 14 },
  });

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFontSize(7);
  doc.setTextColor(130, 130, 140);
  doc.text(
    `${payload.companyName} · ${payload.companyAddress || 'Braga, Portugal'} · SAF RENT A CAR ERP 10.0`,
    14,
    pageHeight - 10
  );

  doc.save(`${filename}.pdf`);
}

export interface InspectionPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  inspectionNumber: string;
  inspectionType: 'delivery' | 'return';
  dateTime: string;
  vehiclePlate: string;
  vehicleLabel: string;
  contractNumber?: string;
  clientName?: string;
  driverName?: string;
  staffName: string;
  locationAddress?: string;
  odometerKm: number;
  fuelLevelPct: number;
  batteryLevelPct?: number;
  cleanlinessState: string;
  observations?: string;
  checklistRows: Array<{ item: string; status: string }>;
  damageRows: Array<{
    index: number;
    view: string;
    type: string;
    severity: string;
    description: string;
    source: string;
  }>;
  comparisonSummary?: {
    kmDriven: number;
    fuelDelta: number;
    newDamagesCount: number;
    preExistingDamagesCount?: number;
    regressedItems: string[];
  };
  version?: number;
  correctionReason?: string;
  correctedBy?: string;
  signedSnapshotHash?: string;
  damageMapPoints?: Array<{
    index: number;
    view: string;
    x: number;
    y: number;
    severity: string;
    preExisting?: boolean;
  }>;
  videoRefs?: Array<{
    name: string;
    zone: string;
    uploadedAt: string;
  }>;
  photos: Array<{ label: string; dataUrl: string }>;
  clientSignatureUrl?: string;
  staffSignatureUrl?: string;
}

export function exportInspectionPDF(filename: string, payload: InspectionPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const titleLabel =
    payload.inspectionType === 'delivery'
      ? 'RELATÓRIO DE VISTORIA DE ENTREGA (CHECK-OUT)'
      : 'RELATÓRIO DE VISTORIA DE DEVOLUÇÃO (CHECK-IN)';

  // Header
  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text(titleLabel, 14, 18);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF/CNPJ: ${payload.companyTaxId || '—'}`, 14, 24);
  doc.text(`Vistoria: ${payload.inspectionNumber}${payload.version ? ` (v${payload.version})` : ''}`, 196, 11, { align: 'right' });
  doc.text(`Data/Hora: ${payload.dateTime}`, 196, 18, { align: 'right' });
  if (payload.signedSnapshotHash) {
    doc.text(`Selo: ${payload.signedSnapshotHash}`, 196, 24, { align: 'right' });
  }

  // Operational summary box
  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 33, 182, 34, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`Viatura: ${payload.vehiclePlate} — ${payload.vehicleLabel}`, 18, 40);
  doc.setFontSize(8);
  doc.setTextColor(65, 65, 75);
  doc.text(
    `Contrato: ${payload.contractNumber || '—'}   |   Cliente: ${payload.clientName || '—'}   |   Motorista: ${payload.driverName || '—'}`,
    18,
    46
  );
  doc.text(
    `Funcionário: ${payload.staffName}   |   Localização: ${payload.locationAddress || '—'}`,
    18,
    52
  );
  doc.text(
    `Odómetro: ${payload.odometerKm} km   |   Combustível: ${payload.fuelLevelPct}%${
      payload.batteryLevelPct !== undefined ? `   |   Bateria EV: ${payload.batteryLevelPct}%` : ''
    }   |   Limpeza: ${payload.cleanlinessState}`,
    18,
    58
  );
  if (payload.comparisonSummary) {
    doc.setTextColor(154, 119, 50);
    doc.text(
      `Comparação vs. Entrega: +${payload.comparisonSummary.kmDriven} km | Combustível: ${payload.comparisonSummary.fuelDelta >= 0 ? '+' : ''}${payload.comparisonSummary.fuelDelta}% | Novos danos: ${payload.comparisonSummary.newDamagesCount}`,
      18,
      64
    );
  }

  let cursorY = 73;

  // Checklist table (2-column compact layout)
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text('1. Checklist de Inspeção', 14, cursorY);
  cursorY += 3;

  const half = Math.ceil(payload.checklistRows.length / 2);
  const pairedBody: string[][] = [];
  for (let i = 0; i < half; i++) {
    const left = payload.checklistRows[i];
    const right = payload.checklistRows[i + half];
    pairedBody.push([
      left?.item || '',
      left?.status || '',
      right?.item || '',
      right?.status || '',
    ]);
  }

  autoTable(doc, {
    startY: cursorY,
    head: [['Item', 'Estado', 'Item', 'Estado']],
    body: pairedBody,
    styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    margin: { left: 14, right: 14 },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 130) + 8;

  if (cursorY > 235) {
    doc.addPage();
    cursorY = 18;
  }

  // Damages table
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`2. Registo de Danos (${payload.damageRows.length})`, 14, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    head: [['#', 'Vista', 'Tipo de Dano', 'Gravidade', 'Descrição', 'Origem']],
    body:
      payload.damageRows.length > 0
        ? payload.damageRows.map((d) => [
            String(d.index),
            d.view,
            d.type,
            d.severity,
            d.description,
            d.source,
          ])
        : [['—', '—', 'Sem danos registados', '—', '—', '—']],
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    margin: { left: 14, right: 14 },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 180) + 7;

  if (payload.observations) {
    if (cursorY > 250) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(8.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Observações:', 14, cursorY);
    doc.setFontSize(8);
    doc.setTextColor(70, 70, 80);
    const obsLines = doc.splitTextToSize(payload.observations, 180);
    doc.text(obsLines, 14, cursorY + 4.5);
    cursorY += 6 + obsLines.length * 4;
  }

  // Vector Damage Map Diagram (all marked points plotted cleanly by view)
  if ((payload.damageMapPoints || []).length > 0) {
    if (cursorY > 215) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Mapa Visual de Danos (Coordenadas na Viatura)', 14, cursorY);
    cursorY += 4;
    const mapX = 14;
    const mapY = cursorY;
    const mapW = 182;
    const mapH = 38;
    doc.setDrawColor(180, 180, 190);
    doc.setFillColor(248, 248, 250);
    doc.roundedRect(mapX, mapY, mapW, mapH, 2, 2, 'FD');
    // Subtle schematic car outline inside box
    doc.setDrawColor(140, 140, 150);
    doc.roundedRect(mapX + 26, mapY + 7, mapW - 52, mapH - 14, 6, 6, 'S');
    doc.setFontSize(6.5);
    doc.setTextColor(120, 120, 130);
    doc.text('FRENTE', mapX + 6, mapY + 20);
    doc.text('TRASEIRA', mapX + mapW - 22, mapY + 20);
    doc.text('ESQ.', mapX + mapW / 2 - 4, mapY + 5);
    doc.text('DIR.', mapX + mapW / 2 - 4, mapY + mapH - 1.5);

    (payload.damageMapPoints || []).slice(0, 20).forEach((pt) => {
      const px = mapX + 28 + ((Math.min(100, Math.max(0, pt.x)) / 100) * (mapW - 56));
      const py = mapY + 9 + ((Math.min(100, Math.max(0, pt.y)) / 100) * (mapH - 18));
      if (pt.preExisting) {
        doc.setFillColor(100, 116, 139); // slate for pre-existing
      } else if (pt.severity === 'Grave') {
        doc.setFillColor(220, 38, 38); // red for severe new
      } else {
        doc.setFillColor(198, 161, 91); // gold for new
      }
      doc.circle(px, py, 2.4, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(6);
      doc.text(String(pt.index), px, py + 1.8, { align: 'center' });
    });
    cursorY += mapH + 6;
  }

  if (payload.correctionReason) {
    if (cursorY > 250) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(8);
    doc.setTextColor(154, 119, 50);
    doc.text(
      `Nova Versão Corrigida (v${payload.version || 2}) por ${payload.correctedBy || payload.staffName}: ${payload.correctionReason}`.slice(0, 160),
      14,
      cursorY
    );
    cursorY += 6;
  }

  // Photos section (up to 8 selected photos, 2 per row)
  if (payload.photos.length > 0) {
    if (cursorY > 210) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(`3. Registo Fotográfico Selecionado (${Math.min(8, payload.photos.length)})`, 14, cursorY);
    cursorY += 5;

    const validPhotos = payload.photos.filter((p) => p.dataUrl.startsWith('data:image/')).slice(0, 8);
    validPhotos.forEach((photo, idx) => {
      const col = idx % 2;
      if (col === 0 && idx > 0) cursorY += 52;
      if (cursorY > 235) {
        doc.addPage();
        cursorY = 18;
      }
      const x = col === 0 ? 14 : 108;
      try {
        const format = photo.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(photo.dataUrl, format, x, cursorY, 86, 44);
        doc.setFontSize(7);
        doc.setTextColor(90, 90, 100);
        doc.text(photo.label.slice(0, 48), x, cursorY + 48);
      } catch {
        // Skip unsupported image payload
      }
    });
    cursorY += 56;
  }

  // Video evidence list (videos available with authorized access in Vistorias e Anexos)
  if ((payload.videoRefs || []).length > 0) {
    if (cursorY > 245) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(9);
    doc.setTextColor(24, 24, 27);
    doc.text(`4. Registos em Vídeo Anexados (${payload.videoRefs!.length} — acesso autorizado no ERP)`, 14, cursorY);
    cursorY += 4.5;
    doc.setFontSize(7.5);
    doc.setTextColor(80, 80, 90);
    payload.videoRefs!.slice(0, 8).forEach((v, idx) => {
      doc.text(`${idx + 1}. [${v.zone}] ${v.name} · ${v.uploadedAt.slice(0, 16).replace('T', ' ')}`, 16, cursorY);
      cursorY += 4;
    });
    cursorY += 3;
  }

  // Signatures section
  if (cursorY > 235) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setDrawColor(210, 210, 215);
  doc.line(14, cursorY, 196, cursorY);
  cursorY += 6;
  doc.setFontSize(9);
  doc.setTextColor(24, 24, 27);
  doc.text('Assinatura do Cliente / Condutor', 14, cursorY);
  doc.text('Assinatura do Funcionário Responsável', 110, cursorY);
  cursorY += 3;

  doc.rect(14, cursorY, 84, 26);
  doc.rect(110, cursorY, 86, 26);

  if (payload.clientSignatureUrl?.startsWith('data:image/')) {
    try {
      doc.addImage(payload.clientSignatureUrl, 'PNG', 16, cursorY + 1, 80, 24);
    } catch {
      // ignore
    }
  }
  if (payload.staffSignatureUrl?.startsWith('data:image/')) {
    try {
      doc.addImage(payload.staffSignatureUrl, 'PNG', 112, cursorY + 1, 82, 24);
    } catch {
      // ignore
    }
  }

  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFontSize(7);
  doc.setTextColor(130, 130, 140);
  doc.text(
    `${payload.companyName} · ${payload.companyAddress || 'Braga, Portugal'} · SAF RENT A CAR ERP 10.0`,
    14,
    pageHeight - 10
  );

  doc.save(`${filename}.pdf`);
}

export interface ContractPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  companyLogoUrl?: string;
  contractNumber: string;
  templateName: string;
  templateVersion?: number;
  version: number;
  statusLabel: string;
  clientName: string;
  vehiclePlate: string;
  clauseBody: string;
  legalNotice: string;
  companyPhone?: string;
  companyEmail?: string;
  clientTaxId?: string;
  clientAddress?: string;
  clientPhone?: string;
  clientEmail?: string;
  clientLicense?: string;
  vehicleModel?: string;
  vehicleVin?: string;
  vehicleColor?: string;
  vehicleRegDate?: string;
  startDateTimeLabel?: string;
  returnDateTimeLabel?: string;
  startKmLabel?: string;
  fuelLevelOutLabel?: string;
  baseRentFormatted?: string;
  billingCycleLabel?: string;
  nextDueDateLabel?: string;
  vatFormatted?: string;
  totalWithVatFormatted?: string;
  depositFormatted?: string;
  fleetCardNumber?: string;
  franchiseFormatted?: string;
  indefiniteDuration?: boolean;
  signatureTypeLabel: string;
  signatureMetaNote?: string;
  clientSignatureUrl?: string;
  companySignatureUrl?: string;
  signedAt?: string;
  addenda?: Array<{ number: string; date: string; title: string; body: string; valueDeltaFormatted: string }>;
}

export function exportContractPDF(filename: string, payload: ContractPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Black & gold corporate header
  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 30, 'F');

  let textStartX = 14;
  if (payload.companyLogoUrl?.startsWith('data:image/')) {
    try {
      const fmt = payload.companyLogoUrl.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(payload.companyLogoUrl, fmt, 14, 5, 20, 20);
      textStartX = 38;
    } catch {
      // ignore invalid logo
    }
  }

  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13.5);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', textStartX, 11.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  const templateHeader = `${payload.templateName.toUpperCase()}${
    payload.templateVersion ? ` (v${payload.templateVersion})` : ''
  }`;
  doc.text(templateHeader.slice(0, 62), textStartX, 17.5);

  doc.setTextColor(185, 185, 192);
  doc.setFontSize(7);
  doc.text(
    `${payload.companyName} · NIF: ${payload.companyTaxId || '—'}${payload.companyPhone ? ` · Tel: ${payload.companyPhone}` : ''}`,
    textStartX,
    22.5
  );
  if (payload.companyAddress || payload.companyEmail) {
    doc.text(
      [payload.companyAddress, payload.companyEmail].filter(Boolean).join(' · ').slice(0, 95),
      textStartX,
      26.8
    );
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text(`CONTRATO N.º ${payload.contractNumber}`, 196, 11.5, { align: 'right' });
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(7.5);
  doc.text(`Doc v${payload.version} · ${payload.statusLabel}`, 196, 17.5, { align: 'right' });
  doc.setTextColor(185, 185, 192);
  doc.text(`Matrícula: ${payload.vehiclePlate}`, 196, 22.5, { align: 'right' });

  let cursorY = 34;

  // Structured Corporate Summary Tables ([1] CONTRATANTE + [2] DADOS DO CARRO / VALOR POR PERÍODO)
  if (payload.clientTaxId || payload.baseRentFormatted) {
    // Box [1] CONTRATANTE
    doc.setFillColor(246, 246, 248);
    doc.setDrawColor(198, 161, 91);
    doc.rect(14, cursorY, 182, 5.5, 'FD');
    doc.setTextColor(18, 18, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('[ 1 ] CONTRATANTE / MOTORISTA', 16, cursorY + 3.8);
    cursorY += 5.5;

    doc.setDrawColor(215, 215, 220);
    doc.rect(14, cursorY, 182, 16.5);
    doc.setFontSize(7.2);

    const drawPair = (label: string, val: string, x: number, y: number, maxW = 55) => {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(80, 80, 90);
      doc.text(label, x, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(20, 20, 24);
      const labelW = doc.getTextWidth(label) + 1.5;
      doc.text((val || '—').slice(0, Math.max(12, Math.floor(maxW / 1.5))), x + labelW, y);
    };

    drawPair('NOME:', payload.clientName || '—', 16, cursorY + 4.5, 110);
    drawPair('NIF:', payload.clientTaxId || '—', 142, cursorY + 4.5, 48);
    drawPair('MORADA:', payload.clientAddress || '—', 16, cursorY + 9.5, 165);
    drawPair('TELEMÓVEL:', payload.clientPhone || '—', 16, cursorY + 14.5, 45);
    drawPair('E-MAIL:', payload.clientEmail || '—', 72, cursorY + 14.5, 62);
    drawPair('CARTA COND.:', payload.clientLicense || '—', 142, cursorY + 14.5, 48);
    cursorY += 19;

    // Box [2] DADOS DO CARRO / VALOR POR PERÍODO
    doc.setFillColor(246, 246, 248);
    doc.setDrawColor(198, 161, 91);
    doc.rect(14, cursorY, 182, 5.5, 'FD');
    doc.setTextColor(18, 18, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('[ 2 ] DADOS DO CARRO / VALOR POR PERÍODO', 16, cursorY + 3.8);
    cursorY += 5.5;

    doc.setDrawColor(215, 215, 220);
    doc.rect(14, cursorY, 182, 33);
    doc.setFontSize(7.2);

    drawPair('MATRÍCULA:', payload.vehiclePlate || '—', 16, cursorY + 4.5, 44);
    drawPair('DATA MATRÍCULA:', payload.vehicleRegDate || '—', 72, cursorY + 4.5, 48);
    drawPair('COR:', payload.vehicleColor || '—', 142, cursorY + 4.5, 44);

    drawPair('MODELO:', payload.vehicleModel || '—', 16, cursorY + 9.3, 62);
    drawPair('CHASSIS:', payload.vehicleVin || '—', 84, cursorY + 9.3, 52);
    drawPair('KM SAÍDA:', payload.startKmLabel || '0', 148, cursorY + 9.3, 40);

    drawPair('DATA/H SAÍDA:', payload.startDateTimeLabel || '—', 16, cursorY + 14.1, 60);
    drawPair('DATA/H RETORNO:', payload.returnDateTimeLabel || '—', 84, cursorY + 14.1, 56);
    drawPair('COMB.:', payload.fuelLevelOutLabel || 'Cheio', 148, cursorY + 14.1, 42);

    drawPair('ALUGUER BASE:', payload.baseRentFormatted || '—', 16, cursorY + 18.9, 60);
    drawPair('PERIODICIDADE:', payload.billingCycleLabel || 'SEMANAL', 84, cursorY + 18.9, 52);
    drawPair('PRÓX. PGTO:', payload.nextDueDateLabel || '—', 148, cursorY + 18.9, 42);

    drawPair('IVA / TOTAL:', `${payload.vatFormatted || '0,00 €'} / ${payload.totalWithVatFormatted || '—'}`, 16, cursorY + 23.7, 60);
    drawPair('CARTÃO FROTA:', payload.fleetCardNumber || '—', 84, cursorY + 23.7, 56);
    drawPair('VLR CAUÇÃO:', payload.depositFormatted || '0,00 €', 148, cursorY + 23.7, 42);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(80, 80, 90);
    doc.text('SEGURO / FRANQUIA:', 16, cursorY + 29.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(24, 24, 27);
    doc.setFontSize(6.6);
    doc.text(
      `Participação obrigatória do locatário em caso de sinistro até ao limite de ${payload.franchiseFormatted || '1.200,00 €'} (franquia contratual).`,
      44,
      cursorY + 29.2
    );
    cursorY += 36;
  }

  // Legal notice banner (compact)
  doc.setFillColor(254, 249, 235);
  doc.setDrawColor(198, 161, 91);
  doc.roundedRect(14, cursorY, 182, 9.5, 1.2, 1.2, 'FD');
  doc.setTextColor(120, 88, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  const noticeLines = doc.splitTextToSize(payload.legalNotice, 176);
  doc.text(noticeLines.slice(0, 2), 17, cursorY + 3.8);
  cursorY += 14;

  // Contract Clauses Body with automatic pagination
  doc.setTextColor(24, 24, 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.7);
  const bodyLines = doc.splitTextToSize(payload.clauseBody || '', 182);
  for (const line of bodyLines) {
    if (cursorY > 274) {
      doc.addPage();
      cursorY = 18;
    }
    const isHeading =
      /^CLÁUSULA\s|^TERMO\s|^ACORDO\s|^ANEXO\s|^CONTRATO\s/i.test(line.trim());
    if (isHeading) {
      doc.setFont('helvetica', 'bold');
    } else {
      doc.setFont('helvetica', 'normal');
    }
    doc.text(line, 14, cursorY);
    cursorY += 4.35;
  }
  doc.setFont('helvetica', 'normal');

  // Addenda if present
  if (payload.addenda && payload.addenda.length > 0) {
    cursorY += 6;
    if (cursorY > 250) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(10);
    doc.setTextColor(154, 119, 50);
    doc.text('ADITAMENTOS CONTRATUAIS', 14, cursorY);
    cursorY += 5;

    for (const ad of payload.addenda) {
      if (cursorY > 255) {
        doc.addPage();
        cursorY = 18;
      }
      doc.setFontSize(8.5);
      doc.setTextColor(24, 24, 27);
      doc.text(`${ad.number} (${ad.date}) — ${ad.title} [${ad.valueDeltaFormatted}]`, 14, cursorY);
      cursorY += 4.5;
      doc.setFontSize(8);
      doc.setTextColor(70, 70, 80);
      const adLines = doc.splitTextToSize(ad.body, 180);
      for (const al of adLines) {
        if (cursorY > 272) {
          doc.addPage();
          cursorY = 18;
        }
        doc.text(al, 16, cursorY);
        cursorY += 4.2;
      }
      cursorY += 3;
    }
  }

  // Signature block
  cursorY += 8;
  if (cursorY > 225) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setDrawColor(210, 210, 215);
  doc.line(14, cursorY, 196, cursorY);
  cursorY += 5;

  doc.setFontSize(8);
  doc.setTextColor(120, 88, 28);
  doc.text(`Tipo de Assinatura: ${payload.signatureTypeLabel}`, 14, cursorY);
  if (payload.signatureMetaNote) {
    cursorY += 4;
    doc.setFontSize(7);
    doc.setTextColor(100, 100, 110);
    doc.text(payload.signatureMetaNote.slice(0, 140), 14, cursorY);
  }
  cursorY += 6;

  doc.setFontSize(8.5);
  doc.setTextColor(24, 24, 27);
  doc.text(`1.ª Outorgante (${payload.companyTradeName})`, 14, cursorY);
  doc.text(`2.º Outorgante (${payload.clientName})`, 110, cursorY);
  cursorY += 3;

  doc.rect(14, cursorY, 84, 28);
  doc.rect(110, cursorY, 86, 28);

  if (payload.companySignatureUrl?.startsWith('data:image/')) {
    try {
      doc.addImage(payload.companySignatureUrl, 'PNG', 16, cursorY + 2, 80, 24);
    } catch {
      // ignore
    }
  }
  if (payload.clientSignatureUrl?.startsWith('data:image/')) {
    try {
      doc.addImage(payload.clientSignatureUrl, 'PNG', 112, cursorY + 2, 82, 24);
    } catch {
      // ignore
    }
  }

  cursorY += 33;
  doc.setFontSize(7.5);
  doc.setTextColor(110, 110, 120);
  doc.text(
    `Assinado em: ${payload.signedAt || 'Pendente de assinatura'} · ${payload.companyAddress || 'Braga, Portugal'}`,
    14,
    cursorY
  );

  // Page footer on every page (matching official multi-page corporate format)
  const totalPages = doc.getNumberOfPages();
  const emittedAt = new Date().toLocaleString('pt-PT');
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(225, 225, 230);
    doc.line(14, 285, 196, 285);
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 130);
    doc.text(`Emissão: ${emittedAt} · ${payload.companyName}`, 14, 290);
    doc.text(`Página: ${p} de ${totalPages}`, 196, 290, { align: 'right' });
  }

  doc.save(`${filename}.pdf`);
}

// ==================== SECTION 11 & 12: FINANCIAL & DEPOSIT PDFS ====================

export interface PaymentReceiptPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  receiptNumber: string;
  transactionRef: string;
  invoiceNumber?: string;
  contractNumber?: string;
  clientName: string;
  clientTaxId?: string;
  description: string;
  paymentDate: string;
  paymentMethodLabel: string;
  amountPaidNow: number;
  totalDocumentAmount: number;
  totalPaidToDate: number;
  remainingBalance: number;
  notes?: string;
  formatMoney: (value: number) => string;
}

export function exportReceiptPDF(filename: string, payload: PaymentReceiptPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(14);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text('RECIBO DE PAGAMENTO', 14, 18.5);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF/CNPJ: ${payload.companyTaxId || '—'}`, 14, 24.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text(`Recibo N.º ${payload.receiptNumber}`, 196, 12, { align: 'right' });
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(8);
  doc.text(`Data: ${payload.paymentDate}`, 196, 18.5, { align: 'right' });

  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 34, 182, 32, 2, 2, 'FD');

  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`Recebemos de: ${payload.clientName}`, 18, 42);
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 90);
  doc.text(`NIF/CPF: ${payload.clientTaxId || '—'}   |   Ref. Movimento: ${payload.transactionRef}`, 18, 48.5);
  doc.text(
    `Fatura: ${payload.invoiceNumber || '—'}   |   Contrato: ${payload.contractNumber || '—'}   |   Método: ${payload.paymentMethodLabel}`,
    18,
    54.5
  );
  doc.text(`Descrição: ${payload.description}`, 18, 60.5);

  autoTable(doc, {
    startY: 74,
    head: [['Rubrica', 'Valor']],
    body: [
      ['Valor Total do Documento (c/ Juros e Descontos)', fmt(payload.totalDocumentAmount)],
      ['Valor Recebido neste Recibo', fmt(payload.amountPaidNow)],
      ['Total Pago Acumulado', fmt(payload.totalPaidToDate)],
      ['Saldo Pendente Remanescente', fmt(payload.remainingBalance)],
    ],
    styles: { fontSize: 9, cellPadding: 3.5, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    margin: { left: 14, right: 14 },
  });

  const endY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 10;
  if (payload.notes) {
    doc.setFontSize(8);
    doc.setTextColor(70, 70, 80);
    doc.text(`Observações: ${payload.notes}`, 14, endY);
  }

  doc.setFontSize(7.5);
  doc.setTextColor(130, 130, 140);
  doc.text(
    `${payload.companyName} · ${payload.companyAddress || 'Braga, Portugal'} · Emitido por SAF RENT A CAR ERP 10.0`,
    14,
    284
  );

  doc.save(`${filename}.pdf`);
}

export interface ClientStatementPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  clientName: string;
  clientTaxId?: string;
  clientEmail?: string;
  clientPhone?: string;
  totalBilled: number;
  totalPaid: number;
  totalOpen: number;
  totalOverdue: number;
  activeDepositsHeld: number;
  rows: Array<{
    date: string;
    dueDate: string;
    reference: string;
    description: string;
    total: number;
    paid: number;
    open: number;
    status: string;
  }>;
  formatMoney: (value: number) => string;
}

export function exportClientStatementPDF(filename: string, payload: ClientStatementPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13.5);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text('EXTRATO DE CONTA CORRENTE DE CLIENTE', 14, 18);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF/CNPJ: ${payload.companyTaxId || '—'}`, 14, 24);
  doc.text(`Emitido em: ${new Date().toLocaleDateString('pt-PT')}`, 196, 18, { align: 'right' });

  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 34, 182, 26, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(10);
  doc.text(payload.clientName, 18, 41);
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 90);
  doc.text(
    `NIF/CPF: ${payload.clientTaxId || '—'}   |   Tel.: ${payload.clientPhone || '—'}   |   Email: ${payload.clientEmail || '—'}`,
    18,
    47.5
  );
  doc.setTextColor(24, 24, 27);
  doc.text(
    `Faturado: ${fmt(payload.totalBilled)}   |   Pago: ${fmt(payload.totalPaid)}   |   Em Aberto: ${fmt(payload.totalOpen)}   |   Vencido: ${fmt(payload.totalOverdue)}`,
    18,
    54.5
  );

  autoTable(doc, {
    startY: 66,
    head: [['Data', 'Venc.', 'Referência', 'Descrição', 'Total', 'Pago', 'Em Aberto', 'Estado']],
    body:
      payload.rows.length > 0
        ? payload.rows.map((r) => [
            r.date,
            r.dueDate,
            r.reference,
            r.description,
            fmt(r.total),
            fmt(r.paid),
            fmt(r.open),
            r.status,
          ])
        : [['—', '—', '—', 'Sem movimentos financeiros registados', '—', '—', '—', '—']],
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    margin: { left: 14, right: 14 },
  });

  const endY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140) + 8;
  doc.setFillColor(254, 249, 235);
  doc.setDrawColor(198, 161, 91);
  doc.roundedRect(14, endY, 182, 12, 1.5, 1.5, 'FD');
  doc.setFontSize(8);
  doc.setTextColor(120, 88, 28);
  doc.text(
    `Cauções Reembolsáveis Retidas (não contabilizadas como faturação): ${fmt(payload.activeDepositsHeld)}`,
    18,
    endY + 7.5
  );

  doc.setFontSize(7);
  doc.setTextColor(130, 130, 140);
  doc.text(
    `${payload.companyName} · ${payload.companyAddress || 'Braga, Portugal'} · SAF RENT A CAR ERP 10.0`,
    14,
    286
  );

  doc.save(`${filename}.pdf`);
}

export interface OverdueReportPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  totalOverdueAmount: number;
  totalEstimatedInterest: number;
  buckets: Array<{ label: string; count: number; amount: number }>;
  rows: Array<{
    clientName: string;
    reference: string;
    dueDate: string;
    daysLate: number;
    openAmount: number;
    estimatedInterest: number;
    totalDue: number;
  }>;
  formatMoney: (value: number) => string;
}

export function exportOverdueReportPDF(filename: string, payload: OverdueReportPdfPayload): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 297, 25, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text('RELATÓRIO DE ATRASOS E COBRANÇAS (CONTAS A RECEBER)', 14, 18.5);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(8);
  doc.text(
    `Total em Atraso: ${fmt(payload.totalOverdueAmount)} · Juros Estimados: ${fmt(payload.totalEstimatedInterest)} · ${new Date().toLocaleDateString('pt-PT')}`,
    283,
    18.5,
    { align: 'right' }
  );

  autoTable(doc, {
    startY: 31,
    head: [['Escalão de Atraso', 'Documentos', 'Valor em Atraso']],
    body: payload.buckets.map((b) => [b.label, String(b.count), fmt(b.amount)]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    margin: { left: 14, right: 14 },
  });

  const nextY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 75) + 8;

  autoTable(doc, {
    startY: nextY,
    head: [['Cliente', 'Referência', 'Vencimento', 'Dias Atraso', 'Capital em Aberto', 'Juros Estimados', 'Total em Dívida']],
    body:
      payload.rows.length > 0
        ? payload.rows.map((r) => [
            r.clientName,
            r.reference,
            r.dueDate,
            `${r.daysLate} dias`,
            fmt(r.openAmount),
            fmt(r.estimatedInterest),
            fmt(r.totalDue),
          ])
        : [['—', 'Sem títulos em atraso', '—', '—', '—', '—', '—']],
    styles: { fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    margin: { left: 14, right: 14 },
  });

  doc.save(`${filename}.pdf`);
}

export interface DepositReceiptPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  depositNumber: string;
  clientName: string;
  vehiclePlate?: string;
  contractNumber?: string;
  modeLabel: string;
  statusLabel: string;
  paymentMethodLabel: string;
  receivedDate: string;
  returnAfterDays: number;
  expectedRefundDate: string;
  refundedDate?: string;
  amount: number;
  deductedAmount: number;
  refundedAmount: number;
  remainingAmount: number;
  adminApprovalStatus: string;
  adminApprovedBy?: string;
  adminApprovedAt?: string;
  deductions: Array<{ date: string; reason: string; description: string; justification: string; amount: number }>;
  formatMoney: (value: number) => string;
}

export function exportDepositReceiptPDF(filename: string, payload: DepositReceiptPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13.5);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text('COMPROVATIVO DE GESTÃO DE CAUÇÃO', 14, 18.5);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF/CNPJ: ${payload.companyTaxId || '—'}`, 14, 24.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.text(`Caução N.º ${payload.depositNumber}`, 196, 12, { align: 'right' });
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(8);
  doc.text(`Estado: ${payload.statusLabel}`, 196, 18.5, { align: 'right' });

  doc.setFillColor(254, 249, 235);
  doc.setDrawColor(198, 161, 91);
  doc.roundedRect(14, 33, 182, 10, 1.5, 1.5, 'FD');
  doc.setFontSize(7.5);
  doc.setTextColor(120, 88, 28);
  doc.text(
    'AVISO CONTABILÍSTICO: Caução reembolsável mantida em conta de garantia — NÃO contabilizada como faturação.',
    18,
    39.2
  );

  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 47, 182, 30, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`Cliente: ${payload.clientName}`, 18, 54);
  doc.setFontSize(8);
  doc.setTextColor(75, 75, 85);
  doc.text(
    `Modalidade: ${payload.modeLabel}   |   Método: ${payload.paymentMethodLabel}   |   Viatura: ${payload.vehiclePlate || '—'}   |   Contrato: ${payload.contractNumber || '—'}`,
    18,
    60.5
  );
  doc.text(
    `Recebida em: ${payload.receivedDate}   |   Prazo Devolução: ${payload.returnAfterDays} dias   |   Prevista: ${payload.expectedRefundDate}${payload.refundedDate ? `   |   Devolvida: ${payload.refundedDate}` : ''}`,
    18,
    66.5
  );
  doc.text(
    `Aprovação Administrador: ${payload.adminApprovalStatus}${payload.adminApprovedBy ? ` (${payload.adminApprovedBy} em ${payload.adminApprovedAt || ''})` : ''}`,
    18,
    72.5
  );

  autoTable(doc, {
    startY: 83,
    head: [['Resumo Financeiro da Caução', 'Valor']],
    body: [
      ['Valor Inicial da Caução', fmt(payload.amount)],
      ['Total de Descontos Justificados', fmt(payload.deductedAmount)],
      ['Valor Devolvido ao Cliente', fmt(payload.refundedAmount)],
      ['Saldo Remanescente em Garantia', fmt(payload.remainingAmount)],
    ],
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    margin: { left: 14, right: 14 },
  });

  const nextY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 130) + 8;

  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text('Descontos Justificados (Danos, Multas, Portagens, Outros)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Data', 'Motivo', 'Descrição', 'Justificação', 'Valor']],
    body:
      payload.deductions.length > 0
        ? payload.deductions.map((d) => [d.date, d.reason, d.description, d.justification, fmt(d.amount)])
        : [['—', '—', 'Sem descontos aplicados', '—', fmt(0)]],
    styles: { fontSize: 7.5, cellPadding: 2.2 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    columnStyles: { 4: { halign: 'right' } },
    margin: { left: 14, right: 14 },
  });

  doc.setFontSize(7);
  doc.setTextColor(130, 130, 140);
  doc.text(
    `${payload.companyName} · ${payload.companyAddress || 'Braga, Portugal'} · SAF RENT A CAR ERP 10.0`,
    14,
    286
  );

  doc.save(`${filename}.pdf`);
}

// ==================================================
// SECTION 13–15: INVOICE PDF (QR + DEMO WATERMARK), DRE PDF, ACCOUNTANT BUNDLE EXCEL
// ==================================================

export async function exportInvoicePDF(
  invoice: InvoiceDocument,
  company: CompanyConfig,
  currency: string = 'EUR'
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const safeCurrency = currency === 'BRL' || currency === 'USD' ? currency : 'EUR';
  const locale = safeCurrency === 'BRL' ? 'pt-BR' : 'pt-PT';
  const fmt = (val: number) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: safeCurrency }).format(val || 0);

  const meta = INVOICE_DOC_META[invoice.docType];
  const isDemo = invoice.fiscalMode !== 'certified_api';

  // Dark premium header
  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 36, 'F');
  doc.setFillColor(198, 161, 91);
  doc.rect(0, 36, 210, 1.4, 'F');

  doc.setTextColor(198, 161, 91);
  doc.setFontSize(14);
  doc.text(company.tradeName || company.companyName || 'SAF Rent a Car', 14, 14);
  doc.setTextColor(235, 235, 240);
  doc.setFontSize(8);
  doc.text(company.companyName || '', 14, 20);
  doc.text(
    `NIF/NIPC: ${company.taxId || '—'}  ·  ${company.address || ''} ${company.postalCode || ''} ${company.city || ''}`.trim(),
    14,
    25.5
  );
  doc.text(
    `Tel: ${company.phone || '—'}  ·  ${company.email || '—'}  ·  IBAN: ${company.iban || '—'}`,
    14,
    31
  );

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11.5);
  doc.text(meta.label.toUpperCase(), 196, 14, { align: 'right' });
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(10.5);
  doc.text(invoice.documentNumber, 196, 21, { align: 'right' });
  doc.setTextColor(210, 210, 220);
  doc.setFontSize(7.5);
  doc.text(`Emissão: ${invoice.issueDate}   Venc.: ${invoice.dueDate || '—'}`, 196, 27, {
    align: 'right',
  });
  doc.text(`ATCUD: ${invoice.atcud || 'DEMO-0'}`, 196, 32, { align: 'right' });

  let cursorY = 43;
  if (isDemo) {
    doc.setFillColor(185, 28, 28);
    doc.rect(14, cursorY, 182, 8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8.5);
    doc.text(
      'MODO DE TESTES — DOCUMENTO DE DEMONSTRAÇÃO SEM VALIDADE FISCAL (AT)',
      105,
      cursorY + 5.2,
      { align: 'center' }
    );
    cursorY += 12;
  }

  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, cursorY, 118, 30, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`Cliente: ${invoice.clientName}`, 18, cursorY + 7);
  doc.setFontSize(8);
  doc.setTextColor(75, 75, 85);
  doc.text(`NIF / Contribuinte: ${invoice.clientTaxId || 'Consumidor Final'}`, 18, cursorY + 13);
  doc.text(`Morada: ${invoice.clientAddress || '—'}`, 18, cursorY + 19);
  doc.text(
    `E-mail: ${invoice.clientEmail || '—'}   |   Viatura: ${invoice.vehiclePlate || '—'}   |   Contrato: ${invoice.contractNumber || '—'}`,
    18,
    cursorY + 25
  );

  doc.roundedRect(136, cursorY, 60, 30, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(8);
  doc.text(`Estado: ${invoice.status.toUpperCase()}`, 140, cursorY + 7);
  doc.setTextColor(75, 75, 85);
  doc.text(`Competência: ${invoice.competenceDate}`, 140, cursorY + 13);
  doc.text(`Método: ${invoice.paymentMethod}`, 140, cursorY + 19);
  doc.text(`Comunicação AT: ${invoice.atCommunicationStatus}`, 140, cursorY + 25);

  cursorY += 35;

  if (
    invoice.transportDetails &&
    (invoice.docType === 'delivery_guide' || invoice.docType === 'transport_guide')
  ) {
    doc.setFillColor(245, 243, 238);
    doc.roundedRect(14, cursorY, 182, 16, 2, 2, 'FD');
    doc.setFontSize(7.8);
    doc.setTextColor(40, 40, 45);
    doc.text(
      `Carga: ${invoice.transportDetails.loadingAddress || '—'} (${invoice.transportDetails.loadingDateTime || '—'})  →  Descarga: ${invoice.transportDetails.unloadingAddress || '—'}`,
      18,
      cursorY + 6.5
    );
    doc.text(
      `Matrícula Transporte: ${invoice.transportDetails.vehiclePlate || '—'}   |   Código AT Transporte: ${invoice.transportDetails.atTransportCode || 'Modo Testes'}`,
      18,
      cursorY + 12.5
    );
    cursorY += 20;
  }

  autoTable(doc, {
    startY: cursorY,
    head: [['Descrição', 'Qtd', 'Preço Unit.', 'Desc.%', 'IVA%', 'Líquido', 'Total']],
    body: invoice.items.map((line) => [
      line.description + (line.vatExemptionReason ? `\n[${line.vatExemptionReason}]` : ''),
      String(line.quantity),
      fmt(line.unitPrice),
      `${line.discountPct || 0}%`,
      `${line.vatRate}%`,
      fmt(line.netTotal),
      fmt(line.grossTotal),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  const afterTableY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140) + 8;

  let qrDataUrl = '';
  if (invoice.qrPayload) {
    try {
      qrDataUrl = await QRCode.toDataURL(invoice.qrPayload, {
        width: 180,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
    } catch {
      qrDataUrl = '';
    }
  }

  if (qrDataUrl && afterTableY < 225) {
    doc.addImage(qrDataUrl, 'PNG', 14, afterTableY, 32, 32);
    doc.setFontSize(7);
    doc.setTextColor(90, 90, 100);
    doc.text(`ATCUD: ${invoice.atcud || 'DEMO-0'}`, 14, afterTableY + 36);
    doc.text(
      isDemo ? 'QR Code de Demonstração (Não Certificado)' : 'Processado por programa certificado AT',
      14,
      afterTableY + 40
    );
  }

  autoTable(doc, {
    startY: afterTableY,
    body: [
      ['Base Tributável (sem IVA)', fmt(invoice.subtotalNet)],
      ['Descontos Comerciais', fmt(invoice.totalDiscount)],
      ['Total IVA', fmt(invoice.totalVat)],
      ['TOTAL DO DOCUMENTO', fmt(invoice.totalGross)],
      ['Valor Pago', fmt(invoice.paidAmount)],
      ['Valor em Dívida', fmt(invoice.pendingAmount)],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.4 },
    columnStyles: {
      0: { fontStyle: 'bold', textColor: [50, 50, 60] },
      1: { halign: 'right', fontStyle: 'bold', textColor: [24, 24, 27] },
    },
    margin: { left: 112, right: 14 },
  });

  if (invoice.notes) {
    const notesY = Math.min(258, afterTableY + 48);
    doc.setFontSize(7.5);
    doc.setTextColor(80, 80, 90);
    doc.text(`Observações: ${invoice.notes.slice(0, 180)}`, 14, notesY);
  }

  if (isDemo) {
    doc.setTextColor(220, 38, 38);
    doc.setFontSize(22);
    doc.text('MODO DE TESTES — SEM VALIDADE FISCAL', 30, 175, { angle: 32 });
  }

  doc.setFontSize(7);
  doc.setTextColor(130, 130, 140);
  doc.text(
    `${company.companyName} · NIF ${company.taxId || '—'} · SAF RENT A CAR ERP 10.0 · ${isDemo ? 'DEMONSTRAÇÃO SEM VALIDADE FISCAL' : `Fornecedor: ${invoice.provider}`}`,
    14,
    287
  );

  doc.save(`${invoice.documentNumber.replace(/[^\w.-]/g, '_')}.pdf`);
}

export function exportDrePDF(
  report: DreReport,
  company: CompanyConfig,
  filterSummary: string,
  currency: string = 'EUR'
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const safeCurrency = currency === 'BRL' || currency === 'USD' ? currency : 'EUR';
  const locale = safeCurrency === 'BRL' ? 'pt-BR' : 'pt-PT';
  const fmt = (val: number) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: safeCurrency }).format(val || 0);

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 32, 'F');
  doc.setFillColor(198, 161, 91);
  doc.rect(0, 32, 210, 1.3, 'F');

  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13);
  doc.text('DRE INTELIGENTE — DEMONSTRAÇÃO DOS RESULTADOS', 14, 13);
  doc.setTextColor(235, 235, 240);
  doc.setFontSize(8.5);
  doc.text(`${company.companyName} (NIF: ${company.taxId || '—'})  ·  Regime de Competência`, 14, 20);
  doc.text(`Período: ${report.periodStart} → ${report.periodEnd}  ·  Filtros: ${filterSummary}`, 14, 26);

  autoTable(doc, {
    startY: 38,
    head: [['Rubrica Contabilística (DRE)', 'Valor', '% Rec. Líq.', 'Registos']],
    body: report.lines.map((line) => [
      line.label,
      line.isPercentage ? `${line.value.toFixed(2)}%` : fmt(line.value),
      line.isPercentage ? '—' : `${line.pctOfNetRevenue.toFixed(1)}%`,
      line.isSubtotal || line.isPercentage ? '—' : String(line.sources.length),
    ]),
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
    },
    didParseCell: (data) => {
      const rowLine = report.lines[data.row.index];
      if (data.section === 'body' && rowLine?.isSubtotal) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [245, 243, 238];
      }
    },
    margin: { left: 14, right: 14 },
  });

  const nextY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 220) + 6;
  if (nextY < 252) {
    autoTable(doc, {
      startY: nextY,
      head: [['Reconciliação: Resultado Contabilístico vs. Fluxo de Caixa Realizado', 'Valor']],
      body: [
        ['Resultado Líquido Contabilístico (Competência)', fmt(report.cashBridge.accountingNetIncome)],
        ['(+) Depreciações sem Saída de Caixa', fmt(report.cashBridge.nonCashDepreciation)],
        ['(-) Amortização de Capital de Financiamentos (Caixa)', fmt(-report.cashBridge.financingPrincipalOutflow)],
        ['(±) Efeito de Competência / Créditos & Dívidas', fmt(report.cashBridge.accrualTimingDelta)],
        ['= Fluxo de Caixa Líquido Realizado no Período', fmt(report.cashBridge.realizedCashFlowNet)],
        ['Cauções Reembolsáveis (Excluídas da DRE)', fmt(report.cashBridge.depositsMovementExcluded)],
      ],
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });
  }

  doc.setFontSize(7);
  doc.setTextColor(130, 130, 140);
  doc.text(`Emitido em ${new Date().toLocaleString('pt-PT')} · SAF RENT A CAR ERP 10.0`, 14, 287);
  doc.save(`DRE_${report.periodStart}_${report.periodEnd}.pdf`);
}

export function exportAccountantBundleExcel(payload: {
  company: CompanyConfig;
  periodLabel: string;
  accounts: SncAccount[];
  entries: JournalEntry[];
  trialBalance: Array<{
    code: string;
    name: string;
    sncClass: number;
    debit: number;
    credit: number;
    debitBalance: number;
    creditBalance: number;
  }>;
  vatSummary: {
    vatCollected: number;
    vatDeductible: number;
    vatPayable: number;
  };
}): void {
  const wb = XLSX.utils.book_new();

  const diaryRows: Record<string, string | number>[] = [];
  for (const entry of payload.entries) {
    for (const line of entry.lines) {
      diaryRows.push({
        'Nº Lançamento': entry.entryNumber,
        Data: entry.date,
        Competência: entry.competenceDate,
        Estado: entry.status,
        Diário: entry.journalType,
        Documento: entry.documentRef || '',
        Conta: line.accountCode,
        'Designação Conta': line.accountName,
        'Centro de Custo': line.costCenterName || '',
        Matrícula: line.vehiclePlate || '',
        Descrição: line.memo || entry.description,
        Débito: Number(line.debit.toFixed(2)),
        Crédito: Number(line.credit.toFixed(2)),
      });
    }
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(diaryRows.length ? diaryRows : [{ Aviso: 'Sem lançamentos no período' }]),
    'Diario'
  );

  const tbRows = payload.trialBalance.map((r) => ({
    Classe: r.sncClass,
    Conta: r.code,
    Designação: r.name,
    'Total Débitos': Number(r.debit.toFixed(2)),
    'Total Créditos': Number(r.credit.toFixed(2)),
    'Saldo Devedor': Number(r.debitBalance.toFixed(2)),
    'Saldo Credor': Number(r.creditBalance.toFixed(2)),
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(tbRows.length ? tbRows : [{ Aviso: 'Sem movimentos' }]),
    'Balancete'
  );

  const vatRows = [
    { Rubrica: 'Empresa', Valor: payload.company.companyName },
    { Rubrica: 'NIF/NIPC', Valor: payload.company.taxId || '' },
    { Rubrica: 'Período', Valor: payload.periodLabel },
    { Rubrica: 'IVA Liquidado (2433)', Valor: Number(payload.vatSummary.vatCollected.toFixed(2)) },
    { Rubrica: 'IVA Dedutível (2432)', Valor: Number(payload.vatSummary.vatDeductible.toFixed(2)) },
    {
      Rubrica: payload.vatSummary.vatPayable >= 0 ? 'IVA a Entregar ao Estado' : 'IVA a Recuperar',
      Valor: Number(Math.abs(payload.vatSummary.vatPayable).toFixed(2)),
    },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vatRows), 'Apuramento_IVA');

  const sncRows = payload.accounts.map((a) => ({
    Classe: a.sncClass,
    Código: a.code,
    Designação: a.name,
    Tipo: a.accountType,
    Natureza: a.defaultNature,
    'Conta Resumo': a.isSummary ? 'Sim' : 'Não',
    'Validado Contabilista': a.accountantValidated ? 'Sim' : 'Pendente',
    'Grupo DRE': a.dreLineKey || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sncRows), 'Plano_Contas_SNC');

  const safePeriod = payload.periodLabel.replace(/[^\w.-]/g, '_');
  XLSX.writeFile(wb, `Contabilidade_SNC_${safePeriod}.xlsx`);
}

// ==================================================
// RELATÓRIOS UNIFICADOS (PDF / EXCEL / CSV COM FILTROS, PERÍODO E DATA/HORA)
// ==================================================

export interface StructuredReportExportTable {
  headers: string[];
  rows: Array<Array<string | number>>;
  summaryRow: Array<string | number>;
}

export function buildStructuredReportTableData(
  report: ComputedReportResult,
  formatMoney: (value: number) => string
): StructuredReportExportTable {
  const headers = report.columns.map((c) => c.label);
  const formatCell = (val: string | number | null | undefined, type: string): string | number => {
    if (val === null || val === undefined) return '—';
    if (type === 'money' && typeof val === 'number') return formatMoney(val);
    if (type === 'percent' && typeof val === 'number') return `${val.toFixed(1)}%`;
    return val;
  };

  const rows = report.rows.map((row) =>
    report.columns.map((col) => formatCell(row.values[col.key], col.type))
  );

  const hasSummary = Object.keys(report.summaryTotals || {}).length > 0;
  const summaryRow = hasSummary
    ? report.columns.map((col, idx) => {
        const val = report.summaryTotals[col.key];
        if (val !== undefined && val !== null) return formatCell(val, col.type);
        return idx === 0 ? 'Totais' : '';
      })
    : [];

  return { headers, rows, summaryRow };
}

export function exportStructuredReportCSV(
  filename: string,
  report: ComputedReportResult,
  formatMoney: (value: number) => string
): void {
  const table = buildStructuredReportTableData(report, formatMoney);
  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const metaLines = [
    `Relatório;${escapeCsv(report.title)}`,
    `Período;${escapeCsv(`${report.periodStart} a ${report.periodEnd}`)}`,
    `Base de Data;${escapeCsv(report.dateBasisLabel)}`,
    `Filtros;${escapeCsv(report.appliedFiltersSummary.join(' | '))}`,
    `Gerado em;${escapeCsv(new Date(report.generatedAt).toLocaleString('pt-PT'))}`,
    '',
  ];

  const lines = [
    ...metaLines,
    table.headers.map(escapeCsv).join(';'),
    ...table.rows.map((r) => r.map(escapeCsv).join(';')),
  ];
  if (table.summaryRow.length > 0) {
    lines.push(table.summaryRow.map(escapeCsv).join(';'));
  }

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportStructuredReportExcel(
  filename: string,
  report: ComputedReportResult,
  company: CompanyConfig | undefined,
  formatMoney: (value: number) => string
): void {
  const wb = XLSX.utils.book_new();
  const table = buildStructuredReportTableData(report, formatMoney);

  // Sheet 1: Metadados & KPIs
  const metaRows: Array<Record<string, string | number>> = [
    { Campo: 'Empresa', Valor: company?.companyName || 'SAF Rent a Car' },
    { Campo: 'NIF/NIPC', Valor: company?.taxId || '—' },
    { Campo: 'Relatório', Valor: report.title },
    { Campo: 'Período', Valor: `${report.periodStart} a ${report.periodEnd}` },
    { Campo: 'Base de Data', Valor: report.dateBasisLabel },
    { Campo: 'Filtros Aplicados', Valor: report.appliedFiltersSummary.join(' | ') },
    { Campo: 'Gerado em', Valor: new Date(report.generatedAt).toLocaleString('pt-PT') },
    { Campo: 'Movimentos Pendentes', Valor: report.pendingValidation.label },
  ];
  for (const kpi of report.kpis) {
    metaRows.push({
      Campo: `KPI — ${kpi.label}`,
      Valor: kpi.restricted
        ? 'Restrito'
        : kpi.value === null || kpi.value === undefined
          ? '—'
          : kpi.valueType === 'money' && typeof kpi.value === 'number'
            ? formatMoney(kpi.value)
            : kpi.valueType === 'percent' && typeof kpi.value === 'number'
              ? `${kpi.value}%`
              : kpi.value,
    });
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(metaRows), 'Resumo_Filtros');

  // Sheet 2: Tabela Principal (exact same order & values as screen)
  const mainAoA: Array<Array<string | number>> = [table.headers, ...table.rows];
  if (table.summaryRow.length > 0) mainAoA.push(table.summaryRow);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mainAoA), 'Dados_Relatorio');

  // Additional Sub-sections
  report.subSections.forEach((sub, idx) => {
    const subHeaders = sub.columns.map((c) => c.label);
    const subRows = sub.rows.map((r) =>
      sub.columns.map((c) => {
        const v = r.values[c.key];
        if (v === null || v === undefined) return '—';
        if (c.type === 'money' && typeof v === 'number') return formatMoney(v);
        if (c.type === 'percent' && typeof v === 'number') return `${v.toFixed(1)}%`;
        return v;
      })
    );
    const sheetTitle = `${idx + 1}_${sub.title.replace(/[^\w]/g, '_')}`.slice(0, 31);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([subHeaders, ...subRows]), sheetTitle);
  });

  XLSX.writeFile(wb, `${filename}.xlsx`);
}

export function exportStructuredReportPDF(
  filename: string,
  report: ComputedReportResult,
  company: CompanyConfig | undefined,
  formatMoney: (value: number) => string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const table = buildStructuredReportTableData(report, formatMoney);

  // Header
  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 297, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13);
  doc.text(company?.tradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10.5);
  doc.text(report.title.toUpperCase(), 14, 18.5);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(
    `${company?.companyName || 'SAF Rent a Car'} · NIF: ${company?.taxId || '—'} · Base: ${report.dateBasisLabel}`,
    14,
    24.5
  );
  doc.text(`Período: ${report.periodStart} a ${report.periodEnd}`, 283, 11, { align: 'right' });
  doc.text(`Gerado em: ${new Date(report.generatedAt).toLocaleString('pt-PT')}`, 283, 18.5, { align: 'right' });

  // Filters line
  doc.setTextColor(70, 70, 80);
  doc.setFontSize(7.2);
  const filterLine = doc.splitTextToSize(`Filtros: ${report.appliedFiltersSummary.join(' · ')}`, 268);
  doc.text(filterLine, 14, 34);

  let cursorY = 36 + filterLine.length * 3.5;

  // Main table
  const bodyRows = table.summaryRow.length > 0 ? [...table.rows, table.summaryRow] : table.rows;
  autoTable(doc, {
    startY: cursorY,
    head: [table.headers],
    body: bodyRows.length > 0 ? bodyRows.map((r) => r.map((c) => String(c))) : [['Sem registos para os filtros selecionados']],
    styles: { fontSize: 7.2, cellPadding: 2, textColor: [24, 24, 27] },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 248, 250] },
    margin: { left: 14, right: 14 },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 8;

  // Sub-sections
  for (const sub of report.subSections) {
    if (cursorY > 165) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(sub.title, 14, cursorY);
    cursorY += 3;
    autoTable(doc, {
      startY: cursorY,
      head: [sub.columns.map((c) => c.label)],
      body:
        sub.rows.length > 0
          ? sub.rows.map((r) =>
              sub.columns.map((c) => {
                const v = r.values[c.key];
                if (v === null || v === undefined) return '—';
                if (c.type === 'money' && typeof v === 'number') return formatMoney(v);
                if (c.type === 'percent' && typeof v === 'number') return `${v.toFixed(1)}%`;
                return String(v);
              })
            )
          : [['Sem registos']],
      styles: { fontSize: 7, cellPadding: 1.8, textColor: [24, 24, 27] },
      headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
      margin: { left: 14, right: 14 },
    });
    cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || cursorY + 25) + 8;
  }

  doc.save(`${filename}.pdf`);
}

// ==================================================
// FICHA PDF DE ORDEM DE OFICINA E MANUTENÇÃO
// ==================================================

export interface WorkOrderPdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  orderNumber: string;
  statusLabel: string;
  vehiclePlate: string;
  vehicleLabel: string;
  workshopLabel: string;
  responsibleName: string;
  entryDateTime: string;
  exitDateTime?: string;
  entryKm: number;
  exitKm?: number;
  kmDriven?: number;
  downtimeFormatted: string;
  reportedFault?: string;
  diagnosis?: string;
  workPerformed?: string;
  roadTestNotes?: string;
  releasedBy?: string;
  canViewCosts: boolean;
  partsRows: Array<{ sku: string; name: string; qty: number; unitCost: number; total: number; warranty?: string }>;
  serviceRows: Array<{ description: string; mode: string; executor: string; hoursOrFixed: string; total: number }>;
  partsTotal: number;
  internalLaborTotal: number;
  externalServicesTotal: number;
  grandTotal: number;
  photos: Array<{ label: string; dataUrl: string }>;
  formatMoney: (value: number) => string;
}

export function exportWorkOrderPDF(filename: string, payload: WorkOrderPdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13.5);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text('ORDEM DE OFICINA E MANUTENÇÃO', 14, 18.5);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF: ${payload.companyTaxId || '—'}`, 14, 24.5);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9.5);
  doc.text(`N.º ${payload.orderNumber}`, 196, 11.5, { align: 'right' });
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(8);
  doc.text(`Estado: ${payload.statusLabel}`, 196, 18.5, { align: 'right' });

  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 33, 182, 34, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`Viatura: ${payload.vehiclePlate} — ${payload.vehicleLabel}`, 18, 40);
  doc.setFontSize(8);
  doc.setTextColor(70, 70, 80);
  doc.text(`Oficina / Fornecedor: ${payload.workshopLabel}   |   Responsável: ${payload.responsibleName}`, 18, 46.5);
  doc.text(`Entrada: ${payload.entryDateTime} (${payload.entryKm} km)   |   Saída: ${payload.exitDateTime || 'Em curso'}${payload.exitKm !== undefined ? ` (${payload.exitKm} km)` : ''}`, 18, 53);
  doc.text(`Imobilização: ${payload.downtimeFormatted}   |   Distância percorrida: ${payload.kmDriven !== undefined ? `${payload.kmDriven} km` : '—'}   |   Libertação: ${payload.releasedBy || '—'}`, 18, 59.5);

  let y = 74;
  const writeBlock = (title: string, text?: string) => {
    if (!text) return;
    doc.setFontSize(8.5);
    doc.setTextColor(24, 24, 27);
    doc.text(title, 14, y);
    y += 4.2;
    doc.setFontSize(8);
    doc.setTextColor(75, 75, 85);
    const lines = doc.splitTextToSize(text, 180);
    doc.text(lines, 14, y);
    y += lines.length * 4 + 3;
  };

  writeBlock('Avaria / Motivo Reportado:', payload.reportedFault);
  writeBlock('Diagnóstico Técnico:', payload.diagnosis);
  writeBlock('Trabalhos Executados:', payload.workPerformed);
  writeBlock('Teste de Estrada e Observações:', payload.roadTestNotes);

  // Parts table
  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text('Peças e Materiais Aplicados', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [payload.canViewCosts ? ['SKU/Ref.', 'Peça', 'Qtd', 'Unitário', 'Total', 'Garantia'] : ['SKU/Ref.', 'Peça', 'Qtd', 'Garantia']],
    body:
      payload.partsRows.length > 0
        ? payload.partsRows.map((p) =>
            payload.canViewCosts
              ? [p.sku || '—', p.name, String(p.qty), fmt(p.unitCost), fmt(p.total), p.warranty || '—']
              : [p.sku || '—', p.name, String(p.qty), p.warranty || '—']
          )
        : [[payload.canViewCosts ? '—' : '—', 'Sem peças aplicadas', '—', ...(payload.canViewCosts ? ['—', '—', '—'] : ['—'])]],
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    margin: { left: 14, right: 14 },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 25) + 7;

  // Services table
  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text('Serviços e Mão de Obra', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [payload.canViewCosts ? ['Serviço', 'Regime', 'Técnico/Oficina', 'Horas/Fixo', 'Total'] : ['Serviço', 'Regime', 'Técnico/Oficina', 'Horas/Fixo']],
    body:
      payload.serviceRows.length > 0
        ? payload.serviceRows.map((s) =>
            payload.canViewCosts
              ? [s.description, s.mode, s.executor, s.hoursOrFixed, fmt(s.total)]
              : [s.description, s.mode, s.executor, s.hoursOrFixed]
          )
        : [['Sem serviços registados', '—', '—', '—', ...(payload.canViewCosts ? ['—'] : [])]],
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    margin: { left: 14, right: 14 },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 25) + 7;

  if (payload.canViewCosts) {
    autoTable(doc, {
      startY: y,
      head: [['Resumo de Custos da Ordem', 'Valor']],
      body: [
        ['Total Materiais / Peças', fmt(payload.partsTotal)],
        ['Total Mão de Obra Interna', fmt(payload.internalLaborTotal)],
        ['Total Serviços Externos', fmt(payload.externalServicesTotal)],
        ['CUSTO TOTAL DA ORDEM', fmt(payload.grandTotal)],
      ],
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 30) + 7;
  }

  // Selected photos
  const validPhotos = payload.photos.filter((p) => p.dataUrl.startsWith('data:image/')).slice(0, 6);
  if (validPhotos.length > 0) {
    if (y > 215) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(9.5);
    doc.setTextColor(24, 24, 27);
    doc.text(`Fotos Selecionadas (${validPhotos.length})`, 14, y);
    y += 5;
    validPhotos.forEach((photo, idx) => {
      const col = idx % 2;
      if (col === 0 && idx > 0) y += 50;
      if (y > 235) {
        doc.addPage();
        y = 18;
      }
      const x = col === 0 ? 14 : 108;
      try {
        const format = photo.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(photo.dataUrl, format, x, y, 86, 42);
        doc.setFontSize(7);
        doc.setTextColor(90, 90, 100);
        doc.text(photo.label.slice(0, 48), x, y + 46);
      } catch {
        // skip unsupported image
      }
    });
  }

  doc.save(`${filename}.pdf`);
}

// ==================================================
// CONTRATO / RESUMO PDF DE VENDA SEMINOVOS
// ==================================================

export interface SeminovosSalePdfPayload {
  companyName: string;
  companyTradeName: string;
  companyTaxId: string;
  companyAddress: string;
  dealNumber: string;
  saleDate: string;
  vehiclePlate: string;
  vehicleLabel: string;
  vin?: string;
  km: number;
  buyerName: string;
  buyerNif?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  agreedPrice: number;
  discountAmount: number;
  tradeInLabel?: string;
  tradeInValue: number;
  reservationDeposit: number;
  remainingBalance: number;
  paymentModeLabel: string;
  warrantyLabel: string;
  contractBody?: string;
  formatMoney: (value: number) => string;
}

export function exportSeminovosSalePDF(filename: string, payload: SeminovosSalePdfPayload): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fmt = payload.formatMoney;

  doc.setFillColor(10, 10, 11);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(13.5);
  doc.text(payload.companyTradeName || 'SAF RENT A CAR', 14, 11);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.text('CONTRATO / FICHA DE VENDA DE VIATURA SEMINOVA', 14, 18.5);
  doc.setTextColor(180, 180, 185);
  doc.setFontSize(7.5);
  doc.text(`${payload.companyName} · NIF: ${payload.companyTaxId || '—'}`, 14, 24.5);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.text(`Ref.: ${payload.dealNumber}`, 196, 12, { align: 'right' });
  doc.setTextColor(198, 161, 91);
  doc.setFontSize(8);
  doc.text(`Data: ${payload.saleDate}`, 196, 18.5, { align: 'right' });

  doc.setDrawColor(220, 220, 225);
  doc.setFillColor(249, 249, 251);
  doc.roundedRect(14, 34, 182, 32, 2, 2, 'FD');
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(9.5);
  doc.text(`Viatura: ${payload.vehiclePlate} — ${payload.vehicleLabel}`, 18, 41);
  doc.setFontSize(8);
  doc.setTextColor(70, 70, 80);
  doc.text(`VIN: ${payload.vin || '—'}   |   Quilometragem: ${payload.km} km   |   Garantia: ${payload.warrantyLabel}`, 18, 47.5);
  doc.text(`Comprador: ${payload.buyerName}   |   NIF: ${payload.buyerNif || '—'}`, 18, 54);
  doc.text(`Contacto: ${payload.buyerPhone || '—'}   |   Email: ${payload.buyerEmail || '—'}   |   Modalidade: ${payload.paymentModeLabel}`, 18, 60.5);

  autoTable(doc, {
    startY: 72,
    head: [['Condições Financeiras da Venda', 'Valor']],
    body: [
      ['Preço Acordado de Venda', fmt(payload.agreedPrice)],
      ['Desconto Comercial', `-${fmt(payload.discountAmount)}`],
      ['Retoma' + (payload.tradeInLabel ? ` (${payload.tradeInLabel})` : ''), `-${fmt(payload.tradeInValue)}`],
      ['Sinal / Reserva Aplicado (uma única vez)', `-${fmt(payload.reservationDeposit)}`],
      ['Saldo a Liquidar / Plano de Pagamento', fmt(payload.remainingBalance)],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.8 },
    headStyles: { fillColor: [24, 24, 27], textColor: [198, 161, 91], fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
    margin: { left: 14, right: 14 },
  });

  let y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 125) + 8;
  if (payload.contractBody) {
    doc.setFontSize(8.5);
    doc.setTextColor(24, 24, 27);
    const lines = doc.splitTextToSize(payload.contractBody, 182);
    for (const line of lines) {
      if (y > 272) {
        doc.addPage();
        y = 18;
      }
      doc.text(line, 14, y);
      y += 4.3;
    }
  }

  doc.save(`${filename}.pdf`);
}

export interface WeeklyDriverReceiptPdfPayload {
  companyTradeName: string;
  companySubtitle?: string;
  currency: string;
  driverName: string;
  driverType: string; // e.g. 'Locatário' | 'Slot'
  vehiclePlate: string;
  periodStart: string;
  periodEnd: string;
  // Earnings
  uberTotal: number;
  boltTotal: number;
  uberEatsTotal?: number;
  otherCredits?: number;
  tipsTotal?: number;
  totalEarnings: number;
  // Expenses
  fuelTotal: number;
  electricTotal?: number;
  weeklyRentOrSlot: number;
  rentLabel?: string; // 'Aluguer Semanal' | 'Taxa Semanal (Slot)'
  tollsTotal: number;
  adminExpenses: number;
  depositDeduction?: number;
  damageCost?: number;
  advances?: number;
  otherDeductions?: number;
  otherAdjustments?: number;
  previousBalance?: number;
  // Taxes
  vatPct: number;
  vatBase: number;
  vatAmount: number;
  // Final highlighted boxes
  valueWithoutVatInvoice: number;
  netAmountToReceive: number;
  greenReceiptValue: number;
  observations: string[];
  // Page 2 itemized details
  fuelDetails: Array<{
    date: string;
    card: string;
    station: string;
    type: string;
    quantity: string;
    amount: number;
  }>;
  tollDetails: Array<{
    date: string;
    tagAndPlate: string;
    entry: string;
    exit: string;
    amount: number;
  }>;
  otherExpenseDetails?: Array<{
    date: string;
    category: string;
    description: string;
    reference: string;
    amount: number;
  }>;
}

export function exportWeeklyDriverReceiptPDF(
  filename: string,
  payload: WeeklyDriverReceiptPdfPayload
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cur = payload.currency || 'EUR';
  const fmtEur = (v: number) => `${Number(v || 0).toFixed(2)} ${cur}`;
  const fmtNeg = (v: number) => `-${Math.abs(Number(v || 0)).toFixed(2)} ${cur}`;
  const generatedDate = new Date().toLocaleDateString('pt-PT');

  const drawFooter = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(140, 145, 152);
    doc.text(`Documento gerado em ${generatedDate}`, 105, 286, { align: 'center' });
  };

  // ==================== PAGE 1: RECIBO SEMANAL ====================
  // Top centered SAF Rent a Car branding emblem + title
  doc.setFillColor(14, 34, 61);
  doc.roundedRect(77, 12, 16, 15, 2.5, 2.5, 'F');
  doc.setDrawColor(198, 161, 91);
  doc.setLineWidth(0.5);
  doc.roundedRect(77, 12, 16, 15, 2.5, 2.5, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text('SAF', 85, 21, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(14, 34, 61);
  doc.text((payload.companyTradeName || 'SAF RENT A CAR').split(' ')[0] || 'SAF', 97, 19);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(60, 75, 95);
  doc.text('RENT A CAR', 97, 23.2);
  if (payload.companySubtitle) {
    doc.setFontSize(6.5);
    doc.setTextColor(120, 125, 132);
    doc.text(payload.companySubtitle, 97, 26.5);
  }

  // Main Document Title
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(16);
  doc.setTextColor(20, 20, 24);
  doc.text('RECIBO SEMANAL', 105, 39, { align: 'center' });

  let y = 51;
  const leftX = 18;
  const valueX = 72;
  const rightX = 192;

  // DADOS DO MOTORISTA
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(20, 20, 24);
  doc.text('DADOS DO MOTORISTA', leftX, y);
  y += 6.5;

  const driverMeta: Array<[string, string]> = [
    ['Nome:', payload.driverName || '—'],
    ['Tipo:', payload.driverType || 'Locatário'],
    ['Veículo:', payload.vehiclePlate || '—'],
    ['Período:', `${payload.periodStart} - ${payload.periodEnd}`],
  ];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  for (const [label, val] of driverMeta) {
    doc.setTextColor(35, 35, 42);
    doc.text(label, leftX, y);
    doc.text(val, valueX, y);
    y += 5.8;
  }

  y += 4;
  // GANHOS
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(20, 20, 24);
  doc.text('GANHOS', leftX, y);
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const earningsRows: Array<[string, string, boolean?]> = [
    ['Uber (Total Repassado)', fmtEur(payload.uberTotal)],
    ['Bolt (Total Repassado)', fmtEur(payload.boltTotal)],
  ];
  if (payload.uberEatsTotal && Math.abs(payload.uberEatsTotal) > 0.009) {
    earningsRows.push(['Uber Eats (Total Repassado)', fmtEur(payload.uberEatsTotal)]);
  }
  if (payload.otherCredits && Math.abs(payload.otherCredits) > 0.009) {
    earningsRows.push(['Outros Ganhos / Créditos (+)', fmtEur(payload.otherCredits)]);
  }
  const totalEarningsWithCredits =
    Math.round(((payload.totalEarnings || 0) + (payload.otherCredits || 0)) * 100) / 100;
  earningsRows.push(['Total', fmtEur(totalEarningsWithCredits), true]);

  for (const [label, val, isTotal] of earningsRows) {
    doc.setFont('helvetica', isTotal ? 'bold' : 'normal');
    doc.setTextColor(25, 25, 32);
    doc.text(label, leftX, y);
    doc.text(val, rightX, y, { align: 'right' });
    y += 5.5;
  }

  y += 3.5;
  // DESPESAS
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(20, 20, 24);
  doc.text('DESPESAS', leftX, y);
  y += 6;

  const combinedFuel = Math.round(((payload.fuelTotal || 0) + (payload.electricTotal || 0)) * 100) / 100;
  const expenseRows: Array<[string, string]> = [
    [
      payload.electricTotal && payload.electricTotal > 0 && payload.fuelTotal > 0
        ? 'Cartão Combustível / Energia Elétrica'
        : payload.electricTotal && payload.electricTotal > 0
          ? 'Carregamentos Elétricos (EV)'
          : 'Cartão Combustível',
      fmtNeg(combinedFuel),
    ],
    [payload.rentLabel || 'Locação / Aluguer Semanal', fmtNeg(payload.weeklyRentOrSlot)],
    ['Portagens (Via Verde)', fmtNeg(payload.tollsTotal)],
    ['Taxa Administrativa', fmtNeg(payload.adminExpenses)],
  ];
  if (payload.depositDeduction && Math.abs(payload.depositDeduction) > 0.009) {
    expenseRows.push(['Caução (CAU)', fmtNeg(payload.depositDeduction)]);
  }
  if (payload.damageCost && Math.abs(payload.damageCost) > 0.009) {
    expenseRows.push(['Avaria / Sinistro', fmtNeg(payload.damageCost)]);
  }
  if (payload.advances && Math.abs(payload.advances) > 0.009) {
    expenseRows.push(['Empréstimos / Adiantamentos', fmtNeg(payload.advances)]);
  }
  if (payload.otherDeductions && Math.abs(payload.otherDeductions) > 0.009) {
    expenseRows.push(['Outros Descontos / Multas (-)', fmtNeg(payload.otherDeductions)]);
  }
  if (payload.otherAdjustments && Math.abs(payload.otherAdjustments) > 0.009 && !(payload.otherCredits && payload.otherAdjustments > 0)) {
    expenseRows.push([
      payload.otherAdjustments >= 0 ? 'Bónus / Ajustes (Crédito)' : 'Ajustes (Débito)',
      payload.otherAdjustments >= 0
        ? `+${fmtEur(payload.otherAdjustments)}`
        : fmtNeg(payload.otherAdjustments),
    ]);
  }
  if (payload.previousBalance && Math.abs(payload.previousBalance) > 0.009) {
    expenseRows.push([
      'Saldo Anterior Transitado',
      payload.previousBalance >= 0
        ? `+${fmtEur(payload.previousBalance)}`
        : fmtNeg(payload.previousBalance),
    ]);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  for (const [label, val] of expenseRows) {
    doc.setTextColor(25, 25, 32);
    doc.text(label, leftX, y);
    doc.text(val, rightX, y, { align: 'right' });
    y += 5.4;
  }

  y += 4;
  // IMPOSTOS
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(20, 20, 24);
  doc.text('IMPOSTOS', leftX, y);
  y += 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(25, 25, 32);
  doc.text(`IVA Plataformas (${payload.vatPct}%)`, leftX, y);
  doc.text(fmtNeg(payload.vatAmount), rightX, y, { align: 'right' });
  y += 4.8;

  doc.setFontSize(8);
  doc.setTextColor(115, 118, 126);
  doc.text(`Base tributável: ${fmtEur(payload.vatBase)}`, leftX, y);
  y += 4.2;
  doc.text(
    payload.vatPct > 0
      ? `IVA de ${payload.vatPct}% aplicado sobre ganhos brutos`
      : 'Isento / 0% IVA aplicado sobre ganhos',
    leftX,
    y
  );

  y += 8;
  // 3 HIGHLIGHTED BORDERED SUMMARY BOXES
  const drawHighlightBox = (
    topY: number,
    label: string,
    amountText: string,
    fillRgb: [number, number, number],
    borderRgb: [number, number, number]
  ) => {
    doc.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
    doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    doc.setLineWidth(0.75);
    doc.rect(leftX, topY, rightX - leftX, 12.5, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(20, 20, 24);
    doc.text(label, leftX + 4, topY + 7.8);
    doc.setFont('helvetica', 'bold');
    doc.text(amountText, rightX - 4, topY + 7.8, { align: 'right' });
  };

  drawHighlightBox(
    y,
    'VALOR SEM IVA FATURA',
    fmtEur(payload.valueWithoutVatInvoice),
    [253, 248, 238],
    [186, 141, 56]
  );
  y += 17.5;

  drawHighlightBox(
    y,
    'VALOR LÍQUIDO A RECEBER',
    fmtEur(payload.netAmountToReceive),
    [238, 244, 253],
    [59, 110, 194]
  );
  y += 17.5;

  drawHighlightBox(
    y,
    'VALOR DO RECIBO VERDE',
    fmtEur(payload.greenReceiptValue),
    [237, 249, 242],
    [47, 133, 90]
  );
  y += 20;

  // OBSERVAÇÕES
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(110, 115, 122);
  doc.text('OBSERVAÇÕES:', leftX, y);
  y += 4.3;
  const obsList =
    payload.observations.length > 0
      ? payload.observations
      : [
          payload.vatPct > 0
            ? `- IVA de ${payload.vatPct}% aplicado sobre ganhos brutos`
            : '- Sem retenção adicional de IVA nas plataformas',
        ];
  for (const obs of obsList) {
    const wrapped = doc.splitTextToSize(obs, rightX - leftX);
    for (const line of wrapped) {
      if (y > 276) break;
      doc.text(line, leftX, y);
      y += 4;
    }
  }

  drawFooter();

  // ==================== PAGE 2: DETALHES DAS DESPESAS ====================
  doc.addPage();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(15.5);
  doc.setTextColor(20, 20, 24);
  doc.text('DETALHES DAS DESPESAS', 105, 22, { align: 'center' });

  let p2Y = 34;

  // Combustível Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(20, 20, 24);
  doc.text('Combustível', leftX, p2Y);
  p2Y += 3;

  const fuelBody =
    payload.fuelDetails.length > 0
      ? payload.fuelDetails.map((f) => [
          f.date,
          f.card || '—',
          f.station || '—',
          f.type || 'COMBUSTÍVEL',
          f.quantity || '—',
          fmtEur(f.amount),
        ])
      : [['—', '—', 'Sem movimentos de combustível ou carregamento elétrico neste período.', '—', '—', fmtEur(0)]];

  autoTable(doc, {
    startY: p2Y,
    head: [['Data', 'Cartão', 'Posto', 'Tipo', 'Litros', 'Valor']],
    body: fuelBody,
    theme: 'plain',
    styles: {
      fontSize: 8,
      cellPadding: { top: 2.2, right: 2, bottom: 2.2, left: 0.5 },
      textColor: [25, 25, 32],
      overflow: 'linebreak',
    },
    headStyles: {
      fontStyle: 'bold',
      textColor: [20, 20, 24],
      lineWidth: { bottom: 0.45 },
      lineColor: [30, 30, 36],
    },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: 34 },
      2: { cellWidth: 46 },
      3: { cellWidth: 24 },
      4: { cellWidth: 20 },
      5: { cellWidth: 24, halign: 'right' },
    },
    margin: { left: leftX, right: 18 },
  });

  const afterFuelY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || p2Y + 25;
  p2Y = afterFuelY + 12;

  if (p2Y > 240) {
    drawFooter();
    doc.addPage();
    p2Y = 24;
  }

  // Portagens Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(20, 20, 24);
  doc.text('Portagens', leftX, p2Y);
  p2Y += 3;

  const tollBody =
    payload.tollDetails.length > 0
      ? payload.tollDetails.map((t) => [
          t.date,
          t.tagAndPlate || '—',
          t.entry || '—',
          t.exit || '-',
          fmtEur(t.amount),
        ])
      : [['—', '—', 'Sem movimentos de portagens Via Verde neste período.', '-', fmtEur(0)]];

  autoTable(doc, {
    startY: p2Y,
    head: [['Data', 'Tag / Matrícula', 'Entrada', 'Saída', 'Valor']],
    body: tollBody,
    theme: 'plain',
    styles: {
      fontSize: 8,
      cellPadding: { top: 2.2, right: 2, bottom: 2.2, left: 0.5 },
      textColor: [25, 25, 32],
      overflow: 'linebreak',
    },
    headStyles: {
      fontStyle: 'bold',
      textColor: [20, 20, 24],
      lineWidth: { bottom: 0.45 },
      lineColor: [30, 30, 36],
    },
    columnStyles: {
      0: { cellWidth: 30 },
      1: { cellWidth: 36 },
      2: { cellWidth: 44 },
      3: { cellWidth: 40 },
      4: { cellWidth: 24, halign: 'right' },
    },
    margin: { left: leftX, right: 18 },
  });

  if (payload.otherExpenseDetails && payload.otherExpenseDetails.length > 0) {
    const afterTollY =
      (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || p2Y + 25;
    let p3Y = afterTollY + 12;
    if (p3Y > 240) {
      drawFooter();
      doc.addPage();
      p3Y = 24;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(20, 20, 24);
    doc.text('Outras Despesas & Multas', leftX, p3Y);
    p3Y += 3;

    autoTable(doc, {
      startY: p3Y,
      head: [['Data', 'Tipo', 'Descrição', 'Ref. / Matrícula', 'Valor']],
      body: payload.otherExpenseDetails.map((item) => [
        item.date,
        item.category,
        item.description,
        item.reference || '—',
        fmtEur(item.amount),
      ]),
      theme: 'plain',
      styles: {
        fontSize: 8,
        cellPadding: { top: 2.2, right: 2, bottom: 2.2, left: 0.5 },
        textColor: [25, 25, 32],
        overflow: 'linebreak',
      },
      headStyles: {
        fontStyle: 'bold',
        textColor: [20, 20, 24],
        lineWidth: { bottom: 0.45 },
        lineColor: [30, 30, 36],
      },
      columnStyles: {
        0: { cellWidth: 26 },
        1: { cellWidth: 28 },
        2: { cellWidth: 66 },
        3: { cellWidth: 30 },
        4: { cellWidth: 24, halign: 'right' },
      },
      margin: { left: leftX, right: 18 },
    });
  }

  drawFooter();
  doc.save(`${filename}.pdf`);
}






