import type { Timestamp } from 'firebase/firestore';

export type LanguageCode = 'pt-PT' | 'pt-BR' | 'en' | 'fr';

export type CountryCode = 'PT' | 'BR';

export type BuiltInRoleId =
  | 'superadmin'
  | 'admin'
  | 'manager'
  | 'finance'
  | 'accountant'
  | 'commercial'
  | 'receptionist'
  | 'fleet_manager'
  | 'mechanic'
  | 'consulta'
  | 'employee'
  | 'driver'
  | 'client';

export type UserRole = BuiltInRoleId | string;

export type ModuleId =
  | 'dashboard'
  | 'parties'
  | 'vehicles'
  | 'contracts'
  | 'inspections'
  | 'deposits'
  | 'clients'
  | 'tvde'
  | 'finance'
  | 'treasury'
  | 'accounting'
  | 'dre'
  | 'reports'
  | 'invoicing'
  | 'purchasing'
  | 'maintenance'
  | 'integrations'
  | 'insurance'
  | 'fines_tolls'
  | 'vehicle_sales'
  | 'sidao_ai'
  | 'portal'
  | 'website'
  | 'security_backup'
  | 'documents'
  | 'users'
  | 'roles'
  | 'audit'
  | 'settings';

export type PermissionKey =
  | 'view'
  | 'read_details'
  | 'create'
  | 'edit'
  | 'archive'
  | 'delete'
  | 'restore'
  | 'approve'
  | 'settle'
  | 'reverse'
  | 'edit_settled'
  | 'reopen_settled'
  | 'cancel'
  | 'print'
  | 'export'
  | 'import'
  | 'sign'
  | 'view_financials'
  | 'edit_prices'
  | 'apply_discounts'
  | 'authorize_payments'
  | 'authorize_deposit_refund'
  | 'access_documents'
  | 'view_attachments'
  | 'validate_documents'
  | 'manage_templates'
  | 'manage_permissions'
  | 'view_audit'
  | 'export_audit'
  | 'configure_integrations';

export type ModulePermissionsMap = Partial<Record<ModuleId, PermissionKey[]>>;

export interface RoleDefinition {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  isGlobalSuperAdmin?: boolean;
  permissions: ModulePermissionsMap;
  ownerId?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface WorkspaceTab {
  id: string;
  moduleId: ModuleId;
  labelKey: string;
  customTitle?: string;
  filterPreset?: Record<string, string>;
  highlightId?: string;
}

export type PortalPanelId = 'erp' | 'client' | 'driver';

export type UserAccountStatus =
  | 'pending_approval'
  | 'active'
  | 'invited'
  | 'blocked'
  | 'deactivated'
  | 'archived';

/**
 * Granular per-user permissions scoped by Company -> Branch ('all' or branchId) -> Module -> Actions.
 */
export type ScopedPermissionsMap = Record<string, Record<string, ModulePermissionsMap>>;

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  jobTitle?: string;
  department?: string;
  active: boolean;
  accountStatus?: UserAccountStatus;
  blockedReason?: string;
  twoFactorEnabled?: boolean;
  allowedCompanyIds?: string[];
  allowedBranchIds?: string[];
  authorizedPanels?: PortalPanelId[];
  linkedClientId?: string;
  linkedDriverId?: string;
  scopedPermissions?: ScopedPermissionsMap;
  boundFirebaseUid?: string;
  approvedAt?: string;
  approvedBy?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  invitedAt?: string;
  invitedBy?: string;
  deactivatedAt?: string;
  deactivatedBy?: string;
  lastLoginAt?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface UserMfaConfig {
  enabled: boolean;
  secret: string;
  backupCodes: string[];
  updatedAt?: Timestamp | string;
}

export interface UserSession {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  deviceLabel: string;
  companyId?: string;
  revoked: boolean;
  startedAt?: Timestamp | string;
  lastSeenAt?: Timestamp | string;
}

export interface AccessLog {
  id: string;
  uid: string;
  userEmail: string;
  userName: string;
  eventType:
    | 'login_google'
    | 'login_password'
    | 'logout'
    | 'password_reset'
    | '2fa_enabled'
    | '2fa_disabled'
    | '2fa_verified'
    | '2fa_failed'
    | 'session_revoked'
    | 'blocked_attempt';
  deviceLabel: string;
  companyId?: string;
  details?: string;
  createdAt?: Timestamp | string;
}

export type AuditActionType =
  | 'create'
  | 'update'
  | 'archive'
  | 'soft_delete'
  | 'restore'
  | 'permanent_delete'
  | 'approve'
  | 'cancel'
  | 'import'
  | 'export'
  | 'settle'
  | 'reverse'
  | 'permission_change'
  | 'access_denied'
  | 'sensitive_access'
  | 'user_invited'
  | 'user_deactivated'
  | 'user_archived'
  | 'user_approved'
  | 'admin_uid_bound'
  | 'session_revoked';

export type AuditOriginType = 'user' | 'integration' | 'automation';

export type AuditOutcomeType = 'success' | 'denied' | 'failed';

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  companyId?: string;
  companyName?: string;
  branchId?: string;
  branchName?: string;
  module: ModuleId | 'companies' | 'roles';
  recordId: string;
  recordLabel: string;
  action: AuditActionType;
  origin?: AuditOriginType;
  integrationName?: string;
  triggeredByUid?: string;
  triggeredByName?: string;
  outcome?: AuditOutcomeType;
  reason?: string;
  vehiclePlate?: string;
  contractNumber?: string;
  utcTimestamp?: string;
  addedPermissions?: string[];
  removedPermissions?: string[];
  details?: string;
  changedFields?: string[];
  beforeData?: Record<string, unknown>;
  afterData?: Record<string, unknown>;
  createdAt?: Timestamp | string;
}

export interface CompanyBranch {
  id: string;
  companyId?: string;
  name: string;
  code?: string;
  address?: string;
  postalCode?: string;
  city: string;
  phone?: string;
  email?: string;
  status?: 'active' | 'archived';
  active: boolean;
}

export interface DocumentSeriesConfig {
  id: string;
  docType: 'invoice' | 'receipt' | 'credit_note' | 'contract' | 'quote' | 'transport';
  prefix: string;
  year: number;
  nextNumber: number;
  active: boolean;
}

export type RentalModality = 'rental' | 'tvde' | 'slot';

export interface ContractTemplateVersionEntry {
  version: number;
  updatedAt: string;
  updatedBy: string;
  note?: string;
  body: string;
}

