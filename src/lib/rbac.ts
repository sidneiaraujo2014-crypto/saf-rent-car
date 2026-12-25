import type {
  ModuleId,
  ModulePermissionsMap,
  PermissionKey,
  PortalPanelId,
  RoleDefinition,
  ScopedPermissionsMap,
  UserProfile,
} from '../types/erp.ts';

export const ALL_MODULES: { id: ModuleId; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard Executivo' },
  { id: 'parties', label: 'Pessoas e Empresas' },
  { id: 'vehicles', label: 'Frota & Viaturas' },
  { id: 'contracts', label: 'Contratos & Locações' },
  { id: 'inspections', label: 'Vistorias & Checklist' },
  { id: 'deposits', label: 'Gestão de Cauções' },
  { id: 'clients', label: 'Clientes & Motoristas' },
  { id: 'tvde', label: 'TVDE (Uber & Bolt)' },
  { id: 'finance', label: 'Finanças (Receber & Pagar)' },
  { id: 'treasury', label: 'Tesouraria & Bancos' },
  { id: 'invoicing', label: 'Faturação & AT' },
  { id: 'accounting', label: 'Contabilidade & SNC' },
  { id: 'dre', label: 'DRE Inteligente' },
  { id: 'reports', label: 'Relatórios' },
  { id: 'purchasing', label: 'Compras & Fornecedores' },
  { id: 'maintenance', label: 'Oficina e Manutenção' },
  { id: 'integrations', label: 'Central de Integrações' },
  { id: 'insurance', label: 'Seguros & Sinistros' },
  { id: 'fines_tolls', label: 'Multas & Portagens' },
  { id: 'vehicle_sales', label: 'Seminovos' },
  { id: 'sidao_ai', label: 'IA SIDÃO EM AÇÃO' },
  { id: 'portal', label: 'Portal Cliente & Motorista' },
  { id: 'website', label: 'Website Comercial SAF' },
  { id: 'security_backup', label: 'Segurança, Backups & RGPD' },
  { id: 'documents', label: 'Documentos & Vencimentos' },
  { id: 'users', label: 'Utilizadores' },
  { id: 'roles', label: 'Perfis e Permissões' },
  { id: 'audit', label: 'Auditoria do Sistema' },
  { id: 'settings', label: 'Configuração da Empresa' },
];

export interface PermissionMeta {
  key: PermissionKey;
  label: string;
  shortLabel: string;
  group: 'core' | 'specific';
}

export const ALL_PERMISSIONS: PermissionMeta[] = [
  // Core CRUD & Operational Actions
  { key: 'view', label: 'Leitura / Visualizar', shortLabel: 'Leitura', group: 'core' },
  { key: 'read_details', label: 'Ler detalhes', shortLabel: 'Detalhes', group: 'core' },
  { key: 'create', label: 'Criação / Incluir', shortLabel: 'Criação', group: 'core' },
  { key: 'edit', label: 'Edição', shortLabel: 'Edição', group: 'core' },
  { key: 'archive', label: 'Arquivo', shortLabel: 'Arquivo', group: 'core' },
  { key: 'delete', label: 'Excluir / Arquivar', shortLabel: 'Excluir', group: 'core' },
  { key: 'restore', label: 'Restauro', shortLabel: 'Restauro', group: 'core' },
  { key: 'approve', label: 'Aprovação', shortLabel: 'Aprovar', group: 'core' },
  { key: 'cancel', label: 'Cancelamento', shortLabel: 'Cancelar', group: 'core' },
  { key: 'print', label: 'Impressão', shortLabel: 'Imprimir', group: 'core' },
  { key: 'export', label: 'Exportação', shortLabel: 'Exportar', group: 'core' },
  { key: 'import', label: 'Importação', shortLabel: 'Importar', group: 'core' },
  // Specific / Sensitive Permissions
  { key: 'view_attachments', label: 'Ver anexos privados', shortLabel: 'Anexos Priv.', group: 'specific' },
  { key: 'view_financials', label: 'Consultar valores financeiros', shortLabel: 'Valores Fin.', group: 'specific' },
  { key: 'edit_prices', label: 'Alterar preços', shortLabel: 'Alt. Preços', group: 'specific' },
  { key: 'apply_discounts', label: 'Aplicar descontos', shortLabel: 'Descontos', group: 'specific' },
  { key: 'settle', label: 'Liquidar contas', shortLabel: 'Liquidar', group: 'specific' },
  { key: 'authorize_payments', label: 'Autorizar pagamentos', shortLabel: 'Aut. Pagam.', group: 'specific' },
  { key: 'reverse', label: 'Estornar lançamentos', shortLabel: 'Estornar', group: 'specific' },
  { key: 'edit_settled', label: 'Editar/alterar pagamentos já recebidos/pagos', shortLabel: 'Edit. Liquid.', group: 'specific' },
  { key: 'reopen_settled', label: 'Voltar/reabrir pagamento já recebido/pago', shortLabel: 'Voltar Pagam.', group: 'specific' },
  { key: 'authorize_deposit_refund', label: 'Devolver cauções', shortLabel: 'Dev. Caução', group: 'specific' },
  { key: 'manage_permissions', label: 'Alterar permissões', shortLabel: 'Alt. Perm.', group: 'specific' },
  { key: 'view_audit', label: 'Consultar auditoria', shortLabel: 'Ver Audit.', group: 'specific' },
  { key: 'export_audit', label: 'Exportar auditoria', shortLabel: 'Exp. Audit.', group: 'specific' },
  { key: 'sign', label: 'Assinar documentos', shortLabel: 'Assinar', group: 'specific' },
  { key: 'access_documents', label: 'Aceder a documentos', shortLabel: 'Docs', group: 'specific' },
  { key: 'validate_documents', label: 'Validar documentos ID', shortLabel: 'Validar ID', group: 'specific' },
  { key: 'manage_templates', label: 'Gerir modelos contrato', shortLabel: 'Modelos', group: 'specific' },
  { key: 'configure_integrations', label: 'Configurar integrações', shortLabel: 'Integrações', group: 'specific' },
];

