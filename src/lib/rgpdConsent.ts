import type { CompanyConfig } from '../types/erp';

export interface RgpdConsentState {
  privacyPolicyAccepted: boolean;
  dataAccuracyAccepted: boolean;
  tollsJointProcessingAccepted: boolean;
  acceptedAt?: string;
}

export const EMPTY_RGPD_CONSENT: RgpdConsentState = {
  privacyPolicyAccepted: false,
  dataAccuracyAccepted: false,
  tollsJointProcessingAccepted: false,
};

export const FULL_RGPD_CONSENT: RgpdConsentState = {
  privacyPolicyAccepted: true,
  dataAccuracyAccepted: true,
  tollsJointProcessingAccepted: true,
};

export const OFFICIAL_GROUP_COMPANIES = {
  sidnei: {
    name: 'Sidnei Faria Unipessoal Lda.',
    nif: '517162903',
  },
  christianny: {
    name: 'Christianny Carvalho Unipessoal Lda.',
    nif: '519162590',
  },
} as const;

export const PORTAL_LINKS = {
  checkViatura: 'https://checkviatura.pt/',
  ascendi: 'https://portal.ascendi.pt',
  viaVerde: 'https://www.viaverde.pt/particulares/politica-de-privacidade',
  viaLivre: 'https://www.vialivre.pt/',
  portvias: 'https://www.portvias.pt/',
} as const;

/**
 * Resolves the official legal name and NIF for the active company,
 * automatically supplying 517162903 (Sidnei Faria Unipessoal Lda.) or
 * 519162590 (Christianny Carvalho Unipessoal Lda.) when taxId is not yet filled.
 */
export function resolveLegalCompanyIdentity(company?: Partial<CompanyConfig> | null): {
  legalName: string;
  nif: string;
  displayWithNif: string;
} {
  const rawName = (company?.companyName || company?.tradeName || '').trim();
  const lower = `${company?.id || ''} ${rawName}`.toLowerCase();

  if (lower.includes('christianny') || lower.includes('chris')) {
    const legalName = rawName || OFFICIAL_GROUP_COMPANIES.christianny.name;
    const nif = (company?.taxId || '').trim() || OFFICIAL_GROUP_COMPANIES.christianny.nif;
    return { legalName, nif, displayWithNif: `${legalName} (NIF ${nif})` };
  }

  if (lower.includes('sidnei') || lower.includes('saf') || company?.id === 'comp_saf_pt' || !rawName) {
    const legalName = rawName || OFFICIAL_GROUP_COMPANIES.sidnei.name;
    const nif = (company?.taxId || '').trim() || OFFICIAL_GROUP_COMPANIES.sidnei.nif;
    return { legalName, nif, displayWithNif: `${legalName} (NIF ${nif})` };
  }

  const nif = (company?.taxId || '').trim();
  return {
    legalName: rawName,
    nif,
    displayWithNif: nif ? `${rawName} (NIF ${nif})` : rawName,
  };
}

export function isRgpdConsentComplete(consent: RgpdConsentState): boolean {
  return (
    consent.privacyPolicyAccepted &&
    consent.dataAccuracyAccepted &&
    consent.tollsJointProcessingAccepted
  );
}

const STAMP_REGEX = /\n?\[RGPD_CONSENT:[^\]]*\]/g;

/**
 * Reads previously stored RGPD consent checkboxes from a record's notes field.
 */
export function parseRgpdConsentFromNotes(notes?: string): RgpdConsentState {
  if (!notes) return { ...EMPTY_RGPD_CONSENT };
  const match = notes.match(/\[RGPD_CONSENT:([^\]]*)\]/);
  if (!match) return { ...EMPTY_RGPD_CONSENT };
  const body = match[1];
  const p1 = body.includes('P1=1');
  const p2 = body.includes('P2=1');
  const p3 = body.includes('P3=1');
  const dtMatch = body.match(/AT=([^|;\]]+)/);
  return {
    privacyPolicyAccepted: p1,
    dataAccuracyAccepted: p2,
    tollsJointProcessingAccepted: p3,
    acceptedAt: dtMatch ? dtMatch[1].trim() : undefined,
  };
}

/**
 * Strips the technical RGPD stamp for clean display in a user-facing notes textarea.
 */
export function stripRgpdStampFromNotes(notes?: string): string {
  if (!notes) return '';
  return notes.replace(STAMP_REGEX, '').trim();
}

/**
 * Merges the structured RGPD consent acceptance stamp into a record's notes field
 * (persisted cleanly in Firestore without altering existing rules schemas).
 */
