import { CostCenterCategory, SncAccountType, SncVatTag, TransactionCategory } from '../types/erp';

export interface SncAccountTemplate {
  code: string;
  name: string;
  sncClass: number;
  accountType: SncAccountType;
  parentCode?: string;
  isSummary: boolean;
  defaultNature: 'debit' | 'credit';
  vatTag?: SncVatTag;
  dreLineKey?: string;
}

export interface CostCenterTemplate {
  code: string;
  name: string;
  kind: 'cost_center' | 'profit_center' | 'both';
  category: CostCenterCategory;
  notes: string;
}

export const SNC_CLASS_NAMES: Record<number, string> = {
  1: 'Classe 1 — Meios Financeiros Líquidos',
  2: 'Classe 2 — Contas a Receber e a Pagar',
  3: 'Classe 3 — Inventários e Ativos Biológicos',
  4: 'Classe 4 — Investimentos',
  5: 'Classe 5 — Capital, Reservas e Resultados Transitados',
  6: 'Classe 6 — Gastos',
  7: 'Classe 7 — Rendimentos',
  8: 'Classe 8 — Resultados',
};

/**
 * Plano de Contas inicial baseado no SNC português (Sistema de Normalização Contabilística),
 * adaptado para rent-a-car, TVDE, compra/venda de viaturas e oficina, sujeito à validação do contabilista.
 */