export const GRID_PERMISSION_ACTIONS: { key: PermissionKey; label: string; shortLabel: string }[] = [
  { key: 'view', label: 'Consultar', shortLabel: 'Consultar' },
  { key: 'create', label: 'Criar', shortLabel: 'Criar' },
  { key: 'edit', label: 'Editar', shortLabel: 'Editar' },
  { key: 'delete', label: 'Excluir', shortLabel: 'Excluir' },
  { key: 'approve', label: 'Aprovar', shortLabel: 'Aprovar' },
  { key: 'import', label: 'Importar', shortLabel: 'Importar' },
  { key: 'export', label: 'Exportar', shortLabel: 'Exportar' },
  { key: 'edit_settled', label: 'Editar Pagos/Recebidos', shortLabel: 'Edit. Pagos' },
  { key: 'reopen_settled', label: 'Voltar Pagamento', shortLabel: 'Voltar Pag.' },
];

const ALL_PERM_KEYS: PermissionKey[] = ALL_PERMISSIONS.map((p) => p.key);

function fullMap(): ModulePermissionsMap {
  const map: ModulePermissionsMap = {};
  for (const m of ALL_MODULES) {
    map[m.id] = [...ALL_PERM_KEYS];
  }
  return map;
}

export const BUILT_IN_ROLES: RoleDefinition[] = [
  {
    id: 'superadmin',
    name: 'Superadministrador',
    description: 'Gestão global do sistema, multiempresa (Portugal e Brasil), perfis, segurança e auditoria total.',
    isSystem: true,
    isGlobalSuperAdmin: true,
    permissions: fullMap(),
  },
  {
    id: 'admin',
    name: 'Administrador',
    description: 'Administração integral das empresas autorizadas, utilizadores, perfis, finanças, contratos, frota e auditoria.',
    isSystem: true,
    permissions: fullMap(),
  },
  {
    id: 'manager',
    name: 'Gerente',
    description: 'Gestão operacional e comercial, aprovações, descontos, devolução de cauções, acompanhamento executivo e consulta de auditoria.',
    isSystem: true,
    permissions: {
      dashboard: ['view', 'read_details', 'print', 'export', 'view_financials'],
      parties: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'export', 'view_attachments', 'validate_documents'],
      vehicles: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'edit_prices', 'view_financials', 'access_documents', 'view_attachments', 'print', 'export'],
      contracts: ['view', 'read_details', 'create', 'edit', 'approve', 'cancel', 'sign', 'edit_prices', 'apply_discounts', 'authorize_deposit_refund', 'print', 'export'],
      inspections: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'sign', 'access_documents', 'view_attachments', 'print', 'export'],
      deposits: ['view', 'read_details', 'create', 'edit', 'approve', 'authorize_deposit_refund', 'view_financials', 'print', 'export'],
      clients: ['view', 'read_details', 'create', 'edit', 'print', 'export', 'access_documents'],
      tvde: ['view', 'read_details', 'create', 'edit', 'approve', 'view_financials', 'print', 'export'],
      finance: ['view', 'read_details', 'create', 'edit', 'approve', 'settle', 'view_financials', 'authorize_payments', 'print', 'export'],
      treasury: ['view', 'read_details', 'view_financials', 'print', 'export'],
      invoicing: ['view', 'read_details', 'create', 'edit', 'approve', 'cancel', 'view_financials', 'apply_discounts', 'print', 'export'],
      accounting: ['view', 'read_details', 'view_financials', 'print', 'export'],
      dre: ['view', 'read_details', 'view_financials', 'print', 'export'],
      reports: ['view', 'read_details', 'view_financials', 'view_attachments', 'view_audit', 'print', 'export'],
      purchasing: ['view', 'read_details', 'create', 'edit', 'approve', 'settle', 'cancel', 'view_financials', 'print', 'export'],
      maintenance: ['view', 'read_details', 'create', 'edit', 'approve', 'view_financials', 'print', 'export'],
      integrations: ['view', 'read_details', 'create', 'edit', 'approve', 'import', 'export', 'configure_integrations'],
      insurance: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'print', 'export'],
      fines_tolls: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'authorize_payments', 'print', 'export'],
      vehicle_sales: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'edit_prices', 'apply_discounts', 'view_financials', 'print', 'export'],
      sidao_ai: ['view', 'read_details', 'create', 'approve', 'view_financials', 'export'],
      portal: ['view', 'read_details', 'edit'],
      website: ['view', 'read_details', 'create', 'edit', 'approve'],
      security_backup: ['view', 'read_details', 'export'],
      documents: ['view', 'read_details', 'create', 'edit', 'access_documents', 'print', 'export'],
      users: ['view', 'read_details'],
      roles: ['view', 'read_details'],
      audit: ['view', 'read_details', 'view_audit', 'print'],
      settings: ['view', 'read_details'],
    },
  },
  {
    id: 'finance',
    name: 'Financeiro',
    description: 'Gestão de faturação, contas a receber/pagar, tesouraria, liquidações, estornos, bancos, autorizações de pagamento e cauções.',
    isSystem: true,
    permissions: {
      dashboard: ['view', 'read_details', 'view_financials', 'print', 'export'],
      parties: ['view', 'read_details', 'create', 'edit', 'export'],
      vehicles: ['view', 'read_details', 'view_financials', 'access_documents', 'view_attachments', 'print', 'export'],
      contracts: ['view', 'read_details', 'view_financials', 'authorize_deposit_refund', 'print', 'export'],
      inspections: ['view', 'read_details', 'access_documents', 'view_attachments', 'print', 'export'],
      deposits: ['view', 'read_details', 'create', 'edit', 'approve', 'authorize_deposit_refund', 'view_financials', 'print', 'export'],
      clients: ['view', 'read_details', 'edit'],
      tvde: ['view', 'read_details', 'create', 'edit', 'approve', 'view_financials', 'export'],
      finance: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'settle', 'reverse', 'cancel', 'view_financials', 'authorize_payments', 'print', 'export', 'import'],
      treasury: ['view', 'read_details', 'create', 'edit', 'settle', 'view_financials', 'authorize_payments', 'print', 'export'],
      invoicing: ['view', 'read_details', 'create', 'edit', 'approve', 'cancel', 'view_financials', 'apply_discounts', 'print', 'export', 'configure_integrations'],
      accounting: ['view', 'read_details', 'create', 'edit', 'view_financials', 'print', 'export'],
      dre: ['view', 'read_details', 'view_financials', 'print', 'export'],
      reports: ['view', 'read_details', 'view_financials', 'view_audit', 'print', 'export'],
      purchasing: ['view', 'read_details', 'create', 'edit', 'approve', 'settle', 'view_financials', 'authorize_payments', 'print', 'export', 'import'],
      maintenance: ['view', 'read_details', 'view_financials', 'approve', 'print', 'export'],
      integrations: ['view', 'read_details', 'create', 'edit', 'approve', 'import', 'export', 'view_financials'],
      insurance: ['view', 'read_details', 'create', 'edit', 'view_financials', 'authorize_payments', 'print', 'export'],
      fines_tolls: ['view', 'read_details', 'create', 'edit', 'approve', 'view_financials', 'authorize_payments', 'print', 'export'],
      vehicle_sales: ['view', 'read_details', 'view_financials', 'approve', 'print', 'export'],
      sidao_ai: ['view', 'read_details', 'create', 'view_financials', 'export'],
      documents: ['view', 'read_details', 'access_documents', 'print', 'export'],
      audit: ['view', 'read_details', 'view_audit'],
    },
  },
  {
    id: 'accountant',
    name: 'Contabilista',
    description: 'Gestão e validação do plano de contas SNC, diário, razão, balancete, IVA, fechos, DRE, consulta de auditoria e exportação SAF-T PT.',
    isSystem: true,
    permissions: {
      dashboard: ['view', 'read_details', 'view_financials', 'print', 'export'],
      parties: ['view', 'read_details', 'export'],
      vehicles: ['view', 'read_details', 'view_financials', 'access_documents', 'print', 'export'],
      contracts: ['view', 'read_details', 'view_financials', 'print', 'export'],
      deposits: ['view', 'read_details', 'view_financials', 'print', 'export'],
      tvde: ['view', 'read_details', 'view_financials', 'print', 'export'],
      finance: ['view', 'read_details', 'view_financials', 'print', 'export'],
      treasury: ['view', 'read_details', 'view_financials', 'print', 'export'],
      invoicing: ['view', 'read_details', 'view_financials', 'print', 'export'],
      accounting: ['view', 'read_details', 'create', 'edit', 'approve', 'view_financials', 'print', 'export', 'import'],
      dre: ['view', 'read_details', 'view_financials', 'print', 'export'],
      reports: ['view', 'read_details', 'view_financials', 'view_audit', 'print', 'export'],
      purchasing: ['view', 'read_details', 'view_financials', 'print', 'export'],
      maintenance: ['view', 'read_details', 'view_financials', 'print', 'export'],
      integrations: ['view', 'read_details', 'view_financials', 'export'],
      insurance: ['view', 'read_details', 'view_financials', 'export'],
      fines_tolls: ['view', 'read_details', 'view_financials', 'export'],
      vehicle_sales: ['view', 'read_details', 'view_financials', 'export'],
      sidao_ai: ['view', 'read_details', 'create', 'view_financials'],
      documents: ['view', 'read_details', 'access_documents', 'print', 'export'],
      audit: ['view', 'read_details', 'view_audit', 'export', 'export_audit'],
      settings: ['view', 'read_details'],
    },
  },
  {
    id: 'commercial',
    name: 'Comercial',
    description: 'Gestão de clientes, reservas, contratos, propostas, vistorias e aplicação de descontos comerciais.',
    isSystem: true,
    permissions: {
      dashboard: ['view', 'read_details'],
      parties: ['view', 'read_details', 'create', 'edit', 'export', 'view_attachments', 'validate_documents'],
      vehicles: ['view', 'read_details', 'print'],
      contracts: ['view', 'read_details', 'create', 'edit', 'sign', 'apply_discounts', 'print', 'export'],
      inspections: ['view', 'read_details', 'create', 'edit', 'sign', 'access_documents', 'view_attachments', 'print', 'export'],
      invoicing: ['view', 'read_details', 'create', 'edit', 'apply_discounts', 'print'],
      clients: ['view', 'read_details', 'create', 'edit', 'access_documents', 'print', 'export'],
      vehicle_sales: ['view', 'read_details', 'create', 'edit', 'apply_discounts', 'print', 'export'],
      reports: ['view', 'read_details', 'print'],
      sidao_ai: ['view', 'read_details', 'create'],
      website: ['view', 'read_details', 'edit'],
      documents: ['view', 'read_details', 'create', 'access_documents'],
    },
  },
  {
    id: 'fleet_manager',
    name: 'Gestor de Frota',
    description: 'Controlo integral da frota, disponibilidade, quilometragem, manutenção, IPO, IUC, telemetria Cartrack e seguros.',
    isSystem: true,
    permissions: {
      dashboard: ['view', 'read_details'],
      parties: ['view', 'read_details', 'create', 'edit', 'view_attachments', 'validate_documents'],
      vehicles: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'edit_prices', 'access_documents', 'print', 'export', 'import', 'configure_integrations'],
      contracts: ['view', 'read_details', 'print'],
      inspections: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'sign', 'access_documents', 'view_attachments', 'print', 'export'],
      tvde: ['view', 'read_details', 'create', 'edit'],
      purchasing: ['view', 'read_details', 'create', 'edit', 'approve', 'print', 'export'],
      maintenance: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'print', 'export'],
      integrations: ['view', 'read_details', 'create', 'edit', 'approve', 'import', 'export', 'configure_integrations'],
      insurance: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'print', 'export'],
      fines_tolls: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'approve', 'print', 'export'],
      vehicle_sales: ['view', 'read_details', 'create', 'edit', 'print'],
      reports: ['view', 'read_details', 'print', 'export'],
      documents: ['view', 'read_details', 'create', 'edit', 'archive', 'delete', 'restore', 'access_documents', 'print', 'export'],
    },
  },
  {
    id: 'mechanic',
    name: 'Oficina',
    description: 'Gestão de ordens de oficina, manutenção preventiva/corretiva, stock de peças, checklists técnicos e atualização de odómetro.',
    isSystem: true,
    permissions: {
      vehicles: ['view', 'read_details'],
      inspections: ['view', 'read_details', 'create', 'edit', 'access_documents', 'view_attachments', 'print'],
      purchasing: ['view', 'read_details', 'create'],
      maintenance: ['view', 'read_details', 'create', 'edit', 'print'],
      documents: ['view', 'read_details', 'access_documents'],
    },
  },
  {
    id: 'consulta',
    name: 'Consulta',
    description: 'Acesso estritamente de leitura às fichas autorizadas (sem criação, edição, arquivo, aprovação ou acesso a anexos privados).',
    isSystem: true,
    permissions: {
      dashboard: ['view', 'read_details'],
      parties: ['view', 'read_details'],
      vehicles: ['view', 'read_details'],
      contracts: ['view', 'read_details'],
      inspections: ['view', 'read_details'],
      clients: ['view', 'read_details'],
      tvde: ['view', 'read_details'],
      purchasing: ['view', 'read_details'],
      maintenance: ['view', 'read_details'],
      insurance: ['view', 'read_details'],
      fines_tolls: ['view', 'read_details'],
      reports: ['view', 'read_details'],
      documents: ['view', 'read_details'],
    },
  },
  {
    id: 'receptionist',
    name: 'Rececionista',
    description: 'Atendimento ao balcão, check-in/check-out de viaturas, emissão de contratos e registo de clientes.',
    isSystem: true,
    permissions: {
      parties: ['view', 'read_details', 'create', 'edit', 'view_attachments'],
      vehicles: ['view', 'read_details'],
      contracts: ['view', 'read_details', 'create', 'edit', 'sign', 'print'],
      inspections: ['view', 'read_details', 'create', 'edit', 'sign', 'access_documents', 'view_attachments', 'print', 'export'],
      deposits: ['view', 'read_details', 'create', 'print'],
      invoicing: ['view', 'read_details', 'create', 'print'],
      clients: ['view', 'read_details', 'create', 'edit', 'access_documents'],
      insurance: ['view', 'read_details'],
      fines_tolls: ['view', 'read_details', 'create'],
      documents: ['view', 'read_details', 'create', 'access_documents'],
    },
  },
  {
    id: 'employee',
    name: 'Funcionário',
    description: 'Acesso operacional básico para apoio administrativo, consulta de frota e documentação.',
    isSystem: true,
    permissions: {
      dashboard: ['view'],
      parties: ['view', 'read_details'],
      vehicles: ['view', 'read_details'],
      contracts: ['view', 'read_details', 'print'],
      inspections: ['view', 'read_details', 'print'],
      clients: ['view', 'read_details'],
      documents: ['view', 'read_details', 'access_documents'],
    },
  },
  {
    id: 'driver',
    name: 'Motorista',
    description: 'Consulta de viatura atribuída, fechos TVDE (Uber/Bolt) e documentos obrigatórios.',
    isSystem: true,
    permissions: {
      vehicles: ['view', 'read_details'],
      contracts: ['view', 'read_details', 'sign', 'print'],
      inspections: ['view', 'read_details', 'sign', 'print'],
      tvde: ['view', 'read_details'],
      insurance: ['view', 'read_details'],
      fines_tolls: ['view', 'read_details'],
      portal: ['view', 'read_details', 'create'],
      documents: ['view', 'read_details', 'access_documents'],
    },
  },
  {
    id: 'client',
    name: 'Cliente',
    description: 'Acesso restrito aos próprios contratos, faturas e documentos de aluguer.',
    isSystem: true,
    permissions: {
      portal: ['view', 'read_details', 'create'],
      contracts: ['view', 'read_details', 'sign', 'print'],
      inspections: ['view', 'read_details', 'sign', 'print'],
      documents: ['view', 'read_details', 'access_documents'],
    },
  },
];

