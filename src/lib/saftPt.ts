import { Client, CompanyConfig, InvoiceDocType, InvoiceDocument } from '../types/erp';

export const INVOICE_DOC_META: Record<
  InvoiceDocType,
  { code: string; label: string; saftType: string; affectsRevenue: boolean; affectsFinance: boolean }
> = {
  quote: { code: 'OR', label: 'Orçamento', saftType: 'OR', affectsRevenue: false, affectsFinance: false },
  proforma: { code: 'PF', label: 'Fatura Proforma', saftType: 'PP', affectsRevenue: false, affectsFinance: false },
  invoice: { code: 'FT', label: 'Fatura', saftType: 'FT', affectsRevenue: true, affectsFinance: true },
  invoice_receipt: { code: 'FR', label: 'Fatura-Recibo', saftType: 'FR', affectsRevenue: true, affectsFinance: true },
  receipt: { code: 'RG', label: 'Recibo', saftType: 'RG', affectsRevenue: false, affectsFinance: false },
  credit_note: { code: 'NC', label: 'Nota de Crédito', saftType: 'NC', affectsRevenue: true, affectsFinance: true },
  debit_note: { code: 'ND', label: 'Nota de Débito', saftType: 'ND', affectsRevenue: true, affectsFinance: true },
  delivery_guide: { code: 'GR', label: 'Guia de Remessa', saftType: 'GR', affectsRevenue: false, affectsFinance: false },
  transport_guide: { code: 'GT', label: 'Guia de Transporte', saftType: 'GT', affectsRevenue: false, affectsFinance: false },
};

/**
 * Generates a clearly marked DEMO ATCUD when operating in Test Mode (no validated AT / certified API).
 */
export function buildDemoAtcud(seqNum: number): string {
  return `DEMO-00000000-${seqNum}`;
}

/**
 * Builds the official Portuguese AT Portaria n.º 195/2020 QR Code payload string.
 * In demo_test mode, clearly marks field H (ATCUD) with DEMO-00000000 and R (certificado) with 0000.
 */
export function buildPortugueseQrPayload(params: {
  companyTaxId: string;
  clientTaxId?: string;
  clientCountry?: string;
  docType: InvoiceDocType;
  status: 'N' | 'A';
  issueDate: string;
  documentNumber: string;
  atcud: string;
  subtotalNet: number;
  totalVat: number;
  totalGross: number;
  vatRateSummary?: { exempt: number; reduced: number; intermediate: number; normal: number; reducedVat: number; intermediateVat: number; normalVat: number };
  hashControl?: string;
  fiscalMode: 'demo_test' | 'certified_api';
}): string {
  const issuerNif = (params.companyTaxId || '999999990').replace(/\D/g, '').slice(0, 9) || '999999990';
  const buyerNif = (params.clientTaxId || '999999990').replace(/\D/g, '').slice(0, 9) || '999999990';
  const country = params.clientCountry || 'PT';
  const saftCode = INVOICE_DOC_META[params.docType]?.saftType || 'FT';
  const dateCompact = params.issueDate.replace(/-/g, '').slice(0, 8);
  const parts: string[] = [
    `A:${issuerNif}`,
    `B:${buyerNif}`,
    `C:${country}`,
    `D:${saftCode}`,
    `E:${params.status}`,
    `F:${dateCompact}`,
    `G:${saftCode} ${params.documentNumber}`,
    `H:${params.atcud}`,
    `I1:${country}`,
  ];

  const sum = params.vatRateSummary;
  if (sum) {
    if (sum.exempt > 0) parts.push(`I2:${sum.exempt.toFixed(2)}`);
    if (sum.reduced > 0) {
      parts.push(`I3:${sum.reduced.toFixed(2)}`);
      parts.push(`I4:${sum.reducedVat.toFixed(2)}`);
    }
    if (sum.intermediate > 0) {
      parts.push(`I5:${sum.intermediate.toFixed(2)}`);
      parts.push(`I6:${sum.intermediateVat.toFixed(2)}`);
    }
    if (sum.normal > 0) {
      parts.push(`I7:${sum.normal.toFixed(2)}`);
      parts.push(`I8:${sum.normalVat.toFixed(2)}`);
    }
  } else {
    parts.push(`I7:${params.subtotalNet.toFixed(2)}`);
    parts.push(`I8:${params.totalVat.toFixed(2)}`);
  }

  parts.push(`N:${params.totalVat.toFixed(2)}`);
  parts.push(`O:${params.totalGross.toFixed(2)}`);
  parts.push(`Q:${params.hashControl || 'DEMO'}`);
  parts.push(`R:${params.fiscalMode === 'certified_api' ? 'CERT' : '0000-TEST'}`);

  return parts.join('*');
}