export const DEFAULT_SNC_ACCOUNTS: SncAccountTemplate[] = [
  // Classe 1 — Meios Financeiros Líquidos
  { code: '11', name: 'Caixa', sncClass: 1, accountType: 'asset', isSummary: false, defaultNature: 'debit' },
  { code: '12', name: 'Depósitos à Ordem', sncClass: 1, accountType: 'asset', isSummary: true, defaultNature: 'debit' },
  { code: '121', name: 'Depósitos à Ordem — Conta Principal', sncClass: 1, accountType: 'asset', parentCode: '12', isSummary: false, defaultNature: 'debit' },
  { code: '129', name: 'Depósitos à Ordem — Conta Garantia / Cauções', sncClass: 1, accountType: 'asset', parentCode: '12', isSummary: false, defaultNature: 'debit' },

  // Classe 2 — Contas a Receber e a Pagar
  { code: '21', name: 'Clientes', sncClass: 2, accountType: 'asset', isSummary: true, defaultNature: 'debit' },
  { code: '211', name: 'Clientes c/c (Rent-a-Car & TVDE)', sncClass: 2, accountType: 'asset', parentCode: '21', isSummary: false, defaultNature: 'debit' },
  { code: '218', name: 'Adiantamentos e Cauções de Clientes (Passivo)', sncClass: 2, accountType: 'liability', parentCode: '21', isSummary: false, defaultNature: 'credit' },
  { code: '22', name: 'Fornecedores', sncClass: 2, accountType: 'liability', isSummary: true, defaultNature: 'credit' },
  { code: '221', name: 'Fornecedores c/c', sncClass: 2, accountType: 'liability', parentCode: '22', isSummary: false, defaultNature: 'credit' },
  { code: '23', name: 'Pessoal', sncClass: 2, accountType: 'liability', isSummary: true, defaultNature: 'credit' },
  { code: '231', name: 'Remunerações a Pagar', sncClass: 2, accountType: 'liability', parentCode: '23', isSummary: false, defaultNature: 'credit' },
  { code: '24', name: 'Estado e Outros Entes Públicos', sncClass: 2, accountType: 'liability', isSummary: true, defaultNature: 'credit' },
  { code: '241', name: 'Imposto sobre o Rendimento (IRC)', sncClass: 2, accountType: 'liability', parentCode: '24', isSummary: false, defaultNature: 'credit' },
  { code: '2432', name: 'IVA — Dedutível', sncClass: 2, accountType: 'asset', parentCode: '24', isSummary: false, defaultNature: 'debit', vatTag: 'iva_dedutivel' },
  { code: '2433', name: 'IVA — Liquidado', sncClass: 2, accountType: 'liability', parentCode: '24', isSummary: false, defaultNature: 'credit', vatTag: 'iva_liquidado' },
  { code: '2435', name: 'IVA — Apuramento', sncClass: 2, accountType: 'liability', parentCode: '24', isSummary: false, defaultNature: 'credit', vatTag: 'iva_apuramento' },
  { code: '2436', name: 'IVA — A Pagar ao Estado', sncClass: 2, accountType: 'liability', parentCode: '24', isSummary: false, defaultNature: 'credit', vatTag: 'iva_apuramento' },
  { code: '2437', name: 'IVA — A Recuperar', sncClass: 2, accountType: 'asset', parentCode: '24', isSummary: false, defaultNature: 'debit', vatTag: 'iva_apuramento' },
  { code: '25', name: 'Financiamentos Obtidos', sncClass: 2, accountType: 'liability', isSummary: true, defaultNature: 'credit' },
  { code: '251', name: 'Instituições de Crédito — Capital em Dívida (Frota)', sncClass: 2, accountType: 'liability', parentCode: '25', isSummary: false, defaultNature: 'credit' },
  { code: '272', name: 'Devedores e Credores por Acréscimos', sncClass: 2, accountType: 'liability', isSummary: false, defaultNature: 'credit' },
  { code: '281', name: 'Gastos a Reconhecer (Diferimentos Ativo)', sncClass: 2, accountType: 'asset', isSummary: false, defaultNature: 'debit' },
  { code: '282', name: 'Rendimentos a Reconhecer (Diferimentos Passivo)', sncClass: 2, accountType: 'liability', isSummary: false, defaultNature: 'credit' },

  // Classe 3 — Inventários
  { code: '32', name: 'Mercadorias (Viaturas para Revenda / Peças)', sncClass: 3, accountType: 'asset', isSummary: false, defaultNature: 'debit' },

  // Classe 4 — Investimentos
  { code: '43', name: 'Ativos Fixos Tangíveis', sncClass: 4, accountType: 'asset', isSummary: true, defaultNature: 'debit' },
  { code: '434', name: 'Equipamento de Transporte (Frota Rent-a-Car / TVDE)', sncClass: 4, accountType: 'asset', parentCode: '43', isSummary: false, defaultNature: 'debit' },
  { code: '438', name: 'Depreciações Acumuladas — Frota', sncClass: 4, accountType: 'asset', parentCode: '43', isSummary: false, defaultNature: 'credit' },

  // Classe 5 — Capital, Reservas e Resultados Transitados
  { code: '51', name: 'Capital Subscrito', sncClass: 5, accountType: 'equity', isSummary: false, defaultNature: 'credit' },
  { code: '55', name: 'Reservas', sncClass: 5, accountType: 'equity', isSummary: false, defaultNature: 'credit' },
  { code: '56', name: 'Resultados Transitados', sncClass: 5, accountType: 'equity', isSummary: false, defaultNature: 'credit' },

  // Classe 6 — Gastos
  { code: '61', name: 'Custo das Mercadorias Vendidas (Viaturas Vendidas)', sncClass: 6, accountType: 'expense', isSummary: false, defaultNature: 'debit', dreLineKey: 'cost_of_sold_vehicles' },
  { code: '62', name: 'Fornecimentos e Serviços Externos (FSE)', sncClass: 6, accountType: 'expense', isSummary: true, defaultNature: 'debit' },
  { code: '621', name: 'Subcontratos e Custos Diretos Operacionais', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'direct_cost' },
  { code: '6221', name: 'Manutenção e Reparação de Frota', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'maintenance' },
  { code: '6222', name: 'Pneus e Rodagem', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'tires' },
  { code: '6242', name: 'Combustíveis e Carregamentos Elétricos', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'fuel' },
  { code: '625', name: 'Portagens, Via Verde e Deslocações', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'tolls' },
  { code: '6261', name: 'Rendas e Alugueres de Instalações', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'admin_expenses' },
  { code: '6263', name: 'Seguros da Frota e Responsabilidade Civil', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'insurance' },
  { code: '6268', name: 'Despesas Administrativas, Marketing e Serviços', sncClass: 6, accountType: 'expense', parentCode: '62', isSummary: false, defaultNature: 'debit', dreLineKey: 'admin_expenses' },
  { code: '63', name: 'Gastos com o Pessoal', sncClass: 6, accountType: 'expense', isSummary: true, defaultNature: 'debit' },
  { code: '631', name: 'Remunerações e Salários', sncClass: 6, accountType: 'expense', parentCode: '63', isSummary: false, defaultNature: 'debit', dreLineKey: 'salaries' },
  { code: '632', name: 'Comissões de Motoristas e Comerciais', sncClass: 6, accountType: 'expense', parentCode: '63', isSummary: false, defaultNature: 'debit', dreLineKey: 'commissions' },
  { code: '642', name: 'Gastos de Depreciação e de Amortização — Frota', sncClass: 6, accountType: 'expense', isSummary: false, defaultNature: 'debit', dreLineKey: 'depreciation' },
  { code: '681', name: 'Impostos Indiretos (IUC, Taxas IMT, Selo)', sncClass: 6, accountType: 'expense', isSummary: false, defaultNature: 'debit', dreLineKey: 'admin_expenses' },
  { code: '691', name: 'Juros Suportados e Encargos Financeiros', sncClass: 6, accountType: 'expense', isSummary: false, defaultNature: 'debit', dreLineKey: 'financial_expenses' },

  // Classe 7 — Rendimentos
  { code: '71', name: 'Vendas de Viaturas e Mercadorias', sncClass: 7, accountType: 'revenue', isSummary: false, defaultNature: 'credit', dreLineKey: 'rev_sales' },
  { code: '72', name: 'Prestações de Serviços', sncClass: 7, accountType: 'revenue', isSummary: true, defaultNature: 'credit' },
  { code: '721', name: 'Receita de Alugueres (Rent-a-Car & SLOT)', sncClass: 7, accountType: 'revenue', parentCode: '72', isSummary: false, defaultNature: 'credit', dreLineKey: 'rev_rental' },
  { code: '722', name: 'Receita TVDE (Uber & Bolt)', sncClass: 7, accountType: 'revenue', parentCode: '72', isSummary: false, defaultNature: 'credit', dreLineKey: 'rev_tvde' },
  { code: '723', name: 'Receita Uber Eats / Entregas', sncClass: 7, accountType: 'revenue', parentCode: '72', isSummary: false, defaultNature: 'credit', dreLineKey: 'rev_uber_eats' },
  { code: '724', name: 'Receita de Oficina e Serviços Técnicos', sncClass: 7, accountType: 'revenue', parentCode: '72', isSummary: false, defaultNature: 'credit', dreLineKey: 'rev_workshop' },
  { code: '728', name: 'Descontos, Abatimentos e Devoluções em Vendas/Serviços', sncClass: 7, accountType: 'revenue', parentCode: '72', isSummary: false, defaultNature: 'debit', dreLineKey: 'discounts_returns' },
  { code: '78', name: 'Outros Rendimentos e Ganhos', sncClass: 7, accountType: 'revenue', isSummary: false, defaultNature: 'credit', dreLineKey: 'rev_other' },

  // Classe 8 — Resultados
  { code: '811', name: 'Resultado Antes de Impostos', sncClass: 8, accountType: 'result', isSummary: false, defaultNature: 'credit' },
  { code: '812', name: 'Imposto sobre o Rendimento do Período (IRC)', sncClass: 8, accountType: 'expense', isSummary: false, defaultNature: 'debit', dreLineKey: 'income_tax' },
  { code: '818', name: 'Resultado Líquido do Período', sncClass: 8, accountType: 'result', isSummary: false, defaultNature: 'credit' },
];