export function resolveRole(roleId: string | undefined, customRoles: RoleDefinition[]): RoleDefinition {
  if (!roleId) {
    return BUILT_IN_ROLES.find((r) => r.id === 'employee')!;
  }
  const custom = customRoles.find((r) => r.id === roleId);
  if (custom) return custom;
  const builtIn = BUILT_IN_ROLES.find((r) => r.id === roleId);
  if (builtIn) return builtIn;
  // Backward compatibility aliases
  if (roleId === 'operator') return BUILT_IN_ROLES.find((r) => r.id === 'commercial')!;
  if (roleId === 'viewer' || roleId === 'readonly') return BUILT_IN_ROLES.find((r) => r.id === 'consulta')!;
  if (roleId === 'workshop') return BUILT_IN_ROLES.find((r) => r.id === 'mechanic')!;
  return BUILT_IN_ROLES.find((r) => r.id === 'employee')!;
}

export function hasModulePermission(
  role: RoleDefinition,
  moduleId: ModuleId,
  permission: PermissionKey,
  isSuperAdminFlag = false
): boolean {
  if (isSuperAdminFlag || role.isGlobalSuperAdmin || role.id === 'superadmin') {
    return true;
  }
  const perms = role.permissions?.[moduleId];
  if (!Array.isArray(perms)) return false;
  if (perms.includes(permission)) return true;
  // Treat 'archive' and 'delete' as interoperable for legacy roles that only had 'delete'
  if (permission === 'archive' && perms.includes('delete')) return true;
  if (permission === 'view_audit' && moduleId === 'audit' && perms.includes('view')) return true;
  if (permission === 'export_audit' && moduleId === 'audit' && perms.includes('export')) return true;
  return false;
}