export function mergeRgpdStampIntoNotes(
  rawNotes: string | undefined,
  consent: RgpdConsentState,
  company?: Partial<CompanyConfig> | null,
  subjectRoleLabel = 'Titular'
): string {
  const cleanNotes = stripRgpdStampFromNotes(rawNotes);
  const anyChecked =
    consent.privacyPolicyAccepted ||
    consent.dataAccuracyAccepted ||
    consent.tollsJointProcessingAccepted;
  if (!anyChecked) return cleanNotes;

  const { legalName, nif } = resolveLegalCompanyIdentity(company);
  const ts = consent.acceptedAt || new Date().toISOString().slice(0, 16).replace('T', ' ');
  const stamp = `[RGPD_CONSENT:P1=${consent.privacyPolicyAccepted ? '1' : '0'}|P2=${
    consent.dataAccuracyAccepted ? '1' : '0'
  }|P3=${consent.tollsJointProcessingAccepted ? '1' : '0'}|ROLE=${subjectRoleLabel}|EMP=${legalName}|NIF=${
    nif || 'N/A'
  }|AT=${ts}]`;

  return cleanNotes ? `${cleanNotes}\n${stamp}` : stamp;
}

/**
 * Builds the formal legal clause appended to rental/TVDE/service contracts so the
 * 3 RGPD, data accuracy & Ascendi/Via Verde/ViaLivre/Portvias declarations are
 * legally part of every generated and signed contract PDF.
 */
export function buildContractRgpdClause(
  company?: Partial<CompanyConfig> | null,
  consent?: RgpdConsentState
): string {
  const { legalName, nif } = resolveLegalCompanyIdentity(company);
  const check = (val?: boolean) => (val ? '[X]' : '[ ]');
  const acceptedLine =
    consent && isRgpdConsentComplete(consent)
      ? `\nEstado da Aceitação Digital: ACEITE INTEGRALMENTE (3/3) em ${
          consent.acceptedAt || new Date().toISOString().slice(0, 16).replace('T', ' ')
        }.`
      : '';

  return [
    `CLÁUSULA DE PROTEÇÃO DE DADOS (RGPD), VERACIDADE E AUTORIZAÇÃO DE PORTAGENS E MULTAS`,
    `Entidade Responsável: ${legalName}, NIF/NIPC ${nif || '517162903'} (Grupo: ${OFFICIAL_GROUP_COMPANIES.sidnei.name}, NIF ${OFFICIAL_GROUP_COMPANIES.sidnei.nif} / ${OFFICIAL_GROUP_COMPANIES.christianny.name}, NIF ${OFFICIAL_GROUP_COMPANIES.christianny.nif}).`,
    ``,
    `${check(consent?.privacyPolicyAccepted)} 1. Declaro que autorizo o tratamento dos meus dados pessoais pela ${legalName} (NIF ${nif || '517162903'}) nos termos descritos na Política de Privacidade e no Regulamento Geral sobre a Proteção de Dados (RGPD), bem como nos portais parceiros aplicáveis (incluindo ${PORTAL_LINKS.ascendi}).`,
    `${check(consent?.dataAccuracyAccepted)} 2. Declaro, na qualidade de titular dos dados fornecidos e dos dados de pesquisa/registo por mim introduzidos, processados no contexto deste contrato e sistema, que os mesmos são verdadeiros, corretos e precisos. Mais declaro assumir toda a responsabilidade por quaisquer danos, diretos ou indiretos, causados em consequência da inexatidão, incorreção e/ou falsidade dos referidos dados.`,
    `${check(consent?.tollsJointProcessingAccepted)} 3. Autorizo que a ${legalName} (NIF ${nif || '517162903'}), a Ascendi O&M, a Via Verde Portugal, a ViaLivre e a Portvias, enquanto responsáveis conjuntos pelo tratamento, realizem as operações de tratamento necessárias para efeitos de consulta online de eventuais dívidas de portagens, identificação de condutor em multas/contraordenações e posterior pagamento num ato único, por referência à matrícula e período inseridos. Para o efeito, os dados fornecidos (matrícula, período de utilização/pesquisa, e-mail ou n.º de telemóvel, nome, NIF, morada e carta de condução) serão transmitidos à Ascendi O&M, à Via Verde Portugal, à ViaLivre e à Portvias, as quais consultarão os valores em dívida e detalhes das passagens nos respetivos sistemas de informação e comunicarão o valor total em dívida e detalhe das respetivas passagens.${acceptedLine}`,
  ].join('\n');
}