function escapeXml(value: string | number | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a structured SAF-T (PT) 1.04_01 XML export for Portuguese Tax Authority / Accountant review.
 * Clearly marks HeaderComment when generated in Demo/Test mode without a certified AT software number.
 */
export function generateSaftPtXml(params: {
  company: CompanyConfig;
  clients: Client[];
  invoices: InvoiceDocument[];
  fiscalYear: number;
  startDate: string;
  endDate: string;
}): string {
  const { company, clients, invoices, fiscalYear, startDate, endDate } = params;
  const scopedInvoices = invoices.filter(
    (inv) =>
      inv.status !== 'draft' &&
      inv.issueDate >= startDate &&
      inv.issueDate <= endDate &&
      ['invoice', 'invoice_receipt', 'credit_note', 'debit_note'].includes(inv.docType)
  );

  const hasDemoDocs = scopedInvoices.length === 0 || scopedInvoices.some((i) => i.fiscalMode === 'demo_test');
  const totalDebit = scopedInvoices
    .filter((i) => i.docType === 'credit_note' && i.status !== 'cancelled')
    .reduce((s, i) => s + i.subtotalNet, 0);
  const totalCredit = scopedInvoices
    .filter((i) => i.docType !== 'credit_note' && i.status !== 'cancelled')
    .reduce((s, i) => s + i.subtotalNet, 0);

  const taxIdClean = (company.taxId || '999999990').replace(/\D/g, '') || '999999990';
  const today = new Date().toISOString().slice(0, 10);

  const customerMap = new Map<string, { id: string; taxId: string; name: string; address: string; postal: string }>();
  customerMap.set('CONSUMIDOR_FINAL', {
    id: 'CONSUMIDOR_FINAL',
    taxId: '999999990',
    name: 'Consumidor Final',
    address: 'Desconhecido',
    postal: '0000-000',
  });
  for (const c of clients) {
    customerMap.set(c.id, {
      id: c.clientCode || c.id.slice(0, 20),
      taxId: (c.nif || c.cpfCnpj || '999999990').replace(/\D/g, '') || '999999990',
      name: c.name,
      address: c.address || 'Braga',
      postal: c.postalCode || '4700-000',
    });
  }

  const customersXml = Array.from(customerMap.values())
    .map(
      (c) => `    <Customer>
      <CustomerID>${escapeXml(c.id)}</CustomerID>
      <AccountID>211</AccountID>
      <CustomerTaxID>${escapeXml(c.taxId)}</CustomerTaxID>
      <CompanyName>${escapeXml(c.name)}</CompanyName>
      <BillingAddress>
        <AddressDetail>${escapeXml(c.address)}</AddressDetail>
        <City>Braga</City>
        <PostalCode>${escapeXml(c.postal)}</PostalCode>
        <Country>${escapeXml(company.country || 'PT')}</Country>
      </BillingAddress>
      <SelfBillingIndicator>0</SelfBillingIndicator>
    </Customer>`
    )
    .join('\n');

  const invoicesXml = scopedInvoices
    .map((inv) => {
      const saftType = INVOICE_DOC_META[inv.docType]?.saftType || 'FT';
      const invStatus = inv.status === 'cancelled' ? 'A' : 'N';
      const custId = inv.clientId && customerMap.has(inv.clientId) ? customerMap.get(inv.clientId)!.id : 'CONSUMIDOR_FINAL';
      const linesXml = (inv.items || [])
        .map(
          (item, idx) => `        <Line>
          <LineNumber>${idx + 1}</LineNumber>
          <ProductCode>SRV-${idx + 1}</ProductCode>
          <ProductDescription>${escapeXml(item.description)}</ProductDescription>
          <Quantity>${item.quantity}</Quantity>
          <UnitOfMeasure>UN</UnitOfMeasure>
          <UnitPrice>${item.unitPrice.toFixed(2)}</UnitPrice>
          <TaxPointDate>${escapeXml(inv.competenceDate || inv.issueDate)}</TaxPointDate>
          <Description>${escapeXml(item.description)}</Description>
          ${
            inv.docType === 'credit_note'
              ? `<DebitAmount>${item.netTotal.toFixed(2)}</DebitAmount>`
              : `<CreditAmount>${item.netTotal.toFixed(2)}</CreditAmount>`
          }
          <Tax>
            <TaxType>IVA</TaxType>
            <TaxCountryRegion>${escapeXml(company.country || 'PT')}</TaxCountryRegion>
            <TaxCode>${item.vatRate === 0 ? 'ISE' : item.vatRate <= 6 ? 'RED' : item.vatRate <= 13 ? 'INT' : 'NOR'}</TaxCode>
            <TaxPercentage>${item.vatRate.toFixed(2)}</TaxPercentage>
          </Tax>
          ${item.vatRate === 0 ? `<TaxExemptionReason>${escapeXml(item.vatExemptionReason || 'Isento ao abrigo do Art.º 9.º do CIVA')}</TaxExemptionReason>` : ''}
        </Line>`
        )
        .join('\n');

      return `      <Invoice>
        <InvoiceNo>${escapeXml(`${saftType} ${inv.documentNumber}`)}</InvoiceNo>
        <ATCUD>${escapeXml(inv.atcud)}</ATCUD>
        <DocumentStatus>
          <InvoiceStatus>${invStatus}</InvoiceStatus>
          <InvoiceStatusDate>${escapeXml(inv.issueDate)}T12:00:00</InvoiceStatusDate>
          <SourceID>ERP</SourceID>
          <SourceBilling>P</SourceBilling>
        </DocumentStatus>
        <Hash>${escapeXml(inv.hashControl || '0')}</Hash>
        <HashControl>${inv.fiscalMode === 'certified_api' ? '1' : '0'}</HashControl>
        <Period>${Number(inv.issueDate.slice(5, 7)) || 1}</Period>
        <InvoiceDate>${escapeXml(inv.issueDate)}</InvoiceDate>
        <InvoiceType>${escapeXml(saftType)}</InvoiceType>
        <SpecialRegimes>
          <SelfBillingIndicator>0</SelfBillingIndicator>
          <CashVATSchemeIndicator>0</CashVATSchemeIndicator>
          <ThirdPartiesBillingIndicator>0</ThirdPartiesBillingIndicator>
        </SpecialRegimes>
        <SourceID>ERP</SourceID>
        <SystemEntryDate>${escapeXml(inv.issueDate)}T12:00:00</SystemEntryDate>
        <CustomerID>${escapeXml(custId)}</CustomerID>
${linesXml}
        <DocumentTotals>
          <TaxPayable>${inv.totalVat.toFixed(2)}</TaxPayable>
          <NetTotal>${inv.subtotalNet.toFixed(2)}</NetTotal>
          <GrossTotal>${inv.totalGross.toFixed(2)}</GrossTotal>
        </DocumentTotals>
      </Invoice>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<AuditFile xmlns="urn:OECD:StandardAuditFile-Tax:PT_1.04_01" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Header>
    <AuditFileVersion>1.04_01</AuditFileVersion>
    <CompanyID>${escapeXml(taxIdClean)}</CompanyID>
    <TaxRegistrationNumber>${escapeXml(taxIdClean)}</TaxRegistrationNumber>
    <TaxAccountingBasis>F</TaxAccountingBasis>
    <CompanyName>${escapeXml(company.companyName)}</CompanyName>
    <BusinessName>${escapeXml(company.tradeName)}</BusinessName>
    <CompanyAddress>
      <AddressDetail>${escapeXml(company.address || 'Braga')}</AddressDetail>
      <City>${escapeXml(company.city || 'Braga')}</City>
      <PostalCode>${escapeXml(company.postalCode || '4700-000')}</PostalCode>
      <Country>${escapeXml(company.country || 'PT')}</Country>
    </CompanyAddress>
    <FiscalYear>${fiscalYear}</FiscalYear>
    <StartDate>${escapeXml(startDate)}</StartDate>
    <EndDate>${escapeXml(endDate)}</EndDate>
    <CurrencyCode>${escapeXml(company.currency || 'EUR')}</CurrencyCode>
    <DateCreated>${escapeXml(today)}</DateCreated>
    <TaxEntity>Global</TaxEntity>
    <ProductCompanyTaxID>${escapeXml(taxIdClean)}</ProductCompanyTaxID>
    <SoftwareCertificateNumber>${hasDemoDocs ? '0' : '9999'}</SoftwareCertificateNumber>
    <ProductID>SAF RENT A CAR ERP 10.0</ProductID>
    <ProductVersion>10.0</ProductVersion>
    <HeaderComment>${escapeXml(
      hasDemoDocs
        ? 'MODO DE TESTES — FICHEIRO SAF-T PT DE DEMONSTRACAO SEM VALIDADE FISCAL AT (LIGAR FORNECEDOR CERTIFICADO)'
        : 'Gerado via SAF RENT A CAR ERP 10.0 com fornecedor certificado AT'
    )}</HeaderComment>
  </Header>
  <MasterFiles>
${customersXml}
    <TaxTable>
      <TaxTableEntry>
        <TaxType>IVA</TaxType>
        <TaxCountryRegion>PT</TaxCountryRegion>
        <TaxCode>NOR</TaxCode>
        <Description>Taxa Normal</Description>
        <TaxPercentage>23.00</TaxPercentage>
      </TaxTableEntry>
      <TaxTableEntry>
        <TaxType>IVA</TaxType>
        <TaxCountryRegion>PT</TaxCountryRegion>
        <TaxCode>INT</TaxCode>
        <Description>Taxa Intermédia</Description>
        <TaxPercentage>13.00</TaxPercentage>
      </TaxTableEntry>
      <TaxTableEntry>
        <TaxType>IVA</TaxType>
        <TaxCountryRegion>PT</TaxCountryRegion>
        <TaxCode>RED</TaxCode>
        <Description>Taxa Reduzida</Description>
        <TaxPercentage>6.00</TaxPercentage>
      </TaxTableEntry>
      <TaxTableEntry>
        <TaxType>IVA</TaxType>
        <TaxCountryRegion>PT</TaxCountryRegion>
        <TaxCode>ISE</TaxCode>
        <Description>Isento</Description>
        <TaxPercentage>0.00</TaxPercentage>
      </TaxTableEntry>
    </TaxTable>
  </MasterFiles>
  <SourceDocuments>
    <SalesInvoices>
      <NumberOfEntries>${scopedInvoices.length}</NumberOfEntries>
      <TotalDebit>${totalDebit.toFixed(2)}</TotalDebit>
      <TotalCredit>${totalCredit.toFixed(2)}</TotalCredit>
${invoicesXml}
    </SalesInvoices>
  </SourceDocuments>
</AuditFile>`;
}