export function flattenRolePermissions(role: RoleDefinition): string[] {
  if (role.isGlobalSuperAdmin || role.id === 'superadmin') {
    const all: string[] = [];
    for (const m of ALL_MODULES) {
      for (const p of ALL_PERM_KEYS) {
        all.push(`${m.id}:${p}`);
      }
    }
    return all;
  }
  const out: string[] = [];
  for (const [mod, perms] of Object.entries(role.permissions || {})) {
    if (!Array.isArray(perms)) continue;
    for (const p of perms) {
      out.push(`${mod}:${p}`);
    }
  }
  return Array.from(new Set(out)).sort();
}

export interface RolePermissionDiff {
  added: string[];
  removed: string[];
  changed: boolean;
}

/**
 * Computes exact added and removed permissions between two role definitions or permission maps.
 */
export function diffRolePermissions(
  before: RoleDefinition | ModulePermissionsMap | undefined,
  after: RoleDefinition | ModulePermissionsMap | undefined
): RolePermissionDiff {
  const toSet = (input: RoleDefinition | ModulePermissionsMap | undefined): Set<string> => {
    if (!input) return new Set();
    if ('permissions' in input && typeof (input as RoleDefinition).id === 'string') {
      return new Set(flattenRolePermissions(input as RoleDefinition));
    }
    const out = new Set<string>();
    for (const [mod, perms] of Object.entries(input as ModulePermissionsMap)) {
      if (!Array.isArray(perms)) continue;
      for (const p of perms) out.add(`${mod}:${p}`);
    }
    return out;
  };
  const bSet = toSet(before);
  const aSet = toSet(after);
  const added = Array.from(aSet).filter((k) => !bSet.has(k)).sort();
  const removed = Array.from(bSet).filter((k) => !aSet.has(k)).sort();
  return { added, removed, changed: added.length > 0 || removed.length > 0 };
}