export const DEFAULT_COST_CENTERS: CostCenterTemplate[] = [
  { code: 'CC-ALUG', name: 'Aluguer Particular', kind: 'both', category: 'rental', notes: 'Rent-a-Car diário, semanal e mensal.' },
  { code: 'CC-TVDE', name: 'TVDE', kind: 'both', category: 'tvde', notes: 'Operação TVDE Uber e Bolt.' },
  { code: 'CC-EATS', name: 'Uber Eats', kind: 'both', category: 'uber_eats', notes: 'Frota e motoristas de entregas Uber Eats.' },
  { code: 'CC-SLOT', name: 'SLOT', kind: 'both', category: 'slot', notes: 'Gestão de licenças e exploração SLOT.' },
  { code: 'CC-CVND', name: 'Compra e Venda', kind: 'both', category: 'buy_sell', notes: 'Comercialização e revenda de viaturas.' },
  { code: 'CC-OFIC', name: 'Oficina', kind: 'both', category: 'workshop', notes: 'Manutenção interna, reparações e serviços de oficina.' },
  { code: 'CC-ADMN', name: 'Administração', kind: 'cost_center', category: 'admin', notes: 'Estrutura administrativa, sede Braga, contabilidade e direção.' },
  { code: 'CC-MKTG', name: 'Marketing', kind: 'cost_center', category: 'marketing', notes: 'Publicidade, aquisição de clientes e branding SAF.' },
];