export interface ContractTemplateConfig {
  id: string;
  name: string;
  type: ContractType;
  body: string;
  active: boolean;
  version?: number;
  isDefault?: boolean;
  status?: 'active' | 'archived';
  isDraftMinuta?: boolean;
  legalReviewNote?: string;
  sourceFileName?: string;
  requiredFields?: string[];
  versionHistory?: ContractTemplateVersionEntry[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface VehicleCatalogOptions {
  brands?: string[];
  modelsByBrand?: Record<string, string[]>;
  colors?: string[];
  versions?: string[];
}

export interface CompanyConfig {
  id: string;
  companyName: string; // Razão social
  tradeName: string; // Nome comercial
  taxId: string; // NIF/NIPC (PT) ou CNPJ (BR)
  country: CountryCode;
  currency: string;
  timezone?: string;
  address: string;
  postalCode: string;
  city: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  logoUrl?: string;
  signatureUrl?: string;
  shareCapital: string; // Capital social
  commercialData: string; // Registo comercial / Inscrição estadual
  cae: string; // CAE (PT) / CNAE (BR)
  iban: string;
  bicSwift: string;
  vatRegime: string; // Regime de IVA / Tributário
  taxRate: number; // Taxa IVA / Imposto principal (%)
  retentionRate: number; // Retenção na fonte (%)
  fiscalNotes: string;
  documentSeries: DocumentSeriesConfig[];
  contractTemplates: ContractTemplateConfig[];
  rentalRules: {
    minDriverAge: number;
    minLicenseYears: number;
    includedDailyKm: number;
    extraKmRate: number;
    fuelPolicy: string;
    gracePeriodHours: number;
    termsSummary: string;
    tvdeDefaultVatPct?: number;
    tvdeDefaultTenantFeePct?: number;
    tvdeDefaultSlotWeeklyFee?: number;
  };
  depositConfig: {
    defaultRentalDeposit: number;
    defaultTvdeDeposit: number;
    refundBusinessDays: number;
    acceptedMethods: string;
  };
  penaltiesConfig: {
    lateInterestAnnualPct: number;
    fineAdminFee: number;
    lateReturnHourlyPct: number;
    tollAdminFee: number;
  };
  autoNumbering: {
    enabled: boolean;
    includeYear: boolean;
    padDigits: number;
    contractPrefix: string;
    transactionPrefix: string;
  };
  branches: CompanyBranch[];
  documentAlertDays?: number[]; // Ex: [30, 15, 7, 0] dias antes do vencimento
  vehicleCatalog?: VehicleCatalogOptions;
  financeAccountingRules?: {
    multiMonthRevenueRule: 'prorate_by_days' | 'prorate_equal_months' | 'on_issue';
    lowCashAlertThreshold: number;
    duplicateWindowDays?: number;
    customCategories?: Array<{
      id: string;
      code: string;
      label: string;
      type: 'income' | 'expense';
      dreGroup: string;
    }>;
  };
  defaultLanguage: LanguageCode;
  active: boolean;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface SoftDeletable {
  companyId?: string;
  branchId?: string;
  deletedAt?: string;
  deletedBy?: string;
  deletedByName?: string;
  updatedBy?: string;
  updatedByName?: string;
}

export type VehicleFuelType =
  | 'diesel'
  | 'petrol'
  | 'lpg'
  | 'hybrid'
  | 'plugin_hybrid'
  | 'electric'
  | 'other';
export type VehicleCombustionFuel = 'petrol' | 'diesel' | 'lpg' | 'other';
export type VehicleBodyType =
  | 'sedan'
  | 'hatchback'
  | 'wagon'
  | 'suv'
  | 'mpv'
  | 'van'
  | 'commercial'
  | 'coupe'
  | 'convertible'
  | 'pickup'
  | 'other';
export type VehicleAuthorizedUse = 'private_rental' | 'tvde' | 'uber_eats' | 'slot';
export type VehicleAccountingClassification =
  | 'fixed_asset_tangible'
  | 'inventory_merchandise'
  | 'financial_leasing'
  | 'operating_lease';
export type VehiclePurchasePaymentStatus = 'paid' | 'partial' | 'pending' | 'financed';
export type VehicleMileageSource =
  | 'purchase'
  | 'manual'
  | 'delivery_checklist'
  | 'return_checklist'
  | 'workshop'
  | 'cartrack'
  | 'odometer_correction'
  | 'odometer_replacement';

export interface VehiclePlateHistoryEntry {
  plate: string;
  country: string;
  fromDate: string;
  toDate?: string;
  changedBy?: string;
  reason?: string;
}

export interface VehicleMileageReading {
  id: string;
  km: number;
  dateTime: string;
  source: VehicleMileageSource;
  recordedBy: string;
  recordedByUid?: string;
  referenceId?: string;
  referenceLabel?: string;
  notes?: string;
  discrepancyFlag?: boolean;
  discrepancyDelta?: number;
  reviewStatus?: 'valid' | 'pending_review' | 'resolved';
  justification?: string;
  odometerReplaced?: boolean;
  previousOdometerFinalKm?: number;
  newOdometerStartKm?: number;
}

export interface VehiclePurchaseExpenseItem {
  id: string;
  type: 'transport' | 'legalization' | 'preparation' | 'other';
  description: string;
  amount: number;
  date: string;
  documentRef?: string;
  supplierName?: string;
  linkedTransactionId?: string;
  attachmentId?: string;
}

export interface VehiclePrivateAttachment extends SoftDeletable {
  id: string;
  vehicleId: string;
  category: 'purchase_invoice' | 'purchase_expense' | 'dua' | 'insurance' | 'ipo' | 'iuc' | 'tvde' | 'other';
  title: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  isFinancialSensitive?: boolean;
  uploadedBy: string;
  uploadedByUid: string;
  uploadedAt: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface VehicleDocumentSnapshot {
  vehicleId: string;
  internalCode?: string;
  plate: string;
  plateCountry?: string;
  vin?: string;
  brand: string;
  model: string;
  version?: string;
  year?: number;
  color?: string;
  fuelType: VehicleFuelType;
  hybridCombustionFuel?: VehicleCombustionFuel;
  capturedAt: string;
}

export type VehicleTransmission = 'manual' | 'automatic' | 'semi_automatic';
export type VehicleStatus =
  | 'available'
  | 'reserved'
  | 'rented'
  | 'tvde'
  | 'uber_eats'
  | 'slot'
  | 'maintenance'
  | 'damaged'
  | 'blocked'
  | 'for_sale'
  | 'sold'
  | 'inactive';

export interface VehicleMediaItem {
  id: string;
  kind: 'photo' | 'video';
  title: string;
  url: string;
  uploadedAt: string;
}

export type PreventivePlanItemType =
  | 'revision'
  | 'oil'
  | 'filters'
  | 'brakes'
  | 'tires'
  | 'battery'
  | 'timing_belt';

export interface VehiclePreventivePlan {
  id: string;
  itemType: PreventivePlanItemType;
  label: string;
  intervalKm?: number;
  intervalMonths?: number;
  intervalDays?: number;
  triggerMode: 'whichever_first' | 'km_only' | 'date_only';
  warningKmBefore?: number;
  warningDaysBefore?: number;
  lastDoneDate?: string;
  lastDoneKm?: number;
  lastOrderId?: string;
  nextDueKm?: number;
  nextDueDate?: string;
  active: boolean;
  notes?: string;
}

export interface VehicleTransferHistoryEntry {
  id: string;
  origin: 'fleet' | 'seminovos';
  destination: 'fleet' | 'seminovos';
  transferDate: string;
  timestamp: string;
  reason: string;
  initialSaleStatus?: 'preparing' | 'available';
  actorUid: string;
  actorName: string;
  dealId?: string;
  websiteUnpublished?: boolean;
}

export type VehicleOwnershipType = 'group_company' | 'external_partner' | 'private_owner';
export type VehicleCustodyStatus = 'own' | 'loaned' | 'transferred';

export interface VehicleInterCompanyTransfer {
  id: string;
  type: 'loan' | 'transfer' | 'return';
  fromCompanyId: string;
  fromCompanyName: string;
  toCompanyId: string;
  toCompanyName: string;
  ownerCompanyId?: string;
  ownerCompanyName?: string;
  date: string;
  expectedReturnDate?: string;
  kmAtTransfer?: number;
  reason: string;
  notes?: string;
  actorUid: string;
  actorName: string;
  timestamp: string;
}

export type VehicleFieldSource =
  | 'apivehiculo'
  | 'checkviatura_pdf'
  | 'dua_pdf'
  | 'dua_ocr'
  | 'vin_nhtsa'
  | 'manual';

export interface VehicleFieldProvenanceEntry {
  source: VehicleFieldSource;
  updatedAt: string;
  documentRef?: string;
}

export interface Vehicle extends SoftDeletable {
  id: string;
  internalCode?: string; // Identificador interno permanente (ex: VTR-0001)
  // Proprietário Legal & Transferência / Empréstimo entre Empresas
  ownerType?: VehicleOwnershipType;
  ownerCompanyId?: string;
  ownerCompanyName?: string;
  ownerCompanyNif?: string;
  custodyStatus?: VehicleCustodyStatus;
  loanedToCompanyId?: string;
  loanedToCompanyName?: string;
  loanStartDate?: string;
  loanExpectedReturnDate?: string;
  loanReason?: string;
  interCompanyTransfers?: VehicleInterCompanyTransfer[];
  plate: string;
  plateCountry?: string; // Ex: 'PT'
  plateHistory?: VehiclePlateHistoryEntry[];
  firstRegistrationDate?: string; // Data da 1.ª matrícula (YYYY-MM-DD, YYYY-MM ou YYYY)
  firstRegistrationPrecision?: 'day' | 'month' | 'year';
  portugalRegistrationDate?: string; // Data da matrícula em Portugal (viaturas importadas)
  portugalRegistrationPrecision?: 'day' | 'month' | 'year';
  fieldProvenance?: Record<string, VehicleFieldProvenanceEntry>;
  brand: string;
  model: string;
  version?: string;
  year: number;
  color?: string;
  bodyType?: VehicleBodyType;
  vin?: string;
  category?: string;
  fuelType: VehicleFuelType;
  hybridCombustionFuel?: VehicleCombustionFuel; // Para híbridos / híbridos plug-in
  engineDisplacement?: string; // Cilindrada (cc)
  powerHp?: number; // Potência (cv)
  transmission?: VehicleTransmission;
  doors?: number;
  seats?: number;
  status: VehicleStatus;
  authorizedUses?: VehicleAuthorizedUse[];
  currentKm: number;
  initialKm?: number; // Quilometragem na compra
  odometerOffsetKm?: number; // Acumulado anterior caso o conta-quilómetros tenha sido substituído
  mileageHistory?: VehicleMileageReading[];
  dailyRate: number;
  weeklyRate?: number;
  monthlyRate?: number;
  // Compra e Custos (acesso protegido por vehicles:view_financials)
  acquisitionDate?: string;
  supplierPartyId?: string;
  supplier?: string;
  purchasePrice?: number;
  purchaseCurrency?: string;
  purchaseVatRate?: number;
  purchaseVatAmount?: number;
  purchaseTotalAmount?: number;
  purchaseInvoiceRef?: string;
  purchaseAttachmentId?: string;
  purchasePaymentMethod?: string;
  purchasePaymentStatus?: VehiclePurchasePaymentStatus;
  purchasePaidAmount?: number;
  purchaseInstallmentsCount?: number;
  linkedPayableTransactionId?: string;
  purchaseExpenses?: VehiclePurchaseExpenseItem[];
  accountingClassification?: VehicleAccountingClassification;
  marketValue?: number;
  salePrice?: number;
  financingEntity?: string;
  financingContractRef?: string;
  financingBalance?: number;
  monthlyInstallment?: number;
  depreciationAnnualPct?: number;
  // Documentação Legal & TVDE
  insuranceProvider?: string;
  insurancePolicyNumber?: string;
  insuranceExpiry?: string;
  insuranceAttachmentId?: string;
  iucAmount?: number;
  iucExpiry?: string;
  iucAttachmentId?: string;
  inspectionExpiry?: string; // IPO
  inspectionAttachmentId?: string;
  duaReference?: string;
  duaExpiry?: string;
  duaAttachmentId?: string;
  tvdeLicenseNumber?: string;
  tvdeLicenseExpiry?: string;
  tvdeAttachmentId?: string;
  tiresSpec?: string;
  tiresCondition?: string;
  lastTireChangeDate?: string;
  nextServiceKm?: number;
  nextServiceDate?: string;
  gpsLocation?: {
    address?: string;
    lat?: number;
    lng?: number;
    provider?: string;
    updatedAt?: string;
  };
  media?: VehicleMediaItem[];
  keysAvailable?: number;
  keysNotes?: string;
  equipment?: string[];
  externalRefs?: {
    cartrackId?: string;
    drive360Id?: string;
    tecdocKType?: string;
    lastLookupSource?: string;
    lastLookupAt?: string;
  };
  bookValue?: number;
  preventivePlans?: VehiclePreventivePlan[];
  transferHistory?: VehicleTransferHistoryEntry[];
  workshopBlockedByOrderId?: string;
  workshopBlockedFrom?: string;
  workshopBlockedUntil?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type ClientType = 'client' | 'driver' | 'both';
export type ClientEntityKind = 'individual' | 'company';
export type ClientStatus = 'active' | 'overdue' | 'blocked';

export interface ClientIdDocument {
  docType?: string; // CC, BI, Passaporte, Título Residência, RG, CNH
  number?: string;
  issuingCountry?: string;
  issueDate?: string;
  expiryDate?: string;
  frontImageUrl?: string;
  backImageUrl?: string;
}

export interface ClientDrivingLicense {
  number?: string;
  issuingCountry?: string;
  categories?: string; // ex: B, B1, A
  issueDate?: string;
  expiryDate?: string;
  restrictions?: string;
  frontImageUrl?: string;
  backImageUrl?: string;
}

export interface ClientAttachment {
  id: string;
  title: string;
  fileType: string;
  uploadedAt: string;
  dataUrl: string;
}

export type TvdeBillingModel = 'commission' | 'rent' | 'hybrid';
export type TvdeDriverCategory = 'slot' | 'locatario';

export interface TvdeDriverProfile {
  uberCode?: string;
  boltCode?: string;
  uberEatsCode?: string;
  tvdeCertificateNumber?: string;
  tvdeCertificateExpiry?: string;
  criminalRecordRef?: string;
  criminalRecordIssueDate?: string;
  criminalRecordValidityMonths?: number;
  criminalRecordExpiry?: string;
  activeContractId?: string;
  currentVehicleId?: string;
  currentVehiclePlate?: string;
  tvdeCategory?: TvdeDriverCategory; // 'slot' (viatura própria + taxa semanal) ou 'locatario' (viatura SAF)
  tvdeVatPct?: number; // IVA TVDE aplicado ao motorista (ex.: 6%)
  slotWeeklyFee?: number; // Taxa semanal fixa de Slot (ex.: 30 €, 37.50 €, 50 €)
  tenantAdminFeePct?: number; // Taxa administrativa Locatário (%) (ex.: 4%)
  customRulesEnabled?: boolean; // Motorista com regra personalizada face ao padrão da frota
  commissionPct?: number; // % do motorista
  companyPct?: number; // % da empresa
  weeklyRent?: number; // aluguer semanal
  billingModel?: TvdeBillingModel;
  accumulatedBalance?: number;
  platformCommissionAlreadyDeducted?: boolean; // Evita descontar duas vezes comissões já retidas pela Uber/Bolt
  deductFuelPct?: number; // % de combustível a imputar ao motorista (default 100)
  deductViaVerdePct?: number; // % de Via Verde a imputar ao motorista (default 100)
  deductFinesAuto?: boolean; // Descontar multas aprovadas automaticamente no acerto
}

export interface Client extends SoftDeletable {
  id: string;
  partyId?: string;
  clientCode?: string;
  entityKind?: ClientEntityKind;
  name: string;
  type: ClientType;
  nif?: string;
  cpfCnpj?: string;
  nationality?: string;
  birthDate?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  streetNumber?: string;
  addressComplement?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  primaryContactName?: string;
  profession?: string;
  companyLabel?: string;
  iban?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  photoUrl?: string;
  creditLimit?: number;
  licenseNumber?: string;
  licenseExpiry?: string;
  idDocument?: ClientIdDocument;
  drivingLicense?: ClientDrivingLicense;
  attachments?: ClientAttachment[];
  tvdeProfile?: TvdeDriverProfile;
  status: ClientStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type ClientEventType = 'incident' | 'fine';
export type ClientEventStatus = 'open' | 'paid' | 'disputed' | 'resolved';

export interface ClientEvent extends SoftDeletable {
  id: string;
  eventType: ClientEventType;
  clientId: string;
  clientName: string;
  vehicleId?: string;
  vehiclePlate?: string;
  date: string;
  title: string;
  reference?: string;
  amount: number;
  status: ClientEventStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface DriverVehicleAssignment extends SoftDeletable {
  id: string;
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehiclePlate: string;
  startDateTime: string; // ISO local YYYY-MM-DDTHH:mm
  endDateTime?: string; // ISO local YYYY-MM-DDTHH:mm
  startKm?: number;
  endKm?: number;
  active: boolean;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type SettlementStatus = 'open' | 'settled';
export type SettlementApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface DriverSettlementPayment {
  id: string;
  date: string;
  amount: number;
  direction: 'paid_to_driver' | 'received_from_driver';
  method: PaymentMethod;
  bankAccountId?: string;
  reference?: string;
  notes?: string;
  transactionId?: string;
  recordedBy: string;
  recordedAt: string;
}

export interface DriverSettlement extends SoftDeletable {
  id: string;
  settlementNumber?: string;
  driverId: string;
  driverName: string;
  vehicleId?: string;
  vehiclePlate?: string;
  periodStart: string;
  periodEnd: string;
  billingModel?: TvdeBillingModel;
  // Receitas detalhadas
  uberGross: number;
  boltGross: number;
  uberEatsGross: number;
  tips?: number;
  incentives?: number;
  totalGross: number;
  // Comissões das plataformas + proteção contra duplo desconto
  uberPlatformFee?: number;
  boltPlatformFee?: number;
  uberEatsPlatformFee?: number;
  platformFeesTotal?: number;
  platformCommissionAlreadyDeducted?: boolean; // true => valores Uber/Bolt já vêm líquidos da comissão da plataforma
  netPlatformRevenue?: number;
  // Regras e comissão da SAF
  commissionPct: number; // % do motorista
  companyPct: number; // % da SAF
  driverShare: number;
  companyShare: number; // Comissão da SAF
  // Custos e encargos operacionais discriminados
  weeklyRent: number;
  fuelPrioCost?: number;
  fuelGalpCost?: number;
  electricChargingCost?: number;
  fuelCost: number; // Total combustíveis + carregamentos elétricos
  viaVerdeCost?: number;
  tollsCost: number; // Total portagens / Via Verde
  advances: number;
  approvedFinesCost?: number;
  linkedFineIds?: string[];
  /** Campos discriminados do Fechamento Semanal (Conferência Geral de Frota) */
  otherCredits?: number; // OUTROS (+)
  adminFeeAmount?: number; // TX ADM (ex.: 6% sobre Uber + Bolt ou valor editado)
  depositDeduction?: number; // CAU (Caução)
  damageCost?: number; // AVARIA (Sinistro / Oficina)
  otherDebits?: number; // OUTROS (-)
  otherAdjustments?: number; // Positivo = crédito ao motorista, negativo = débito autorizado
  adjustmentsNote?: string;
  discounts: number;
  paymentsMade: number;
  netSettlement: number; // Valor líquido da semana (+ a pagar ao motorista / - a receber do motorista)
  previousBalance: number;
  newBalance: number; // Saldo final acumulado após pagamentos
  status: SettlementStatus;
  // Aprovação, fecho semanal e reabertura autorizada
  approvalStatus?: SettlementApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  weekClosed?: boolean;
  closedBy?: string;
  closedAt?: string;
  reopenReason?: string;
  reopenedBy?: string;
  reopenedAt?: string;
  paymentHistory?: DriverSettlementPayment[];
  linkedTransactionId?: string;
  settlementAccountType?: 'payable' | 'receivable' | 'zero';
  safBorneExpensesTotal?: number;
  driverRechargedExpensesTotal?: number;
  unattributedCount?: number;
  unattributedTotal?: number;
  unattributedItems?: Array<{
    id: string;
    date: string;
    platform: string;
    description: string;
    amount: number;
    reason: string;
  }>;
  liquidationReceiptUrl?: string;
  liquidationReceiptName?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type ContractType =
  | 'rental'
  | 'tvde'
  | 'uber_eats'
  | 'slot'
  | 'rent_to_own'
  | 'leasing'
  | 'comodato'
  | 'service_agreement'
  | 'tvde_work'
  | 'sale_warranty'
  | 'sale_b2b'
  | 'sale_commercial_warranty'
  | 'pro_resale'
  | 'sale_damaged'
  | 'trade_in'
  | 'installment_sale'
  | 'sale_promise'
  | 'handover_term';

export type BillingCycle = 'daily' | 'weekly' | 'monthly';
export type DepositStatus = 'pending' | 'held' | 'returned' | 'deducted';
export type ContractStatus = 'draft' | 'reserved' | 'active' | 'completed' | 'cancelled';
export type SignatureClassification = 'drawn_simple' | 'qualified_electronic';

export interface ContractAdditionalDriver {
  id: string;
  partyId?: string;
  name: string;
  taxId?: string;
  licenseNumber?: string;
  phone?: string;
}

export interface ContractPaymentInstallment {
  id: string;
  number: number;
  label: string;
  dueDate: string;
  amount: number;
  status: 'pending' | 'paid' | 'partially_paid';
  paidAmount?: number;
  transactionId?: string;
}

export interface ContractExtraItem {
  id: string;
  name: string;
  category: 'service' | 'insurance';
  amount: number;
}

export interface ContractSubstitution {
  id: string;
  date: string;
  previousVehicleId: string;
  previousVehiclePlate: string;
  newVehicleId: string;
  newVehiclePlate: string;
  reason: string;
  kmPrevious?: number;
  kmNew?: number;
}

export interface ContractVersionSnapshot {
  version: number;
  savedAt: string;
  savedBy: string;
  summary: string;
  totalValue: number;
  clauseBody?: string;
}

export interface ContractAddendum {
  id: string;
  number: string;
  date: string;
  title: string;
  body: string;
  valueDelta: number;
  createdBy: string;
  clientSignedAt?: string;
}

export interface Contract extends SoftDeletable {
  id: string;
  contractNumber: string;
  templateId?: string;
  templateName?: string;
  templateVersion?: number;
  vehicleId: string;
  vehiclePlate: string;
  clientId: string;
  partyId?: string;
  clientName: string;
  type: ContractType;
  startDate: string;
  startTime?: string;
  endDate: string;
  endTime?: string;
  billingCycle: BillingCycle;
  dailyCount?: number;
  rateAmount: number;
  discountAmount?: number;
  extrasTotal?: number;
  vatRate?: number;
  vatAmount?: number;
  subtotalBeforeVat?: number;
  totalValue: number;
  initialTotalDue?: number;
  amountPaid?: number;
  amountPending?: number;
  depositAmount: number;
  depositStatus: DepositStatus;
  franchiseAmount?: number;
  paymentTerms?: string;
  paymentSchedule?: ContractPaymentInstallment[];
  kmPolicy?: 'limited' | 'unlimited';
  includedKm?: number;
  extraKmRate?: number;
  fuelPolicy?: string;
  // Fleet cards attached to the contract on the driver (NOT by vehicle plate)
  fuelCardProvider?: 'prio' | 'galp';
  fuelCardNumber?: string;
  electricCardNumber?: string;
  pickupLocation?: string;
  returnLocation?: string;
  autoRenew?: boolean;
  autoRenewDays?: number;
  indefiniteDuration?: boolean;
  nextClosingDate?: string;
  nextDueDate?: string;
  nextCycleStart?: string;
  nextCycleEnd?: string;
  closingWeekday?: number;
  contractingOperatorPartyId?: string;
  contractingOperatorName?: string;
  contractingOperatorTaxId?: string;
  primaryDriverPartyId?: string;
  primaryDriverName?: string;
  primaryDriverLicense?: string;
  responsibleDriverPartyId?: string;
  responsibleDriverName?: string;
  responsibleDriverLicense?: string;
  responsibleDriverTvdeCert?: string;
  additionalDrivers?: ContractAdditionalDriver[];
  extraDriver?: {
    name?: string;
    nif?: string;
    licenseNumber?: string;
    phone?: string;
  };
  additionalItems?: ContractExtraItem[];
  // Closing / extra charges
  extraHoursCharge?: number;
  extraKmCharge?: number;
  missingFuelCharge?: number;
  damagesCharge?: number;
  cleaningCharge?: number;
  tollsCharge?: number;
  substitutions?: ContractSubstitution[];
  startKm?: number;
  endKm?: number;
  kmDriven?: number;
  vehicleSnapshot?: VehicleDocumentSnapshot;
  // Digital Contract & Signatures (Section 10 + Immutable Signed Snapshot)
  clauseBody?: string;
  signedTemplateId?: string;
  signedTemplateName?: string;
  signedTemplateVersion?: number;
  signedClauseBody?: string;
  signedDocumentHash?: string;
  signatureType?: SignatureClassification;
  qualifiedSignatureMeta?: {
    providerName?: string;
    certificateRef?: string;
    signerEmail?: string;
    signedAt?: string;
  };
  clientSignatureUrl?: string;
  companySignatureUrl?: string;
  signedAt?: string;
  signedByClientName?: string;
  signedPartySnapshot?: PartyDocumentSnapshot;
  signedVehicleSnapshot?: VehicleDocumentSnapshot;
  clientAddressSnapshot?: string;
  clientTaxIdSnapshot?: string;
  driverWillDrive?: boolean;
  requiredLicenseCategory?: string;
  // Linked Addendum / Renewal & Idempotent Confirmation
  parentContractId?: string;
  parentContractNumber?: string;
  relationKind?: 'addendum' | 'renewal';
  sourceReservationId?: string;
  confirmedAt?: string;
  financeConfirmationKey?: string;
  generatedReceivableIds?: string[];
  generatedDepositId?: string;
  version?: number;
  versionHistory?: ContractVersionSnapshot[];
  addenda?: ContractAddendum[];
  archived?: boolean;
  cancellationReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  status: ContractStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type VehicleMovementType =
  | 'delivery'
  | 'return'
  | 'substitution'
  | 'maintenance_in'
  | 'maintenance_out'
  | 'transfer'
  | 'status_change';

export interface VehicleMovement extends SoftDeletable {
  id: string;
  vehicleId: string;
  vehiclePlate: string;
  movementType: VehicleMovementType;
  dateTime: string;
  contractId?: string;
  contractNumber?: string;
  clientId?: string;
  clientName?: string;
  km?: number;
  location?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type InspectionType = 'delivery' | 'return';
export type InspectionItemCondition = 'ok' | 'attention' | 'damaged' | 'missing';
export type VehicleViewKey = 'front' | 'rear' | 'right' | 'left' | 'top' | 'interior';
export type InspectionGuidedZone =
  | 'front'
  | 'rear'
  | 'left'
  | 'right'
  | 'interior'
  | 'dashboard'
  | 'tires_rims'
  | 'damage_detail'
  | 'walkaround_video';
export type DamageType =
  | 'scratch'
  | 'dent'
  | 'broken'
  | 'stained'
  | 'malfunction'
  | 'missing_part'
  | 'severe';

export interface InspectionMediaAttachment {
  id: string;
  kind: 'photo' | 'video';
  zone?: InspectionGuidedZone;
  dataUrl: string;
  mediaKey?: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  durationSec?: number;
  uploadStatus?: 'queued' | 'uploading' | 'saved' | 'failed';
  uploadProgress?: number;
  uploadError?: string;
  checksum?: string;
  selectedForPdf?: boolean;
  uploadedAt: string;
  uploadedBy?: string;
}

export interface InspectionDamageMarker {
  id: string;
  view: VehicleViewKey;
  zone?: InspectionGuidedZone;
  x: number; // 0-100 %
  y: number; // 0-100 %
  damageType: DamageType;
  severity: 'low' | 'medium' | 'high';
  description: string;
  source?: 'manual' | 'ai_confirmed';
  preExisting?: boolean;
  media?: InspectionMediaAttachment[];
}

export interface InspectionAiSuggestion {
  id: string;
  view: VehicleViewKey;
  zone?: InspectionGuidedZone;
  damageType: DamageType;
  severity: 'low' | 'medium' | 'high';
  description: string;
  editedDescription?: string;
  confidence: number; // 0-100
  x: number;
  y: number;
  reviewStatus: 'pending_review' | 'confirmed' | 'rejected';
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface InspectionAiQualityWarning {
  id: string;
  zone?: InspectionGuidedZone | string;
  issue: 'lighting' | 'angle' | 'missing_photos' | 'blur' | 'obstruction';
  severity: 'info' | 'warning';
  message: string;
}

export interface InspectionChargeProposal {
  id: string;
  code: 'extra_km' | 'fuel' | 'cleaning' | 'damage' | 'other';
  label: string;
  description: string;
  amount: number;
  target: 'finance' | 'deposit';
  approvalStatus: 'pending_approval' | 'approved' | 'rejected';
  approvedBy?: string;
  approvedAt?: string;
  approvalNote?: string;
  postedTransactionId?: string;
  postedDepositDeductionId?: string;
}

export interface InspectionViewPhoto {
  id: string;
  view: VehicleViewKey;
  zone?: InspectionGuidedZone;
  dataUrl: string;
  mediaKey?: string;
  name?: string;
  sizeBytes?: number;
  uploadStatus?: 'queued' | 'uploading' | 'saved' | 'failed';
  uploadProgress?: number;
  uploadError?: string;
  selectedForPdf?: boolean;
  uploadedAt: string;
}

export interface VehicleInspection extends SoftDeletable {
  id: string;
  inspectionNumber: string;
  inspectionType: InspectionType;
  substitutionLeg?: 'initial' | 'return_original' | 'delivery_replacement';
  linkedDeliveryId?: string;
  contractId?: string;
  contractNumber?: string;
  vehicleId: string;
  vehiclePlate: string;
  clientId?: string;
  clientName?: string;
  driverId?: string;
  driverName?: string;
  staffName: string;
  dateTime: string;
  locationAddress?: string;
  locationLat?: number;
  locationLng?: number;
  locationAuthorized?: boolean;
  odometerKm: number;
  fuelLevelPct: number; // 0-100
  batteryLevelPct?: number; // 0-100 for EV/Hybrid
  cleanlinessState: 'clean' | 'normal' | 'dirty' | 'very_dirty';
  checklist: Record<string, InspectionItemCondition>;
  damageMarkers: InspectionDamageMarker[];
  viewPhotos?: InspectionViewPhoto[];
  walkaroundVideos?: InspectionMediaAttachment[];
  aiSuggestions?: InspectionAiSuggestion[];
  aiQualityWarnings?: InspectionAiQualityWarning[];
  aiSummary?: string;
  chargeProposals?: InspectionChargeProposal[];
  observations?: string;
  clientSignatureUrl?: string;
  staffSignatureUrl?: string;
  signedAt?: string;
  signedSnapshotHash?: string;
  version?: number;
  previousVersionId?: string;
  supersededById?: string;
  correctionReason?: string;
  correctedBy?: string;
  correctedAt?: string;
  pdfExportedAt?: string;
  backupExportedAt?: string;
  whatsappAuthorized?: boolean;
  emailAuthorized?: boolean;
  vehicleSnapshot?: VehicleDocumentSnapshot;
  kmDriven?: number;
  extrasReviewed?: boolean;
  extrasProposedAmount?: number;
  extrasChargedTransactionId?: string;
  status: 'draft' | 'completed';
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type BankAccountType = 'checking' | 'savings' | 'cash';

export interface BankAccount extends SoftDeletable {
  id: string;
  name: string;
  bankName: string;
  iban?: string;
  bicSwift?: string;
  accountType: BankAccountType;
  initialBalance: number;
  currentBalance: number;
  currency: string;
  active: boolean;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type TransactionType = 'income' | 'expense';
export type TransactionCategory =
  | 'rental'
  | 'tvde_uber'
  | 'tvde_bolt'
  | 'tvde_eats'
  | 'workshop_income'
  | 'deposit'
  | 'vehicle_sale'
  | 'installment'
  | 'services'
  | 'direct_cost'
  | 'cost_of_sold_vehicles'
  | 'purchase'
  | 'parts'
  | 'rent'
  | 'fuel'
  | 'tolls'
  | 'insurance'
  | 'financing'
  | 'financing_interest'
  | 'maintenance'
  | 'tires'
  | 'salary'
  | 'commissions'
  | 'depreciation'
  | 'tax'
  | 'income_tax'
  | 'other';
export type TransactionStatus = 'paid' | 'pending' | 'overdue' | 'cancelled';
export type PaymentMethod = 'bank_transfer' | 'multibanco' | 'mbway' | 'pix' | 'boleto' | 'cash' | 'card' | 'direct_debit';
export type CostNature = 'fixed' | 'variable';
export type RecurrenceInterval = 'none' | 'weekly' | 'monthly' | 'quarterly' | 'annual';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type OperationType =
  | 'rental'
  | 'tvde'
  | 'uber_eats'
  | 'slot'
  | 'vehicle_sale'
  | 'workshop'
  | 'admin'
  | 'marketing'
  | 'other';

export interface TransactionPartialPayment {
  id: string;
  date: string;
  amount: number;
  method: PaymentMethod;
  bankAccountId?: string;
  receiptNumber?: string;
  proofUrl?: string;
  proofName?: string;
  notes?: string;
  recordedBy?: string;
}

export interface TransactionCostAllocation {
  id: string;
  vehicleId?: string;
  vehiclePlate?: string;
  costCenterId?: string;
  costCenterName?: string;
  amount: number;
  percentage?: number;
  notes?: string;
}

export interface TransactionAttachment {
  id: string;
  name: string;
  url: string;
  uploadedAt: string;
}

export interface TransactionAuditEntry {
  id: string;
  date: string;
  actorId?: string;
  actorName: string;
  action:
    | 'create'
    | 'edit'
    | 'approve'
    | 'settle'
    | 'partial_settle'
    | 'reverse'
    | 'adjust'
    | 'reconcile'
    | 'consolidate';
  reason?: string;
  summary: string;
}

export type TransactionSourceDocType =
  | 'manual'
  | 'contract'
  | 'reservation'
  | 'invoice'
  | 'supplier_invoice'
  | 'maintenance'
  | 'fuel_batch'
  | 'toll_batch'
  | 'tvde_settlement'
  | 'inspection'
  | 'reversal'
  | 'adjustment';

export interface TransactionRenegotiation {
  id: string;
  date: string;
  previousDueDate: string;
  newDueDate: string;
  previousAmount: number;
  newAmount: number;
  interestAdded: number;
  discountGiven: number;
  reason: string;
  actor: string;
}

export interface Transaction extends SoftDeletable {
  id: string;
  reference: string;
  type: TransactionType;
  category: TransactionCategory;
  description: string;
  amount: number;
  paidAmount?: number;
  interestAmount?: number;
  discountAmount?: number;
  interestRateMonthlyPct?: number;
  date: string;
  dueDate: string;
  paidDate?: string;
  status: TransactionStatus;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  clientId?: string;
  clientName?: string;
  supplierId?: string;
  supplierName?: string;
  contractId?: string;
  contractNumber?: string;
  invoiceNumber?: string;
  receiptNumber?: string;
  costNature?: CostNature;
  isRecurring?: boolean;
  recurrenceInterval?: RecurrenceInterval;
  nextRecurrenceDate?: string;
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  proofUrl?: string;
  proofName?: string;
  attachments?: TransactionAttachment[];
  partialPayments?: TransactionPartialPayment[];
  renegotiations?: TransactionRenegotiation[];
  reconciled?: boolean;
  reconciledLineId?: string;
  reconciledLineIds?: string[];
  cashSessionId?: string;
  kmAtTransaction?: number;
  // Section 13-15 & Smart Finance: Accrual Competence, Multi-month proration, Cost Allocations, Consolidation & Audit
  competenceDate?: string;
  serviceStartDate?: string;
  serviceEndDate?: string;
  vatRate?: number;
  netAmount?: number;
  vatAmount?: number;
  financingPrincipal?: number;
  financingInterest?: number;
  costCenterId?: string;
  costCenterName?: string;
  operationType?: OperationType;
  driverId?: string;
  driverName?: string;
  invoiceId?: string;
  accountingEntryId?: string;
  sourceEventKey?: string;
  sourceDocType?: TransactionSourceDocType;
  sourceDocId?: string;
  linkedMaintenanceId?: string;
  linkedInspectionId?: string;
  linkedSettlementId?: string;
  coveredIntegrationRecordIds?: string[];
  costAllocations?: TransactionCostAllocation[];
  installmentGroupId?: string;
  installmentNumber?: number;
  installmentTotal?: number;
  isReversal?: boolean;
  reversesTransactionId?: string;
  reversedByTransactionId?: string;
  reversalReason?: string;
  supplierInvoiceId?: string;
  assetDestination?: 'fleet_asset' | 'resale_inventory' | 'stock_inventory' | 'operating_expense';
  changeHistory?: TransactionAuditEntry[];
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 11: GESTÃO DE CAUÇÕES ====================
export type DepositMode = 'receipt' | 'pre_authorization';
export type DepositRecordStatus =
  | 'pre_authorized'
  | 'held'
  | 'partial_refund'
  | 'refunded'
  | 'retained';
export type DepositDeductionReason =
  | 'damage'
  | 'fine'
  | 'toll'
  | 'fuel'
  | 'cleaning'
  | 'late_return'
  | 'other';

export interface DepositDeduction {
  id: string;
  reason: DepositDeductionReason;
  description: string;
  amount: number;
  date: string;
  justification: string;
  linkedEventId?: string;
  linkedInspectionId?: string;
  proofUrl?: string;
}

export interface DepositAttachment {
  id: string;
  title: string;
  url: string;
  uploadedAt: string;
}

export interface DepositHistoryEntry {
  id: string;
  date: string;
  actor: string;
  action: string;
  details: string;
}

export interface DepositRecord extends SoftDeletable {
  id: string;
  depositNumber: string;
  contractId?: string;
  contractNumber?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  clientId?: string;
  clientName: string;
  bankAccountId?: string;
  mode: DepositMode;
  status: DepositRecordStatus;
  amount: number;
  deductedAmount: number;
  refundedAmount: number;
  remainingAmount: number;
  receivedDate: string;
  returnAfterDays: number; // Configurável (ex.: 10 dias)
  expectedRefundDate: string;
  refundedDate?: string;
  paymentMethod: PaymentMethod;
  preAuthReference?: string;
  deductions?: DepositDeduction[];
  receipts?: DepositAttachment[];
  adminApprovalStatus: ApprovalStatus;
  adminApprovedBy?: string;
  adminApprovedAt?: string;
  adminApprovalNotes?: string;
  history?: DepositHistoryEntry[];
  isRefundable: boolean; // Nunca contabilizar cauções reembolsáveis como faturação
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 12: CAIXA, TRANSFERÊNCIAS E CONCILIAÇÃO ====================
export interface CashSession extends SoftDeletable {
  id: string;
  sessionNumber: string;
  bankAccountId: string;
  accountName: string;
  openingDate: string;
  openingBalance: number;
  openedBy: string;
  closingDate?: string;
  totalInflows?: number;
  totalOutflows?: number;
  expectedClosingBalance?: number;
  countedClosingBalance?: number;
  difference?: number;
  closedBy?: string;
  status: 'open' | 'closed';
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface BankTransfer extends SoftDeletable {
  id: string;
  reference: string;
  fromAccountId: string;
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  amount: number;
  date: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface BankStatementLine extends SoftDeletable {
  id: string;
  bankAccountId: string;
  date: string;
  amount: number;
  type: 'credit' | 'debit';
  description: string;
  fitId?: string;
  dedupHash: string;
  sourceFormat: 'csv' | 'ofx';
  status: 'unmatched' | 'matched' | 'ignored';
  matchedTransactionId?: string;
  matchedTransactionRef?: string;
  matchedTransactionIds?: string[];
  matchedTransactionRefs?: string[];
  matchedAllocations?: Array<{ transactionId: string; reference?: string; amount: number }>;
  matchDivergenceAmount?: number;
  ambiguousMatchCount?: number;
  requiresReview?: boolean;
  aiSuggestion?: {
    suggestedCategory?: TransactionCategory;
    suggestedTransactionIds?: string[];
    reasoning: string;
    dataSource: string;
    status: 'pending' | 'accepted' | 'rejected';
    suggestedAt: string;
  };
  importedBatchId: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type TvdePlatform = 'uber' | 'bolt' | 'uber_eats' | 'other';
export type TvdeStatus = 'pending' | 'settled';

export interface TvdeEarning extends SoftDeletable {
  id: string;
  platform: TvdePlatform;
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehiclePlate: string;
  periodStart: string;
  periodEnd: string;
  grossAmount: number;
  platformFee: number;
  netAmount: number;
  tips?: number;
  tollsReimbursed?: number;
  status: TvdeStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type FleetDocType =
  | 'insurance'
  | 'ipo'
  | 'iuc'
  | 'tvde_license'
  | 'driver_license'
  | 'dua'
  | 'contract_doc'
  | 'other';
export type FleetDocEntityType = 'vehicle' | 'client' | 'company';

export interface FleetDocument extends SoftDeletable {
  id: string;
  title: string;
  docType: FleetDocType;
  entityType: FleetDocEntityType;
  entityId?: string;
  entityLabel: string;
  documentNumber?: string;
  issueDate?: string;
  expiryDate: string;
  cost?: number;
  provider?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type MaintenanceType =
  | 'preventive'
  | 'corrective'
  | 'oil_change'
  | 'filters'
  | 'brakes'
  | 'tires'
  | 'battery'
  | 'timing_belt'
  | 'inspection'
  | 'bodywork';
export type MaintenanceStatus =
  | 'open'
  | 'diagnosing'
  | 'waiting_approval'
  | 'waiting_parts'
  | 'in_progress'
  | 'ready'
  | 'completed'
  | 'cancelled'
  | 'quote'
  | 'scheduled';

export interface MaintenancePartLine {
  id: string;
  partId?: string;
  sku?: string;
  reference?: string;
  barcode?: string;
  name: string;
  quantity: number;
  returnedQty?: number;
  unit?: string;
  unitCost: number;
  discountPct?: number;
  vatRate?: number;
  totalCost: number;
  supplierId?: string;
  supplierName?: string;
  warrantyMonths?: number;
  warrantyExpiry?: string;
  stockStatus?: 'draft' | 'reserved' | 'applied' | 'returned';
  deductedFromStock?: boolean;
  isAdditionalLine?: boolean;
  approved?: boolean;
  catalogSource?: 'internal' | 'drive360' | 'brightmotive' | 'tecdoc' | 'bparts';
}

export interface MaintenanceServiceLine {
  id: string;
  description: string;
  executionMode: 'internal' | 'external';
  technicianOrSupplier?: string;
  pricingMode: 'hourly' | 'fixed';
  hours?: number;
  hourlyRate?: number;
  fixedPrice?: number;
  discountPct?: number;
  vatRate?: number;
  totalCost: number;
  warrantyMonths?: number;
  warrantyExpiry?: string;
  isAdditionalLine?: boolean;
  approved?: boolean;
}

export interface MaintenancePhotoItem {
  id: string;
  label: string;
  dataUrl: string;
  includeInPdf?: boolean;
  uploadedAt?: string;
}

export interface MaintenanceOrder extends SoftDeletable {
  id: string;
  orderNumber?: string;
  vehicleId: string;
  vehiclePlate: string;
  type: MaintenanceType;
  categoryMode?: 'preventive' | 'corrective';
  serviceMode?: 'internal' | 'external' | 'mixed';
  sourceOrigin?: 'fleet' | 'inspection' | 'preventive_alert' | 'manual';
  linkedInspectionId?: string;
  linkedSupplierInvoiceId?: string;
  linkedPurchaseOrderId?: string;
  linkedSeminovosDealId?: string;
  description: string;
  entryReason?: string;
  reportedFault?: string;
  diagnosis?: string;
  workPerformed?: string;
  roadTestPassed?: boolean;
  roadTestNotes?: string;
  releasedBy?: string;
  workshop?: string;
  mechanicName?: string;
  supplierId?: string;
  supplierName?: string;
  costCenterId?: string;
  costCenterName?: string;
  entryDate: string;
  entryDateTime?: string;
  estimatedCompletionDate?: string;
  exitDate?: string;
  exitDateTime?: string;
  kmAtService?: number;
  entryKm?: number;
  entryKmSource?: 'panel' | 'cartrack' | 'inspection' | 'manual';
  cartrackKmAtEntry?: number;
  cartrackReadingAt?: string;
  exitKm?: number;
  kmDriven?: number;
  kmDiscrepancyFlag?: boolean;
  kmCorrectionReason?: string;
  nextServiceKm?: number;
  nextServiceDate?: string;
  immobilizesVehicle?: boolean;
  downtimeMinutes?: number;
  quoteAmount?: number;
  quoteApproved?: boolean;
  quoteApprovedBy?: string;
  quoteApprovedAt?: string;
  laborHours?: number;
  laborRate?: number;
  laborCost?: number;
  externalServicesCost?: number;
  partsCost?: number;
  vatTotal?: number;
  partsUsed?: MaintenancePartLine[];
  serviceLines?: MaintenanceServiceLine[];
  photos?: MaintenancePhotoItem[];
  cost: number;
  downtimeDays?: number;
  warrantyNotes?: string;
  externalCatalogRefs?: {
    drive360Id?: string;
    brightmotiveId?: string;
    tecdocRef?: string;
    bpartsRef?: string;
  };
  linkedTransactionId?: string;
  status: MaintenanceStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface RealTimeAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'financial' | 'contract' | 'document' | 'fleet' | 'deposit';
  title: string;
  detail: string;
  date?: string;
  amount?: number;
  targetModule: ModuleId;
  targetFilter?: Record<string, string>;
  targetRecordId?: string;
}

export interface ForecastHorizon {
  horizonDays: number;
  scheduledReceivables: number;
  recurringContractRevenue: number;
  totalProjectedInflow: number;
  totalProjectedOutflow: number;
  netDelta: number;
  projectedBalance: number;
  contributingTxIds: string[];
  contributingContractIds: string[];
}

export interface DrilldownPayload {
  title: string;
  subtitle: string;
  targetModule: ModuleId;
  targetFilter?: Record<string, string>;
  columns: { key: string; label: string; align?: 'left' | 'right' }[];
  rows: Record<string, string | number>[];
}

// ==================== SECTION 13: PLANO DE CONTAS E CONTABILIDADE (SNC PT) ====================
export type SncAccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' | 'result';
export type SncVatTag = 'none' | 'iva_liquidado' | 'iva_dedutivel' | 'iva_apuramento';

export interface SncAccount extends SoftDeletable {
  id: string;
  code: string;
  name: string;
  sncClass: number; // 1..8
  accountType: SncAccountType;
  parentCode?: string;
  isSummary: boolean;
  defaultNature: 'debit' | 'credit';
  vatTag?: SncVatTag;
  dreLineKey?: string;
  accountantValidated: boolean;
  validatedBy?: string;
  validatedAt?: string;
  active: boolean;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type CostCenterCategory =
  | 'rental'
  | 'tvde'
  | 'uber_eats'
  | 'slot'
  | 'buy_sell'
  | 'workshop'
  | 'admin'
  | 'marketing'
  | 'vehicle'
  | 'custom';

export interface CostCenter extends SoftDeletable {
  id: string;
  code: string;
  name: string;
  kind: 'cost_center' | 'profit_center' | 'both';
  category: CostCenterCategory;
  vehicleId?: string;
  vehiclePlate?: string;
  active: boolean;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type JournalType =
  | 'operations'
  | 'sales'
  | 'purchases'
  | 'treasury'
  | 'depreciation'
  | 'accrual_deferral'
  | 'vat_settlement'
  | 'closing'
  | 'reversal';

export interface JournalEntryLine {
  id: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  costCenterId?: string;
  costCenterName?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  vatType?: 'none' | 'iva_liquidado' | 'iva_dedutivel';
  vatRate?: number;
  memo?: string;
}

export interface JournalEntry extends SoftDeletable {
  id: string;
  entryNumber: string;
  date: string;
  competenceDate: string;
  period: string; // YYYY-MM
  journalType: JournalType;
  description: string;
  documentRef?: string;
  sourceModule?: string;
  sourceRecordId?: string;
  lines: JournalEntryLine[];
  totalDebit: number;
  totalCredit: number;
  status: 'posted' | 'reversed';
  reversedByEntryId?: string;
  reversesEntryId?: string;
  accountantValidated?: boolean;
  validatedBy?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface AccountingClosure extends SoftDeletable {
  id: string;
  closureType: 'monthly' | 'annual';
  period: string; // YYYY-MM or YYYY
  status: 'open' | 'closed';
  totalRevenue: number;
  totalExpenses: number;
  netResult: number;
  vatPayable: number;
  entriesCount: number;
  closedBy: string;
  closedAt: string;
  reopenedBy?: string;
  reopenedAt?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 14: DRE INTELIGENTE ====================
export type DrePeriodKind = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface DreSourceRecord {
  id: string;
  sourceType: 'invoice' | 'transaction' | 'journal' | 'maintenance' | 'tvde';
  targetModule: ModuleId;
  recordId: string;
  reference: string;
  date: string;
  competenceDate: string;
  description: string;
  entityName?: string;
  vehiclePlate?: string;
  costCenterName?: string;
  grossAmount: number;
  vatAmount: number;
  netImpact: number;
  financingPrincipalExcluded?: number;
  note?: string;
}

export interface DreLineItem {
  key: string;
  label: string;
  section: 'revenue' | 'direct_cost' | 'opex' | 'ebitda' | 'depreciation' | 'ebit' | 'financial' | 'ebt' | 'tax' | 'net_income' | 'margin';
  isSubtotal?: boolean;
  isPercentage?: boolean;
  isDeduction?: boolean;
  value: number;
  pctOfNetRevenue: number;
  sources: DreSourceRecord[];
}

export interface DreCashBridge {
  accountingNetIncome: number;
  realizedCashFlowNet: number;
  difference: number;
  cashInflowsPaid: number;
  cashOutflowsPaid: number;
  financingPrincipalOutflow: number;
  nonCashDepreciation: number;
  depositsMovementExcluded: number;
  accrualTimingDelta: number;
}

export interface DreVehicleProfitabilityRow {
  vehiclePlate: string;
  vehicleLabel: string;
  revenue: number;
  directCosts: number;
  opex: number;
  depreciation: number;
  financialExpenses: number;
  netResult: number;
  marginPct: number;
  entriesCount: number;
}

export interface DreReport {
  periodStart: string;
  periodEnd: string;
  lines: DreLineItem[];
  netRevenue: number;
  grossMargin: number;
  ebitda: number;
  ebit: number;
  ebt: number;
  netIncome: number;
  netMarginPct: number;
  cashBridge: DreCashBridge;
  deduplicatedCount: number;
  prorationRuleUsed?: 'prorate_by_days' | 'prorate_equal_months' | 'on_issue';
  vehicleProfitability?: DreVehicleProfitabilityRow[];
}

// ==================== SECTION 15: FATURAÇÃO & CONECTORES PT ====================
export type InvoiceDocType =
  | 'quote'
  | 'proforma'
  | 'invoice'
  | 'invoice_receipt'
  | 'receipt'
  | 'credit_note'
  | 'debit_note'
  | 'delivery_guide'
  | 'transport_guide';

export type InvoicingProviderId = 'none' | 'moloni' | 'invoicexpress' | 'vendus' | 'jasmin';

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  vatRate: number;
  vatExemptionReason?: string;
  netTotal: number;
  vatAmount: number;
  grossTotal: number;
  dreCategory?: TransactionCategory;
}

export interface InvoicePaymentRecord {
  id: string;
  date: string;
  amount: number;
  method: PaymentMethod;
  bankAccountId?: string;
  receiptDocId?: string;
  receiptNumber?: string;
  notes?: string;
  recordedBy: string;
}

export interface InvoiceEmailLog {
  sentAt: string;
  to: string;
  subject: string;
  status: 'sent' | 'demo_prepared' | 'error';
  provider: string;
}

export interface InvoiceTransportDetails {
  loadingAddress?: string;
  unloadingAddress?: string;
  loadingDateTime?: string;
  vehiclePlate?: string;
  atTransportCode?: string;
}

export interface InvoiceDocument extends SoftDeletable {
  id: string;
  docType: InvoiceDocType;
  seriesCode: string;
  documentNumber: string;
  issueDate: string;
  dueDate: string;
  competenceDate: string;
  clientId?: string;
  clientName: string;
  clientTaxId?: string;
  clientAddress?: string;
  clientEmail?: string;
  contractId?: string;
  contractNumber?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  driverId?: string;
  driverName?: string;
  costCenterId?: string;
  costCenterName?: string;
  operationType?: OperationType;
  relatedInvoiceId?: string;
  relatedInvoiceNumber?: string;
  items: InvoiceLineItem[];
  subtotalNet: number;
  totalDiscount: number;
  totalVat: number;
  totalGross: number;
  paidAmount: number;
  pendingAmount: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  partialPayments?: InvoicePaymentRecord[];
  status: 'draft' | 'issued' | 'partial' | 'paid' | 'cancelled';
  fiscalMode: 'demo_test' | 'certified_api';
  provider: InvoicingProviderId;
  externalDocId?: string;
  atcud: string;
  qrPayload: string;
  hashControl?: string;
  atCommunicationStatus: 'demo_not_sent' | 'pending' | 'communicated' | 'error';
  atCommunicationDate?: string;
  atCommunicationMessage?: string;
  transportDetails?: InvoiceTransportDetails;
  emailHistory?: InvoiceEmailLog[];
  linkedTransactionId?: string;
  linkedJournalEntryId?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 16: COMPRAS E FORNECEDORES ====================
export type SupplierCategory =
  | 'parts'
  | 'workshop'
  | 'fuel'
  | 'tires'
  | 'insurance'
  | 'vehicles'
  | 'services'
  | 'general';

export interface Supplier extends SoftDeletable {
  id: string;
  partyId?: string;
  code: string;
  name: string;
  nif: string;
  category: SupplierCategory;
  address?: string;
  streetNumber?: string;
  addressComplement?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  contactPerson?: string;
  iban?: string;
  paymentTerms?: string;
  rating: number; // 1..5
  ratingNotes?: string;
  active: boolean;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type PurchaseLineCategory =
  | 'stock_part'
  | 'workshop_service'
  | 'direct_expense'
  | 'vehicle_acquisition'
  | 'other';

export type PurchaseFieldSource = 'qr' | 'ocr' | 'manual';
export type PurchaseEntryMode = 'qr' | 'ocr' | 'manual';
export type PurchaseAccountingDestination = 'operating_expense' | 'stock_inventory' | 'fleet_asset';

export interface PurchaseTaxBreakdown {
  fiscalSpace: string; // e.g. 'PT', 'PT-AC', 'PT-MA'
  exemptBase: number;
  reducedBase: number;
  reducedVat: number;
  intermediateBase: number;
  intermediateVat: number;
  standardBase: number;
  standardVat: number;
}

export interface PurchaseAuditEntry {
  id: string;
  date: string;
  actor: string;
  actorId?: string;
  action: 'created' | 'updated' | 'approved' | 'rejected' | 'payment' | 'credit_note' | 'return_note' | 'stock_entry' | 'stock_return' | 'reversed' | 'cancelled';
  details: string;
  reason?: string;
}

export interface PurchaseLineItem {
  id: string;
  description: string;
  partId?: string;
  sku?: string;
  lineCategory?: PurchaseLineCategory;
  quantity: number;
  receivedQty?: number;
  unitPrice: number;
  discountPct?: number;
  discountAmount?: number;
  vatRate: number;
  netTotal: number;
  vatAmount: number;
  grossTotal: number;
  updateStock?: boolean;
  vehicleId?: string;
  vehiclePlate?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  costCenterId?: string;
  costCenterName?: string;
}

export interface SupplierQuoteOffer {
  id: string;
  supplierId: string;
  supplierName: string;
  quotedNet: number;
  quotedGross: number;
  deliveryDays: number;
  validUntil?: string;
  paymentTerms?: string;
  notes?: string;
  selected?: boolean;
}

export interface PurchaseQuote extends SoftDeletable {
  id: string;
  quoteNumber: string;
  title: string;
  requestDate: string;
  deadlineDate?: string;
  status: 'draft' | 'sent' | 'comparing' | 'awarded' | 'cancelled';
  vehicleId?: string;
  vehiclePlate?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  costCenterId?: string;
  costCenterName?: string;
  items: PurchaseLineItem[];
  offers: SupplierQuoteOffer[];
  winningSupplierId?: string;
  winningSupplierName?: string;
  convertedOrderId?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface PurchaseGoodsReceiptLine {
  lineId: string;
  partId?: string;
  sku?: string;
  description: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
}

export interface PurchaseGoodsReceipt {
  id: string;
  receiptNumber: string;
  receivedDate: string;
  receivedBy: string;
  lines: PurchaseGoodsReceiptLine[];
  stockMovementIds: string[];
  notes?: string;
}

export interface PurchaseOrder extends SoftDeletable {
  id: string;
  orderNumber: string;
  quoteId?: string;
  supplierId: string;
  supplierName: string;
  supplierNif?: string;
  orderDate: string;
  expectedDeliveryDate?: string;
  receivedDate?: string;
  items: PurchaseLineItem[];
  subtotalNet: number;
  totalVat: number;
  totalGross: number;
  status: 'draft' | 'pending_approval' | 'approved' | 'partially_received' | 'received' | 'cancelled';
  approvalStatus: 'pending' | 'approved' | 'rejected';
  approvedBy?: string;
  approvedAt?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  costCenterId?: string;
  costCenterName?: string;
  stockUpdated?: boolean;
  stockReceived?: boolean;
  stockReceivedDate?: string;
  receiptHistory?: PurchaseGoodsReceipt[];
  externalConnector?: 'drive360' | 'brightmotive' | 'portal_manual' | 'csv_import';
  externalOrderRef?: string;
  externalOrderStatus?:
    | 'not_sent'
    | 'draft'
    | 'sent'
    | 'confirmed'
    | 'partially_shipped'
    | 'shipped'
    | 'cancelled'
    | 'error';
  idempotencyKey?: string;
  lastStatusCheckedAt?: string;
  linkedInvoiceIds?: string[];
  linkedTransactionId?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type SupplierInvoiceDocType = 'invoice' | 'credit_note' | 'return_note';

export interface SupplierInvoice extends SoftDeletable {
  id: string;
  docType: SupplierInvoiceDocType;
  documentNumber: string;
  supplierId?: string;
  supplierPartyId?: string;
  supplierName: string;
  supplierNif?: string;
  buyerNif?: string;
  buyerNifMismatch?: boolean;
  buyerNifMismatchNote?: string;
  atcud?: string;
  atDocType?: string;
  atDocStatus?: string;
  atHash4?: string;
  atCertNumber?: string;
  entryMode?: PurchaseEntryMode;
  qrCodeRaw?: string;
  qrReadable?: boolean;
  qrOcrDivergence?: boolean;
  qrOcrDivergenceDetails?: string[];
  fieldSources?: Record<string, PurchaseFieldSource>;
  taxBreakdown?: PurchaseTaxBreakdown[];
  purchaseOrderId?: string;
  purchaseOrderNumber?: string;
  relatedInvoiceId?: string;
  originalInvoiceId?: string;
  originalDocumentNumber?: string;
  returnToStock?: boolean;
  issueDate: string;
  dueDate: string;
  paymentTerms?: string;
  installmentCount?: number;
  alreadyPaid?: boolean;
  paidBankAccountId?: string;
  paidDate?: string;
  paidProofUrl?: string;
  paidProofName?: string;
  items: PurchaseLineItem[];
  discountAmount?: number;
  subtotalNet: number;
  totalVat: number;
  totalGross: number;
  status: 'draft' | 'pending' | 'approved' | 'paid' | 'cancelled';
  approvalStatus?: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  workOrderId?: string;
  workOrderNumber?: string;
  costCenterId?: string;
  costCenterName?: string;
  costAllocations?: TransactionCostAllocation[];
  accountingDestination?: PurchaseAccountingDestination;
  ocrExtracted?: boolean;
  ocrSourceFileName?: string;
  originalDocumentUrl?: string;
  originalDocumentName?: string;
  originalDocumentMime?: string;
  stockUpdated?: boolean;
  stockAlreadyReceivedViaOrder?: boolean;
  linkedReceiptIds?: string[];
  reconciliationVariances?: Array<{
    lineDescription: string;
    type: 'qty_mismatch' | 'price_mismatch' | 'unreceived_qty';
    expectedValue: number;
    invoicedValue: number;
    delta: number;
  }>;
  linkedTransactionId?: string;
  linkedTransactionIds?: string[];
  coveredIntegrationRecordIds?: string[];
  changeHistory?: PurchaseAuditEntry[];
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 17: STOCK DE PEÇAS & OFICINA ====================
export type StockPartCategory =
  | 'oil'
  | 'filters'
  | 'brakes'
  | 'tires'
  | 'battery'
  | 'timing'
  | 'suspension'
  | 'electrical'
  | 'body'
  | 'consumables'
  | 'other';

export interface StockPart extends SoftDeletable {
  id: string;
  sku: string;
  name: string;
  category: StockPartCategory;
  brand?: string;
  location?: string;
  unit: string;
  currentQty: number;
  minStock: number;
  avgUnitCost: number;
  lastPurchaseCost?: number;
  supplierId?: string;
  supplierName?: string;
  warrantyMonths?: number;
  compatibleModels?: string;
  externalRef?: string;
  active: boolean;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface StockMovement extends SoftDeletable {
  id: string;
  partId: string;
  partSku: string;
  partName: string;
  movementType: 'in' | 'out' | 'inventory_adjustment';
  date: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  previousQty: number;
  newQty: number;
  newAvgCost: number;
  referenceType?: 'purchase_order' | 'supplier_invoice' | 'work_order' | 'manual' | 'inventory';
  referenceId?: string;
  referenceLabel?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 18: INTEGRAÇÕES API INTELIGENTES ====================
export type IntegrationPlatform =
  | 'uber'
  | 'bolt'
  | 'uber_eats'
  | 'prio'
  | 'prio_electric'
  | 'galp'
  | 'via_verde'
  | 'cartrack'
  | 'drive360'
  | 'vehicle_lookup';

export interface FleetCardAssignment extends SoftDeletable {
  id: string;
  provider: 'prio' | 'prio_electric' | 'via_verde' | 'galp';
  cardOrIdentifier: string;
  label?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  driverId?: string;
  driverName?: string;
  contractId?: string;
  contractNumber?: string;
  startDateTime: string; // YYYY-MM-DDTHH:mm
  endDateTime?: string; // YYYY-MM-DDTHH:mm
  active: boolean;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface IntegrationConfig extends SoftDeletable {
  id: string;
  platform: IntegrationPlatform;
  syncMode: 'manual' | 'automatic';
  autoSyncIntervalHours: number;
  autoCreateFinance?: boolean;
  autoUpdateOdometer?: boolean;
  accountLabel?: string;
  portalUrl?: string;
  enabledCapabilities?: string[];
  lastSyncAt?: string;
  lastTestAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  savedColumnMappings?: Record<string, string>;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface IntegrationSyncLog extends SoftDeletable {
  id: string;
  platform: IntegrationPlatform;
  sourceType: 'api' | 'csv' | 'xlsx' | 'pdf';
  fileName?: string;
  sourceDocumentUrl?: string;
  sourceDocumentMime?: string;
  companyAccountLabel?: string;
  periodStart?: string;
  periodEnd?: string;
  startedAt: string;
  completedAt: string;
  status: 'success' | 'partial' | 'error' | 'pending_config';
  totalRows: number;
  importedCount: number;
  duplicateCount: number;
  unmatchedCount: number;
  divergenceCount: number;
  errorCount: number;
  errorDetails?: string[];
  actorName: string;
  actorUid?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface IntegrationRecord extends SoftDeletable {
  id: string;
  platform: IntegrationPlatform;
  syncLogId?: string;
  sourceType: 'api' | 'csv' | 'xlsx' | 'pdf';
  externalHash: string;
  externalId?: string;
  recordDate: string;
  occurredAt?: string; // YYYY-MM-DDTHH:mm para atribuição exata por turno/hora
  periodStart?: string;
  periodEnd?: string;
  vehiclePlate?: string;
  matchedVehicleId?: string;
  driverName?: string;
  driverExternalCode?: string;
  matchedDriverId?: string;
  matchedContractId?: string;
  matchedContractNumber?: string;
  clientId?: string;
  clientName?: string;
  grossAmount: number;
  feeOrCommission?: number;
  tips?: number;
  incentives?: number;
  adjustments?: number;
  netAmount: number;
  tripsCount?: number;
  fuelLiters?: number;
  electricKwh?: number;
  fuelTypeLabel?: string;
  cardOrIdentifier?: string;
  stationOrLocation?: string;
  tollOrParkingType?: 'toll' | 'parking' | 'ferry' | 'other';
  paymentStatus?: string;
  bankReconciled?: boolean;
  odometerKm?: number;
  gpsLat?: number;
  gpsLng?: number;
  ignitionOn?: boolean;
  movementAlert?: string;
  attributionStatus?: 'attributed' | 'unattributed' | 'manual_override';
  attributionReason?: string;
  costBearer?: 'saf' | 'driver';
  sourceDocumentName?: string;
  sourceDocumentUrl?: string;
  sourceDocumentMime?: string;
  supplierInvoiceId?: string;
  supplierInvoiceNumber?: string;
  companyAccountLabel?: string;
  importedBy?: string;
  importedAt?: string;
  matchStatus: 'matched' | 'unmatched' | 'divergence' | 'approved' | 'billed' | 'ignored';
  divergenceReason?: string;
  approvedBy?: string;
  approvedAt?: string;
  linkedTransactionId?: string;
  linkedTvdeId?: string;
  billedToClientTxId?: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 20: SEGUROS E SINISTROS ====================
export type InsuranceUsageType = 'particular' | 'rent_a_car' | 'tvde' | 'uber_eats';
export type InsurancePolicyStatus = 'active' | 'expiring' | 'expired' | 'suspended' | 'cancelled';
export type InsurancePaymentFrequency = 'annual' | 'semiannual' | 'quarterly' | 'monthly';

export interface InsuranceAttachment {
  id: string;
  title: string;
  category: 'policy' | 'green_card' | 'daa' | 'photo' | 'police_report' | 'appraisal' | 'repair_quote' | 'other';
  fileType: string;
  uploadedAt: string;
  dataUrl: string;
}

export interface InsurancePolicy extends SoftDeletable {
  id: string;
  policyNumber: string;
  insurerName: string;
  insurerPhone?: string;
  insurerEmail?: string;
  brokerName?: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleModel?: string;
  primaryUsage: InsuranceUsageType;
  authorizedUsages: InsuranceUsageType[]; // Utilizações expressamente cobertas pela apólice
  greenCardNumber: string;
  greenCardIssueDate?: string;
  greenCardExpiryDate: string;
  startDate: string;
  expiryDate: string;
  paymentFrequency: InsurancePaymentFrequency;
  premiumAmount: number; // Prémio por fração ou anual
  annualizedPremium?: number;
  deductibleAmount: number; // Franquia
  coverages: string[]; // RC Obrigatória, Danos Próprios, QIV, Assistência, Roubo, Fenómenos, Ocupantes, etc.
  status: InsurancePolicyStatus;
  linkedTransactionId?: string;
  attachments?: InsuranceAttachment[];
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export type InsuranceClaimStatus =
  | 'reported'
  | 'under_appraisal'
  | 'approved'
  | 'in_repair'
  | 'indemnified'
  | 'closed'
  | 'rejected';

export type InsuranceClaimFault = 'pending' | 'driver_client' | 'third_party' | 'shared' | 'no_fault';

export interface InsuranceClaim extends SoftDeletable {
  id: string;
  claimNumber: string;
  policyId?: string;
  policyNumber?: string;
  insurerName: string;
  insurerProcessRef?: string;
  vehicleId: string;
  vehiclePlate: string;
  contractId?: string;
  contractNumber?: string;
  driverOrClientId?: string;
  driverOrClientName?: string;
  accidentDateTime: string; // YYYY-MM-DDTHH:mm
  location: string;
  description: string;
  daaSigned?: boolean;
  policeReportNumber?: string;
  thirdPartyName?: string;
  thirdPartyPlate?: string;
  thirdPartyInsurer?: string;
  faultStatus: InsuranceClaimFault;
  appraisalDate?: string;
  appraiserName?: string;
  appraisalSummary?: string;
  estimatedRepairCost: number;
  approvedIndemnity: number;
  deductibleCharged: number;
  replacementVehicleId?: string;
  replacementVehiclePlate?: string;
  replacementStartDate?: string;
  replacementEndDate?: string;
  linkedMaintenanceId?: string;
  repairWorkshop?: string;
  repairStatus?: 'not_started' | 'scheduled' | 'in_progress' | 'completed';
  status: InsuranceClaimStatus;
  photos?: InsuranceAttachment[];
  documents?: InsuranceAttachment[];
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 21: MULTAS E PORTAGENS ====================
export type TrafficRecordType = 'fine' | 'toll';
export type TrafficFineStatus =
  | 'received'
  | 'driver_identified'
  | 'contested'
  | 'paid_by_company'
  | 'charge_approved'
  | 'charged_to_driver'
  | 'archived'
  | 'cancelled';

export interface TrafficHistoryItem {
  id: string;
  date: string;
  action: string;
  actorName: string;
  details?: string;
}

export interface TrafficFineToll extends SoftDeletable {
  id: string;
  recordType: TrafficRecordType;
  processNumber: string;
  authority: string; // ANSR, PSP, GNR, Câmara Municipal, Via Verde, Brisa, Ascendi, etc.
  vehicleId: string;
  vehiclePlate: string;
  infractionDateTime: string; // YYYY-MM-DDTHH:mm
  location?: string;
  description: string;
  // Identificação automática do condutor e contrato
  identifiedDriverId?: string;
  identifiedDriverName?: string;
  identifiedDriverNif?: string;
  identifiedDriverLicense?: string;
  identificationSource?: 'tvde_assignment' | 'contract' | 'movement' | 'manual';
  contractId?: string;
  contractNumber?: string;
  // Valores e prazos
  amount: number;
  adminFee?: number;
  totalToCharge?: number;
  dueDate: string;
  // Contestação
  contested?: boolean;
  contestDate?: string;
  contestReason?: string;
  contestOutcome?: 'pending' | 'accepted' | 'rejected';
  // Pagamento à autoridade
  paidByCompany?: boolean;
  paidDate?: string;
  paymentReference?: string;
  companyPaymentTxId?: string;
  // Cobrança autorizada ao responsável
  chargeAuthorized?: boolean;
  chargeAuthorizedBy?: string;
  chargeAuthorizedAt?: string;
  chargeTarget?: 'tvde_settlement' | 'accounts_receivable' | 'deposit_deduction' | 'company_absorbed';
  chargedInSettlementId?: string;
  receivableTxId?: string;
  status: TrafficFineStatus;
  documents?: InsuranceAttachment[];
  history: TrafficHistoryItem[];
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 22: COMPRA E VENDA DE VIATURAS ====================
export type VehicleSaleStatus =
  | 'in_stock'
  | 'preparing'
  | 'available'
  | 'proposal'
  | 'reserved'
  | 'financed'
  | 'sold'
  | 'delivered'
  | 'cancelled';

export type VehicleSaleWarrantyType =
  | 'legal_18m'
  | 'legal_36m'
  | 'commercial_12m'
  | 'commercial_24m'
  | 'b2b_no_warranty'
  | 'damaged_as_is';

export interface VehicleSaleProposal {
  id: string;
  date: string;
  buyerName: string;
  buyerPhone?: string;
  buyerEmail?: string;
  offeredPrice: number;
  tradeInOfferedValue?: number;
  financingRequested?: boolean;
  status: 'open' | 'accepted' | 'rejected' | 'expired';
  notes?: string;
}

export interface VehicleSaleInstallment {
  id: string;
  number: number;
  dueDate: string;
  amount: number;
  paid: boolean;
  paidDate?: string;
  paymentMethod?: PaymentMethod;
  linkedTransactionId?: string;
}

export interface VehicleSaleDeal extends SoftDeletable {
  id: string;
  dealNumber: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleLabel: string; // Marca Modelo Versão Ano
  vin?: string;
  stockEntryDate: string;
  // Custos de aquisição e preparação
  purchasePrice: number;
  purchaseSupplier?: string;
  preparationCost: number;
  repairsCost: number;
  transportCost: number;
  legalizationCost: number; // ISV, IUC, registo, IPO
  otherCosts: number;
  totalCost: number;
  // Margem & Preço de venda
  targetMarginPct: number;
  askingPrice: number;
  agreedSalePrice: number;
  // Comprador & Retoma
  buyerClientId?: string;
  buyerName?: string;
  buyerNif?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  hasTradeIn?: boolean;
  tradeInPlate?: string;
  tradeInModel?: string;
  tradeInValue: number;
  // Propostas & Reserva
  proposals?: VehicleSaleProposal[];
  reservationDate?: string;
  reservationDeposit: number;
  // Pagamento / Financiamento / Prestações
  paymentMode: 'cash_transfer' | 'financing' | 'installments' | 'mixed';
  financingEntity?: string;
  financingApprovedAmount?: number;
  financingDownPayment?: number;
  installmentsCount?: number;
  installments?: VehicleSaleInstallment[];
  // Contrato, Garantia, Entrega, Registo Propriedade & Comissões
  contractId?: string;
  contractNumber?: string;
  warrantyType: VehicleSaleWarrantyType;
  warrantyMonths: number;
  warrantyEndDate?: string;
  deliveryDate?: string;
  deliveryKm?: number;
  ownershipTransferStatus: 'pending' | 'submitted_irn' | 'completed';
  ownershipTransferDate?: string;
  ownershipTransferRef?: string;
  salespersonName?: string;
  commissionRatePct: number;
  commissionAmount: number;
  // Apuramento de lucro & integração financeira/contabilística
  grossProfit: number; // agreedSalePrice - totalCost
  netProfit: number; // agreedSalePrice - totalCost - commissionAmount
  marginRealizedPct: number;
  linkedSaleTxId?: string;
  linkedCostTxId?: string;
  linkedInvoiceId?: string;
  linkedJournalEntryId?: string;
  // Seminovos workflow fields
  minAuthorizedPrice?: number;
  bookValue?: number;
  marginBasis?: 'purchase_plus_prep' | 'book_value_plus_prep';
  discountAmount?: number;
  depositAppliedOnce?: boolean;
  saleConfirmedAt?: string;
  stockExitedAt?: string;
  transferDate?: string;
  transferReason?: string;
  transferredBy?: string;
  returnedToFleetAt?: string;
  returnedToFleetReason?: string;
  returnedToFleetBy?: string;
  accountingReclassStatus?: 'not_required' | 'pending_review' | 'validated';
  accountingReclassValidatedBy?: string;
  linkedMaintenanceIds?: string[];
  linkedExpenseTransactionIds?: string[];
  linkedSupplierInvoiceIds?: string[];
  contractTemplateId?: string;
  publishedOnWebsite?: boolean;
  status: VehicleSaleStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 23: IA SIDÃO EM AÇÃO ====================
export interface AiActionProposal extends SoftDeletable {
  id: string;
  title: string;
  category: 'financial' | 'contractual' | 'accounting' | 'pricing' | 'maintenance';
  summary: string;
  dataSources: string[];
  proposedChanges: string;
  estimatedImpactAmount?: number;
  requestedBy: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 24: PORTAL DO CLIENTE E MOTORISTA ====================
export type PortalRequestType =
  | 'roadside_assistance'
  | 'breakdown_report'
  | 'general_message'
  | 'document_request'
  | 'booking_extension';

export type PortalRequestStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface PortalRequest extends SoftDeletable {
  id: string;
  requesterRole: 'client' | 'driver';
  requesterUserId: string;
  requesterEmail: string;
  requesterName: string;
  linkedClientId?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  contractId?: string;
  contractNumber?: string;
  requestType: PortalRequestType;
  subject: string;
  message: string;
  urgency: 'normal' | 'high' | 'emergency';
  locationText?: string;
  adminReply?: string;
  repliedBy?: string;
  repliedAt?: string;
  status: PortalRequestStatus;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 25: WEBSITE COMERCIAL SAF RENT A CAR ====================
export type WebsiteModality = 'particular' | 'tvde' | 'slot' | 'uber_eats' | 'sale';

export interface WebsiteVehicleListing {
  vehicleId: string;
  published: boolean;
  categories: WebsiteModality[];
  customTitle?: string;
  customDescription?: string;
  publicPrice?: number;
  publicPriceUnit?: 'dia' | 'semana' | 'mês' | 'venda';
  dailyPrice?: number;
  weeklyPrice?: number;
  monthlyPrice?: number;
  salePrice?: number;
  showMileage?: boolean;
  displayOrder?: number;
  featured?: boolean;
  publishedPhotoUrls?: string[];
  showAvailability?: boolean;
}

export interface WebsiteServiceItem {
  id: string;
  modality: WebsiteModality;
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  ctaLabel: string;
  imageUrl?: string;
}

export interface WebsiteAnnouncement {
  id: string;
  title: string;
  body: string;
  category: 'promo' | 'fleet' | 'tvde' | 'news';
  active: boolean;
  createdAt: string;
}

export interface WebsiteConfig extends SoftDeletable {
  id: string;
  isExternallyPublished: boolean; // Mantém-se em pré-visualização privada (false) até autorização
  siteTitle: string;
  logoUrl?: string;
  heroImageUrl?: string;
  heroHeadline: string;
  heroSubheadline: string;
  aboutTitle: string;
  aboutBody: string;
  whatsappNumber: string;
  whatsappUrl?: string;
  instagramUrl?: string;
  tiktokUrl?: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress?: string;
  openingHours?: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  privacyPolicyText: string;
  consentBannerText: string;
  services?: WebsiteServiceItem[];
  listings: WebsiteVehicleListing[];
  announcements: WebsiteAnnouncement[];
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface WebsiteInquiry extends SoftDeletable {
  id: string;
  inquiryType:
    | 'booking_particular'
    | 'booking_tvde'
    | 'booking_slot'
    | 'booking_uber_eats'
    | 'vehicle_purchase'
    | 'contact';
  modality?: WebsiteModality;
  customerName: string;
  customerContact?: string;
  customerEmail: string;
  customerPhone: string;
  vehicleId?: string;
  vehiclePlate?: string;
  vehicleLabel?: string;
  startDate?: string;
  endDate?: string;
  estimatedTotal?: number;
  message?: string;
  consentGiven: boolean;
  consentTimestamp: string;
  status: 'awaiting_confirmation' | 'new' | 'contacted' | 'converted' | 'archived';
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== SECTION 26: SEGURANÇA, BACKUP & RGPD ====================
export interface BackupSnapshot extends SoftDeletable {
  id: string;
  snapshotName: string;
  triggerType: 'automatic_daily' | 'manual' | 'pre_update';
  versionTag: string;
  totalCollections: number;
  totalRecords: number;
  includesMediaManifest: boolean;
  mediaCount: number;
  retentionDays: number;
  checksumSha256: string;
  sizeBytes: number;
  createdByName: string;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== MÓDULO PESSOAS E EMPRESAS (CADASTRO ÚNICO) ====================
export type PartyEntityType = 'individual' | 'company';
export type PartyProfileType = 'client' | 'supplier' | 'driver';
export type PartyStatus = 'active' | 'overdue' | 'blocked' | 'archived';
export type PartyDocumentStatus = 'missing' | 'valid' | 'expiring' | 'expired';

export interface PartyStructuredAddress {
  street: string;
  number?: string;
  complement?: string;
  postalCode: string;
  city: string;
  country: string; // Ex: 'PT', 'BR', 'ES', 'FR'
}

export interface PartyDocumentValidationMeta {
  validated: boolean;
  validatedBy?: string;
  validatedByUid?: string;
  validatedAt?: string;
  validationNotes?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export type ClientIdDocumentType = 'CC' | 'Passaporte' | 'Título de Residência' | 'BI' | 'Outro';

export interface PartyIdDocumentRecord {
  docType: ClientIdDocumentType;
  number: string;
  issuingCountry: string;
  issuingEntity?: string;
  issueDate?: string;
  expiryDate?: string;
  noExpiry?: boolean;
  frontAttachmentId?: string;
  backAttachmentId?: string;
  validation?: PartyDocumentValidationMeta;
}

export interface PartyLicenseCategoryEntry {
  category: string; // AM, A1, A2, A, B1, B, BE, C1, C, D1, D, etc.
  issueDate?: string;
  expiryDate?: string;
}

export interface PartyDrivingLicenseRecord {
  number: string;
  issuingCountry: string;
  issueDate?: string;
  expiryDate?: string;
  categories: string[]; // ['B', 'A', ...]
  categoriesDetailed?: PartyLicenseCategoryEntry[];
  categoriesLegacy?: string;
  restrictions?: string;
  frontAttachmentId?: string;
  backAttachmentId?: string;
  validation?: PartyDocumentValidationMeta;
}

export interface PartyPrivateAttachment extends SoftDeletable {
  id: string;
  partyId: string;
  documentKind: 'id_document' | 'driving_license' | 'other';
  side: 'front' | 'back' | 'single';
  fileName: string;
  mimeType: string;
  dataUrl: string;
  uploadedBy: string;
  uploadedByUid: string;
  uploadedAt: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface PartyDocumentSnapshot {
  partyId?: string;
  clientId?: string;
  entityType?: PartyEntityType;
  name: string;
  taxId?: string;
  fullAddress: string;
  postalCode?: string;
  city?: string;
  country?: string;
  phone?: string;
  email?: string;
  licenseNumber?: string;
  capturedAt: string;
}

export interface Party extends SoftDeletable {
  id: string;
  partyCode?: string;
  entityType: PartyEntityType;
  profiles: PartyProfileType[];
  name: string; // Nome completo ou denominação social
  taxId: string; // NIF (pessoa singular) ou NIPC (empresa) em Portugal
  taxCountry?: string; // Ex: 'PT'
  normalizedTaxKey?: string; // Ex: 'PT:510000000'
  address: PartyStructuredAddress;
  phone?: string;
  whatsapp?: string;
  email?: string;
  primaryContactName?: string;
  iban?: string;
  nationality?: string;
  birthDate?: string;
  // Ligação empresa <-> motoristas (empresa pode ter motoristas associados, cada um com ficha própria)
  employerCompanyPartyId?: string;
  employerCompanyName?: string;
  // Documentos de pessoas singulares
  idDocument?: PartyIdDocumentRecord;
  drivingLicense?: PartyDrivingLicenseRecord;
  // Perfis específicos (preservando ligações a Clientes, Fornecedores e Motoristas)
  supplierCategory?: SupplierCategory;
  paymentTerms?: string;
  supplierRating?: number;
  supplierProfile?: {
    category?: SupplierCategory;
    paymentTerms?: string;
    rating?: number;
  };
  creditLimit?: number;
  tvdeProfile?: TvdeDriverProfile;
  driverProfile?: Omit<TvdeDriverProfile, 'billingModel'> & {
    uberDriverId?: string;
    boltDriverId?: string;
    uberEatsDriverId?: string;
    billingModel?: 'rent' | 'fixed_weekly' | 'commission' | 'hybrid' | 'slot' | 'slot_fee';
    weeklyRentAmount?: number;
    safCommissionPercent?: number;
  };
  // Ligações diretas aos registos legados para 100% compatibilidade com contratos e histórico financeiro
  linkedClientId?: string;
  linkedSupplierId?: string;
  mergedLegacyIds?: string[];
  status: PartyStatus;
  notes?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

// ==================== LIVRETE DIGITAL TVDE (CONTROLO DE HORAS - PORTARIA 7/2022) ====================

export type DriverWorkActivity = 'driving' | 'other_work' | 'availability' | 'rest';
export type DriverWorkLogSource = 'driver_app' | 'admin_manual' | 'admin_rectification';

export interface DriverWorkLog extends SoftDeletable {
  id: string;
  driverId: string;
  driverName: string;
  driverUserId?: string;
  driverNif?: string;
  cmtvdeNumber?: string;
  vehicleId?: string;
  vehiclePlate?: string;
  activity: DriverWorkActivity;
  startAt: string; // ISO-8601 UTC timestamp
  endAt?: string; // ISO-8601 UTC timestamp (undefined while active/running)
  durationMinutes?: number; // Computed when activity ends
  startKm?: number;
  endKm?: number;
  locationLabel?: string;
  notes?: string;
  source: DriverWorkLogSource;
  editedBy?: string;
  editedByName?: string;
  editedReason?: string;
  ownerId: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}