export interface PrivilegeCheckResult {
  allowed: boolean;
  reason?: string;
  exceedingPermissions?: string[];
}

/**
 * Enforces anti-privilege-escalation:
 * 1. Actor must hold `manage_permissions` on `roles` or `users` (or be SuperAdmin).
 * 2. Actor cannot grant any permission (module:perm) they do not themselves hold.
 * 3. Non-superadmin cannot modify `superadmin` role or create a global superadmin role.
 */
export function checkRolePermissionEscalation(params: {
  actorRole: RoleDefinition;
  isActorSuperAdmin: boolean;
  targetRoleId: string;
  targetPermissions: ModulePermissionsMap;
  targetIsGlobalSuperAdmin?: boolean;
}): PrivilegeCheckResult {
  const { actorRole, isActorSuperAdmin, targetRoleId, targetPermissions, targetIsGlobalSuperAdmin } = params;

  if (isActorSuperAdmin || actorRole.isGlobalSuperAdmin || actorRole.id === 'superadmin') {
    return { allowed: true };
  }

  const canManage =
    hasModulePermission(actorRole, 'roles', 'manage_permissions', false) ||
    hasModulePermission(actorRole, 'users', 'manage_permissions', false);
  if (!canManage) {
    return {
      allowed: false,
      reason: `O perfil "${actorRole.name}" não tem permissão "Alterar permissões".`,
    };
  }

  if (targetRoleId === 'superadmin' || targetIsGlobalSuperAdmin) {
    return {
      allowed: false,
      reason: 'Apenas o Superadministrador pode gerir ou atribuir privilégios globais de Superadministrador.',
    };
  }

  const exceeding: string[] = [];
  for (const [mod, perms] of Object.entries(targetPermissions || {})) {
    if (!Array.isArray(perms)) continue;
    for (const perm of perms) {
      if (!hasModulePermission(actorRole, mod as ModuleId, perm as PermissionKey, false)) {
        exceeding.push(`${mod}:${perm}`);
      }
    }
  }

  if (exceeding.length > 0) {
    return {
      allowed: false,
      reason: `Bloqueio de escalada de privilégios: não pode atribuir permissões acima das do seu perfil (${exceeding.slice(0, 5).join(', ')}${exceeding.length > 5 ? '...' : ''}).`,
      exceedingPermissions: exceeding,
    };
  }

  return { allowed: true };
}