export function mapTransactionCategoryToSnc(
  type: 'income' | 'expense',
  category: TransactionCategory
): { code: string; name: string } {
  if (type === 'income') {
    switch (category) {
      case 'rental':
        return { code: '721', name: 'Receita de Alugueres (Rent-a-Car & SLOT)' };
      case 'tvde_uber':
      case 'tvde_bolt':
        return { code: '722', name: 'Receita TVDE (Uber & Bolt)' };
      case 'tvde_eats':
        return { code: '723', name: 'Receita Uber Eats / Entregas' };
      case 'vehicle_sale':
        return { code: '71', name: 'Vendas de Viaturas e Mercadorias' };
      case 'workshop_income':
        return { code: '724', name: 'Receita de Oficina e Serviços Técnicos' };
      default:
        return { code: '78', name: 'Outros Rendimentos e Ganhos' };
    }
  }
  switch (category) {
    case 'cost_of_sold_vehicles':
      return { code: '61', name: 'Custo das Mercadorias Vendidas (Viaturas Vendidas)' };
    case 'direct_cost':
    case 'purchase':
    case 'parts':
      return { code: '621', name: 'Subcontratos e Custos Diretos Operacionais' };
    case 'fuel':
      return { code: '6242', name: 'Combustíveis e Carregamentos Elétricos' };
    case 'tolls':
      return { code: '625', name: 'Portagens, Via Verde e Deslocações' };
    case 'insurance':
      return { code: '6263', name: 'Seguros da Frota e Responsabilidade Civil' };
    case 'maintenance':
      return { code: '6221', name: 'Manutenção e Reparação de Frota' };
    case 'tires':
      return { code: '6222', name: 'Pneus e Rodagem' };
    case 'salary':
      return { code: '631', name: 'Remunerações e Salários' };
    case 'commissions':
      return { code: '632', name: 'Comissões de Motoristas e Comerciais' };
    case 'depreciation':
      return { code: '642', name: 'Gastos de Depreciação e de Amortização — Frota' };
    case 'financing':
    case 'financing_interest':
      return { code: '691', name: 'Juros Suportados e Encargos Financeiros' };
    case 'rent':
      return { code: '6261', name: 'Rendas e Alugueres de Instalações' };
    case 'tax':
      return { code: '681', name: 'Impostos Indiretos (IUC, Taxas IMT, Selo)' };
    case 'income_tax':
      return { code: '812', name: 'Imposto sobre o Rendimento do Período (IRC)' };
    default:
      return { code: '6268', name: 'Despesas Administrativas, Marketing e Serviços' };
  }
}