/**
 * Enforces anti-self-escalation and hierarchy limits when assigning a role to a user.
 */
export function checkUserRoleAssignment(params: {
  actorUid: string;
  actorRole: RoleDefinition;
  isActorSuperAdmin: boolean;
  targetUid: string;
  previousTargetRole?: RoleDefinition;
  nextTargetRole: RoleDefinition;
}): PrivilegeCheckResult {
  const { actorUid, actorRole, isActorSuperAdmin, targetUid, previousTargetRole, nextTargetRole } = params;

  // Prevent non-superadmin self-escalation
  if (!isActorSuperAdmin && actorUid && targetUid && actorUid === targetUid) {
    const prevId = previousTargetRole?.id || actorRole.id;
    if (nextTargetRole.id !== prevId) {
      return {
        allowed: false,
        reason: 'Um utilizador não pode alterar ou elevar o seu próprio perfil de permissões.',
      };
    }
  }

  if (isActorSuperAdmin || actorRole.isGlobalSuperAdmin || actorRole.id === 'superadmin') {
    return { allowed: true };
  }

  const canManage =
    hasModulePermission(actorRole, 'users', 'manage_permissions', false) ||
    hasModulePermission(actorRole, 'roles', 'manage_permissions', false);
  if (!canManage) {
    return {
      allowed: false,
      reason: `O perfil "${actorRole.name}" não tem autorização para alterar perfis ou permissões de utilizadores.`,
    };
  }

  if (nextTargetRole.id === 'superadmin' || nextTargetRole.isGlobalSuperAdmin) {
    return {
      allowed: false,
      reason: 'Apenas o Superadministrador pode atribuir o perfil Superadministrador.',
    };
  }

  // Verify every permission in nextTargetRole is within actorRole's own permissions
  return checkRolePermissionEscalation({
    actorRole,
    isActorSuperAdmin: false,
    targetRoleId: nextTargetRole.id,
    targetPermissions: nextTargetRole.permissions,
    targetIsGlobalSuperAdmin: nextTargetRole.isGlobalSuperAdmin,
  });
}

export function isAdministratorRole(roleId: string | undefined): boolean {
  return roleId === 'superadmin' || roleId === 'admin';
}

export function isUserAccountActive(profile: Pick<UserProfile, 'active' | 'accountStatus' | 'archived'> | null | undefined): boolean {
  if (!profile) return false;
  if (profile.archived === true) return false;
  if (profile.active === false) return false;
  if (
    profile.accountStatus === 'pending_approval' ||
    profile.accountStatus === 'blocked' ||
    profile.accountStatus === 'deactivated' ||
    profile.accountStatus === 'archived'
  ) {
    return false;
  }
  return true;
}

/**
 * Resolves which of the three SAF portals ('erp', 'client', 'driver') a user is authorized to enter.
 * Pending/deactivated/archived accounts get [] unless isSuperAdmin is true.
 */
export function resolveUserEffectivePanels(
  profile: Partial<UserProfile> | null | undefined,
  isSuperAdmin = false
): PortalPanelId[] {
  if (isSuperAdmin) {
    const panels = new Set<PortalPanelId>(['erp']);
    if (Array.isArray(profile?.authorizedPanels)) {
      for (const p of profile.authorizedPanels) {
        if (p === 'erp' || p === 'client' || p === 'driver') panels.add(p);
      }
    }
    if (profile?.linkedClientId) panels.add('client');
    if (profile?.linkedDriverId) panels.add('driver');
    return Array.from(panels);
  }

  if (!profile || !isUserAccountActive(profile as UserProfile)) {
    return [];
  }

  const validExplicit = Array.isArray(profile.authorizedPanels)
    ? profile.authorizedPanels.filter((p): p is PortalPanelId => p === 'erp' || p === 'client' || p === 'driver')
    : [];

  if (validExplicit.length > 0) {
    const out = new Set<PortalPanelId>(validExplicit);
    if (profile.linkedClientId && profile.role === 'client') out.add('client');
    if (profile.linkedDriverId && profile.role === 'driver') out.add('driver');
    return Array.from(out);
  }

  const out = new Set<PortalPanelId>();
  if (profile.role === 'client') {
    out.add('client');
    if (profile.linkedDriverId) out.add('driver');
  } else if (profile.role === 'driver') {
    out.add('driver');
    if (profile.linkedClientId) out.add('client');
  } else {
    out.add('erp');
    if (profile.linkedClientId) out.add('client');
    if (profile.linkedDriverId) out.add('driver');
  }
  return Array.from(out);
}

/**
 * Evaluates a module permission taking into account per-user Company x Branch x Module overrides
 * (`scopedPermissions`), falling back to the user's role template when no explicit scope override exists.
 */
export function hasScopedModulePermission(params: {
  profile?: Partial<UserProfile> | null;
  role: RoleDefinition;
  moduleId: ModuleId;
  permission: PermissionKey;
  companyId?: string;
  branchId?: string;
  isSuperAdmin?: boolean;
}): boolean {
  const { profile, role, moduleId, permission, companyId, branchId, isSuperAdmin = false } = params;
  if (isSuperAdmin || role.isGlobalSuperAdmin || role.id === 'superadmin') {
    return true;
  }
  if (profile && !isUserAccountActive(profile as UserProfile)) {
    return false;
  }
  if (
    companyId &&
    Array.isArray(profile?.allowedCompanyIds) &&
    profile.allowedCompanyIds.length > 0 &&
    !profile.allowedCompanyIds.includes(companyId)
  ) {
    return false;
  }
  if (
    branchId &&
    branchId !== 'all' &&
    Array.isArray(profile?.allowedBranchIds) &&
    profile.allowedBranchIds.length > 0 &&
    !profile.allowedBranchIds.includes(branchId)
  ) {
    return false;
  }

  const scoped: ScopedPermissionsMap | undefined = profile?.scopedPermissions;
  if (scoped && typeof scoped === 'object') {
    const candidates: (PermissionKey[] | undefined)[] = [];
    if (companyId && branchId && branchId !== 'all') {
      candidates.push(scoped[companyId]?.[branchId]?.[moduleId]);
    }
    if (companyId) {
      candidates.push(scoped[companyId]?.all?.[moduleId]);
    }
    candidates.push(scoped.all?.all?.[moduleId]);

    for (const explicitPerms of candidates) {
      if (Array.isArray(explicitPerms)) {
        if (explicitPerms.includes(permission)) return true;
        if (permission === 'archive' && explicitPerms.includes('delete')) return true;
        if (permission === 'read_details' && explicitPerms.includes('view')) return true;
        if (permission === 'view_audit' && moduleId === 'audit' && explicitPerms.includes('view')) return true;
        if (permission === 'export_audit' && moduleId === 'audit' && explicitPerms.includes('export')) return true;
        return false;
      }
    }
  }

  return hasModulePermission(role, moduleId, permission, false);
}

/**
 * Protects the last active administrator from being deactivated, archived, deleted, or demoted.
 */
export function canModifyOrDeactivateAdmin(params: {
  users: Pick<UserProfile, 'uid' | 'id' | 'role' | 'active' | 'accountStatus' | 'archived'>[];
  targetUid: string;
  nextRole?: string;
  nextActive?: boolean;
  nextArchived?: boolean;
  nextAccountStatus?: string;
  isDeleting?: boolean;
}): { allowed: boolean; reason?: string; activeAdminCount: number } {
  const { users, targetUid, nextRole, nextActive, nextArchived, nextAccountStatus, isDeleting = false } = params;
  const activeAdmins = users.filter(
    (u) => isAdministratorRole(u.role) && isUserAccountActive(u)
  );
  const target = users.find((u) => u.uid === targetUid || u.id === targetUid);
  if (!target) {
    return { allowed: true, activeAdminCount: activeAdmins.length };
  }
  const targetIsCurrentlyActiveAdmin = isAdministratorRole(target.role) && isUserAccountActive(target);
  if (!targetIsCurrentlyActiveAdmin) {
    return { allowed: true, activeAdminCount: activeAdmins.length };
  }

  const resultingRole = nextRole ?? target.role;
  const resultingActive = isDeleting ? false : (nextActive ?? target.active);
  const resultingArchived = isDeleting ? true : (nextArchived ?? target.archived ?? false);
  const resultingStatus = isDeleting ? 'archived' : (nextAccountStatus ?? target.accountStatus ?? (resultingActive ? 'active' : 'deactivated'));

  const remainsActiveAdmin =
    isAdministratorRole(resultingRole) &&
    isUserAccountActive({
      active: resultingActive,
      archived: resultingArchived,
      accountStatus: resultingStatus as UserProfile['accountStatus'],
    });

  if (!remainsActiveAdmin && activeAdmins.length <= 1) {
    return {
      allowed: false,
      activeAdminCount: activeAdmins.length,
      reason: 'Proteção de segurança: não é possível desativar, arquivar, excluir ou rebaixar o último administrador ativo do sistema.',
    };
  }

  return { allowed: true, activeAdminCount: activeAdmins.length };
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeImageSrc(src: string): boolean {
  if (!src.trim()) return true;
  if (src.startsWith('/src/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return true;
  return isSafeHttpUrl(src);
}
