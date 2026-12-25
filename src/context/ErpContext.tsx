import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { createDefaultPortugalCompany } from '../lib/companyDefaults';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  formatSaveError,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import {
  type MergedVehicleCatalog,
  deleteCatalogOption,
  mergeVehicleCatalog,
  upsertCatalogOption,
} from '../lib/vehicleCatalog';
import {
  buildVehicleUpdatePatch,
  diagnoseVehicleRuleViolations,
  sanitizeVehicleDocForFirestore,
} from '../lib/vehicleSanitizer';
import {
  BUILT_IN_ROLES,
  canModifyOrDeactivateAdmin,
  checkRolePermissionEscalation,
  checkUserRoleAssignment,
  diffRolePermissions,
  hasScopedModulePermission,
  isUserAccountActive,
  resolveRole,
  resolveUserEffectivePanels,
} from '../lib/rbac';
import { buildAuditEventRecord } from '../lib/auditEngine';
import { DEFAULT_COST_CENTERS, DEFAULT_SNC_ACCOUNTS } from '../lib/sncDefaults';
import { INVOICE_DOC_META, buildDemoAtcud, buildPortugueseQrPayload } from '../lib/saftPt';
import {
  DriverHandoverEligibilityResult,
  LegacyDuplicateGroup,
  buildCategoriesString,
  buildPartySnapshot,
  buildPartySnapshotFromClient,
  buildUnifiedPartyList,
  checkDriverHandoverEligibility,
  detectLegacyDuplicateGroups,
  formatStructuredAddress,
  normalizeCountryCode,
  normalizeLicenseCategoriesArray,
  normalizeTaxId,
  validatePostalCode,
  validateTaxId,
} from '../lib/parties';
import {
  buildVehicleSnapshot,
  normalizePlate,
  normalizePlateCountry,
  normalizeVin,
  recordVehicleMileageReading,
  sanitizeVehicleForPermissions,
  updatePlateHistory,
  validateVehicleUniqueness,
} from '../lib/vehicles';
import {
  buildIdempotentFinancePlan,
  buildSignedContractSnapshot,
  findDateTimeContractOverlap,
  getManagedContractTemplates,
} from '../lib/contractsEngine';
import type { FinanceServerAction } from '../lib/financeServerAuth';
import {
  applyTransactionSettlement,
  buildAuditableReversalOrAdjustment,
  consolidateFuelInvoiceWithMovements,
  validateCostAllocations,
  validateSettledTransactionEdit,
  type FuelMovementItem,
  type SettlementInput,
} from '../lib/smartFinanceEngine';
import { evaluateMultiReconciliation } from '../lib/bankReconciliation';
import type { ContractServerAction } from '../lib/contractServerAuth';
import type { InspectionAttachmentAction } from '../lib/inspectionServerAuth';
import { evaluateInspectionServerPermission } from '../lib/inspectionServerAuth';
import {
  buildInspectionCorrectionVersion,
  canPostInspectionChargeToLedger,
  collectInspectionMediaForBackup,
  computeInspectionSignatureHash,
} from '../lib/inspectionsEngine';
import {
  evaluatePurchasingActionPermission,
  type PurchasingAction,
} from '../lib/purchasingServerAuth';
import {
  computePurchaseInvoiceOpenBalance,
  evaluateInvoiceStockUpdate,
  findDuplicateSupplierInvoice,
  resolvePurchaseAccountingDestination,
  validatePurchaseDistribution,
} from '../lib/purchasingEngine';
import {
  buildTransferHistoryEntry,
  isVehicleBlockedForRental,
  prepareIdempotentSaleConfirmation,
  validateReturnToFleet,
  validateTransferToSeminovos,
  type TransferImpediment,
} from '../lib/seminovosEngine';
import {
  computeWorkshopOrderTotals,
  resolveWorkshopAccountingAndSeminovosRouting,
  updatePreventivePlansOnOrderClose,
} from '../lib/workshopEngine';
import { applyPartialGoodsReceipt } from '../lib/drive360Engine';
import {
  attributeMovementByTimestamp,
  computeConnectorDedupHash,
  deduplicateOperationalIntegrationRecords,
  getOperationalRecordDate,
  normalizeOccurredAt,
} from '../lib/fleetConnectorsEngine';
import {
  AccessLog,
  AccountingClosure,
  AiActionProposal,
  AuditLog,
  BackupSnapshot,
  BankAccount,
  BankStatementLine,
  BankTransfer,
  CashSession,
  Client,
  ClientEvent,
  CompanyConfig,
  Contract,
  CostCenter,
  DepositDeduction,
  DepositDeductionReason,
  DepositRecord,
  DriverSettlement,
  DriverSettlementPayment,
  DriverVehicleAssignment,
  DriverWorkActivity,
  DriverWorkLog,
  DriverWorkLogSource,
  FleetCardAssignment,
  FleetDocument,
  InsuranceClaim,
  InsurancePolicy,
  InsuranceUsageType,
  IntegrationConfig,
  IntegrationPlatform,
  IntegrationRecord,
  IntegrationSyncLog,
  InvoiceDocument,
  InvoicePaymentRecord,
  JournalEntry,
  LanguageCode,
  MaintenanceOrder,
  ModuleId,
  Party,
  PartyDocumentSnapshot,
  PartyPrivateAttachment,
  PartyProfileType,
  PaymentMethod,
  PermissionKey,
  PortalPanelId,
  PortalRequest,
  PurchaseLineItem,
  PurchaseOrder,
  PurchaseQuote,
  RoleDefinition,
  ScopedPermissionsMap,
  SncAccount,
  StockMovement,
  StockPart,
  Supplier,
  SupplierInvoice,
  TrafficFineToll,
  Transaction,
  TransactionCategory,
  TvdeEarning,
  UserMfaConfig,
  UserProfile,
  UserRole,
  UserSession,
  Vehicle,
  VehicleDocumentSnapshot,
  VehicleInspection,
  VehicleInterCompanyTransfer,
  VehicleMileageReading,
  VehicleMileageSource,
  VehicleMovement,
  VehiclePrivateAttachment,
  VehicleSaleDeal,
  WebsiteConfig,
  WebsiteInquiry,
} from '../types/erp';

export interface InsuranceCoverageCheck {
  valid: boolean;
  requiredUsage: InsuranceUsageType;
  policy?: InsurancePolicy;
  reason?: string;
  greenCardExpired?: boolean;
  policyExpired?: boolean;
}

export interface DriverIdentificationMatch {
  driverId?: string;
  driverName?: string;
  driverNif?: string;
  driverLicense?: string;
  contractId?: string;
  contractNumber?: string;
  source: 'tvde_assignment' | 'contract' | 'movement' | 'manual';
  confidence: 'exact' | 'date_match' | 'none';
  explanation: string;
}

export type SoftDeleteCollection =
  | 'vehicles'
  | 'parties'
  | 'clients'
  | 'contracts'
  | 'bank_accounts'
  | 'transactions'
  | 'tvde_earnings'
  | 'documents'
  | 'maintenances'
  | 'client_events'
  | 'driver_vehicle_assignments'
  | 'driver_settlements'
  | 'driver_work_logs'
  | 'vehicle_movements'
  | 'inspections'
  | 'deposits'
  | 'cash_sessions'
  | 'bank_transfers'
  | 'bank_statement_lines'
  | 'chart_of_accounts'
  | 'cost_centers'
  | 'journal_entries'
  | 'accounting_closures'
  | 'invoices'
  | 'suppliers'
  | 'purchase_quotes'
  | 'purchase_orders'
  | 'supplier_invoices'
  | 'stock_parts'
  | 'stock_movements'
  | 'integration_configs'
  | 'integration_sync_logs'
  | 'integration_records'
  | 'fleet_card_assignments'
  | 'insurance_policies'
  | 'insurance_claims'
  | 'traffic_fines_tolls'
  | 'vehicle_sales'
  | 'ai_proposals'
  | 'portal_requests'
  | 'website_inquiries';

export interface DeletedRecordSummary {
  id: string;
  collection: SoftDeleteCollection;
  module: ModuleId;
  label: string;
  sublabel: string;
  companyId?: string;
  deletedAt: string;
  deletedByName: string;
}

export interface CompatibleCompanySettings extends CompanyConfig {
  nif: string;
}

export interface BackendAuthResult {
  allowed: boolean;
  reason: string;
  verifiedUid?: string;
  verifiedEmail?: string;
  verifiedRole?: string;
  roleName?: string;
  timestamp?: string;
}

interface ErpContextValue {
  user: User | null;
  authReady: boolean;
  profileReady: boolean;
  loadingData: boolean;
  userProfile: UserProfile | null;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isPendingApproval: boolean;
  isBlocked: boolean;
  authorizedPanels: PortalPanelId[];
  activePanel: PortalPanelId | null;
  setActivePanel: (panel: PortalPanelId | null) => void;
  canWrite: boolean;
  // 2FA state
  mfaConfig: UserMfaConfig | null;
  mfaRequired: boolean;
  mfaVerified: boolean;
  sessionRevokedNotice: string | null;
  // Multi-company & Branches
  companies: CompanyConfig[];
  companiesLoaded: boolean;
  visibleCompanies: CompanyConfig[];
  activeCompany: CompanyConfig;
  activeCompanyId: string;
  setActiveCompanyId: (companyId: string) => void;
  activeBranchId: string;
  setActiveBranchId: (branchId: string) => void;
  companySettings: CompatibleCompanySettings;
  // Roles & Permissions
  allRoles: RoleDefinition[];
  customRoles: RoleDefinition[];
  currentRole: RoleDefinition;
  hasPermission: (moduleId: ModuleId, permission: PermissionKey) => boolean;
  verifyBackendPermission: (moduleId: ModuleId, permission: PermissionKey) => Promise<BackendAuthResult>;
  getIdToken: () => Promise<string | null>;
  // Data collections (active & scoped to activeCompany)
  users: UserProfile[];
  vehicles: Vehicle[];
  vehicleAttachments: VehiclePrivateAttachment[];
  parties: Party[];
  legacyDuplicateGroups: LegacyDuplicateGroup[];
  partyAttachments: PartyPrivateAttachment[];
  clients: Client[];
  contracts: Contract[];
  bankAccounts: BankAccount[];
  transactions: Transaction[];
  tvdeEarnings: TvdeEarning[];
  documents: FleetDocument[];
  maintenances: MaintenanceOrder[];
  clientEvents: ClientEvent[];
  driverAssignments: DriverVehicleAssignment[];
  driverSettlements: DriverSettlement[];
  driverWorkLogs: DriverWorkLog[];
  vehicleMovements: VehicleMovement[];
  inspections: VehicleInspection[];
  deposits: DepositRecord[];
  cashSessions: CashSession[];
  bankTransfers: BankTransfer[];
  bankStatementLines: BankStatementLine[];
  sncAccounts: SncAccount[];
  costCenters: CostCenter[];
  journalEntries: JournalEntry[];
  accountingClosures: AccountingClosure[];
  invoices: InvoiceDocument[];
  // Section 16, 17 & 18 collections
  suppliers: Supplier[];
  purchaseQuotes: PurchaseQuote[];
  purchaseOrders: PurchaseOrder[];
  supplierInvoices: SupplierInvoice[];
  stockParts: StockPart[];
  stockMovements: StockMovement[];
  integrationConfigs: IntegrationConfig[];
  integrationSyncLogs: IntegrationSyncLog[];
  integrationRecords: IntegrationRecord[];
  fleetCardAssignments: FleetCardAssignment[];
  // Cross-company group collections (strictly scoped to user's visibleCompanies) for driver expense lookup, shared fleet cards & loaned vehicles
  groupClients: Client[];
  groupParties: Party[];
  groupVehicles: Vehicle[];
  groupIntegrationRecords: IntegrationRecord[];
  groupFleetCardAssignments: FleetCardAssignment[];
  groupContracts: Contract[];
  groupTrafficFinesTolls: TrafficFineToll[];
  groupTransactions: Transaction[];
  groupDriverAssignments: DriverVehicleAssignment[];
  groupDriverSettlements: DriverSettlement[];
  // Section 20 & 21 collections
  insurancePolicies: InsurancePolicy[];
  insuranceClaims: InsuranceClaim[];
  trafficFinesTolls: TrafficFineToll[];
  // Section 22-26 collections
  vehicleSales: VehicleSaleDeal[];
  aiProposals: AiActionProposal[];
  portalRequests: PortalRequest[];
  websiteConfig: WebsiteConfig;
  websiteInquiries: WebsiteInquiry[];
  backupSnapshots: BackupSnapshot[];
  // Security, Audit & Recycle Bin
  sessions: UserSession[];
  currentSessionId: string | null;
  accessLogs: AccessLog[];
  auditLogs: AuditLog[];
  deletedRecords: DeletedRecordSummary[];
  // UI Preferences
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  // Auth actions
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (displayName: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  // 2FA & Session actions
  setup2FA: () => Promise<{ secret: string; otpauthUrl: string; backupCodes: string[] }>;
  confirmEnable2FA: (
    secret: string,
    code: string,
    backupCodes: string[]
  ) => Promise<{ ok: boolean; error?: string }>;
  verify2FALogin: (code: string) => Promise<{ ok: boolean; error?: string }>;
  disable2FA: (code?: string) => Promise<{ ok: boolean; error?: string }>;
  revokeSession: (sessionId: string) => Promise<void>;
  // Auto-numbering
  getNextAutoNumber: (kind: 'contract' | 'transaction') => string;
  getNextClientCode: (isDriver?: boolean) => string;
  // Company & Role CRUD
  saveCompany: (data: Partial<CompanyConfig>, existingId?: string) => Promise<string>;
  deleteCompany: (id: string) => Promise<void>;
  saveCompanySettings: (data: Partial<CompanyConfig> & { nif?: string }) => Promise<void>;
  saveRole: (
    role: Omit<RoleDefinition, 'createdAt' | 'updatedAt'>,
    reason?: string
  ) => Promise<{ ok: boolean; error?: string; addedPermissions?: string[]; removedPermissions?: string[] }>;
  deleteRole: (roleId: string) => Promise<void>;
  createManagedUser: (data: {
    displayName: string;
    email: string;
    role: UserRole;
    jobTitle?: string;
    department?: string;
    allowedCompanyIds?: string[];
    allowedBranchIds?: string[];
    authorizedPanels?: PortalPanelId[];
    linkedClientId?: string;
    linkedDriverId?: string;
    scopedPermissions?: ScopedPermissionsMap;
    active: boolean;
    sendInvite?: boolean;
  }) => Promise<{ ok: boolean; id?: string; inviteSent?: boolean; error?: string }>;
  updateUserAccess: (
    targetUid: string,
    updates: {
      role: UserRole;
      active: boolean;
      displayName?: string;
      accountStatus?: UserProfile['accountStatus'];
      blockedReason?: string;
      jobTitle?: string;
      department?: string;
      allowedCompanyIds?: string[];
      allowedBranchIds?: string[];
      authorizedPanels?: PortalPanelId[];
      linkedClientId?: string;
      linkedDriverId?: string;
      scopedPermissions?: ScopedPermissionsMap;
      archived?: boolean;
      reason?: string;
    },
    email: string
  ) => Promise<{ ok: boolean; error?: string; revokedSessions?: number }>;
  approvePendingUser: (
    targetUid: string,
    config: {
      role: UserRole;
      allowedCompanyIds: string[];
      allowedBranchIds?: string[];
      authorizedPanels?: PortalPanelId[];
      linkedClientId?: string;
      linkedDriverId?: string;
      scopedPermissions?: ScopedPermissionsMap;
      reason?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  archiveOrDeleteUser: (
    targetUid: string,
    reason?: string
  ) => Promise<{ ok: boolean; mode?: 'archived' | 'deleted'; error?: string }>;
  bindAdminFirebaseUid: (params: {
    confirmedFirebaseUid: string;
    email: string;
    displayName: string;
    role: 'admin' | 'superadmin';
    adminLinkSecret?: string;
    sourceProfileId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateUserRole: (targetUid: string, role: UserRole, active: boolean, email: string) => Promise<void>;
  logAuditExport: (params: { format: 'csv' | 'json'; recordCount: number; filterSummary?: string }) => Promise<void>;
  logAccessDenied: (params: { module: AuditLog['module']; actionName: string; recordId?: string; reason: string }) => Promise<void>;
  logSensitiveAccess: (params: { module: AuditLog['module']; recordId: string; recordLabel: string; details: string; vehiclePlate?: string }) => Promise<void>;
  // Operational CRUD (with Audit Trail & Recoverable Soft-Delete)
  saveVehicle: (
    data: Omit<Vehicle, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    options?: { autoCreatePayable?: boolean; plateChangeReason?: string }
  ) => Promise<string>;
  recordVehicleMileage: (
    vehicleId: string,
    params: {
      km: number;
      source: VehicleMileageSource;
      dateTime?: string;
      referenceId?: string;
      referenceLabel?: string;
      notes?: string;
      justification?: string;
      previousOdometerFinalKm?: number;
      newOdometerStartKm?: number;
    }
  ) => Promise<{ reading: VehicleMileageReading; discrepancyDetected: boolean; warningMessage?: string }>;
  resolveVehicleMileageDiscrepancy: (
    vehicleId: string,
    readingId: string,
    justification: string,
    applyKmToVehicle?: boolean
  ) => Promise<void>;
  saveVehicleAttachment: (params: {
    vehicleId: string;
    category: VehiclePrivateAttachment['category'];
    title: string;
    fileName: string;
    mimeType: string;
    dataUrl: string;
    isFinancialSensitive?: boolean;
  }) => Promise<VehiclePrivateAttachment>;
  openVehicleAttachmentSecure: (
    vehicleId: string,
    attachmentId: string
  ) => Promise<VehiclePrivateAttachment>;
  deleteVehicle: (id: string) => Promise<void>;
  // Unified Pessoas e Empresas (Cadastro Único)
  saveParty: (
    data: Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  addProfileToExistingParty: (
    partyId: string,
    profile: PartyProfileType,
    extraData?: Partial<Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<string>;
  mergeLegacyDuplicates: (
    group: LegacyDuplicateGroup,
    mergedData: Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    archiveExtraIds?: { clientIds?: string[]; supplierIds?: string[]; partyIds?: string[] }
  ) => Promise<string>;
  archiveParty: (partyId: string) => Promise<void>;
  savePartyAttachment: (params: {
    partyId: string;
    documentKind: 'id_document' | 'driving_license';
    side: 'front' | 'back';
    fileName: string;
    mimeType: string;
    dataUrl: string;
  }) => Promise<PartyPrivateAttachment>;
  openPartyAttachmentSecure: (
    partyId: string,
    attachmentId: string
  ) => Promise<PartyPrivateAttachment>;
  validatePartyDocument: (
    partyId: string,
    documentKind: 'id_document' | 'driving_license',
    validated: boolean,
    notes?: string
  ) => Promise<void>;
  checkDriverDocumentsForHandover: (
    clientOrDriverOrPartyId: string,
    options?: {
      operation?: 'reservation' | 'delivery' | 'driver_assignment';
      operationDate?: string;
      rentalEndDate?: string;
      driverWillDrive?: boolean;
      requiredCategory?: string;
    }
  ) => DriverHandoverEligibilityResult;
  saveClient: (data: Omit<Client, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<string | void>;
  deleteClient: (id: string) => Promise<void>;
  saveContract: (
    data: Omit<Contract, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    autoCreateTransaction?: boolean
  ) => Promise<string | undefined>;
  toggleArchiveContract: (contractId: string, archived: boolean) => Promise<void>;
  confirmRentalContract: (contractId: string) => Promise<{ createdReceivables: number; skippedReceivables: number; depositCreated: boolean }>;
  authorizeContractServerAction: (action: ContractServerAction, targetId?: string) => Promise<{ allowed: boolean; reason?: string }>;
  deleteContract: (id: string) => Promise<void>;
  saveBankAccount: (data: Omit<BankAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<void>;
  deleteBankAccount: (id: string) => Promise<void>;
  saveTransaction: (data: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<void>;
  authorizeFinanceServerAction: (action: FinanceServerAction, transactionId?: string) => Promise<{ allowed: boolean; reason?: string }>;
  recordTransactionSettlement: (
    transactionId: string,
    input: Omit<SettlementInput, 'actorId' | 'actorName'>
  ) => Promise<{ ok: boolean; remainingBalance: number; newPaidAmount: number; newStatus: Transaction['status']; error?: string }>;
  reverseOrAdjustTransaction: (params: {
    transactionId: string;
    mode: 'reversal' | 'adjustment';
    reason: string;
    adjustmentAmount?: number;
    adjustmentType?: 'income' | 'expense';
    effectiveDate: string;
  }) => Promise<{ ok: boolean; counterTransactionId?: string; error?: string }>;
  reopenSettledTransaction: (params: {
    transactionId: string;
    reason: string;
  }) => Promise<{ ok: boolean; newStatus?: Transaction['status']; error?: string }>;
  consolidateSupplierFuelInvoice: (params: {
    supplierName: string;
    supplierId?: string;
    invoiceNumber: string;
    invoiceDate: string;
    dueDate: string;
    competenceDate?: string;
    invoiceTotalAmount?: number;
    vatRate?: number;
    bankAccountId?: string;
    category?: 'fuel' | 'tolls';
    movements: FuelMovementItem[];
  }) => Promise<{ ok: boolean; payableId?: string; coveredCount: number; error?: string }>;
  deleteTransaction: (id: string) => Promise<void>;
  saveTvdeEarning: (
    data: Omit<TvdeEarning, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    autoPostIncome?: boolean
  ) => Promise<void>;
  deleteTvdeEarning: (id: string) => Promise<void>;
  saveDocument: (data: Omit<FleetDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<void>;
  deleteDocument: (id: string) => Promise<void>;
  saveMaintenance: (
    data: Omit<MaintenanceOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    autoPostExpense?: boolean
  ) => Promise<void>;
  deleteMaintenance: (id: string) => Promise<void>;
  saveClientEvent: (
    data: Omit<ClientEvent, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    autoPostFinance?: boolean
  ) => Promise<void>;
  deleteClientEvent: (id: string) => Promise<void>;
  assignDriverVehicle: (data: {
    driverId: string;
    driverName: string;
    vehicleId: string;
    vehiclePlate: string;
    startDateTime: string;
    startKm?: number;
    notes?: string;
  }) => Promise<void>;
  endDriverVehicleAssignment: (
    assignmentId: string,
    endDateTime: string,
    endKm?: number
  ) => Promise<void>;
  deleteDriverVehicleAssignment: (id: string) => Promise<void>;
  saveDriverSettlement: (
    data: Omit<DriverSettlement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    autoPostFinance?: boolean
  ) => Promise<string>;
  approveDriverSettlement: (id: string) => Promise<void>;
  recordDriverSettlementPayment: (
    settlement: DriverSettlement,
    payment: {
      date: string;
      amount: number;
      direction: 'paid_to_driver' | 'received_from_driver';
      method: PaymentMethod;
      bankAccountId?: string;
      reference?: string;
      notes?: string;
    }
  ) => Promise<void>;
  closeDriverSettlementWeek: (id: string) => Promise<void>;
  reopenDriverSettlementWeek: (id: string, reason: string) => Promise<void>;
  deleteDriverSettlement: (id: string) => Promise<void>;
  findContractOverlap: (
    vehicleId: string,
    startDate: string,
    endDate: string,
    ignoreContractId?: string,
    startTime?: string,
    endTime?: string
  ) => Contract | undefined;
  saveVehicleMovement: (
    data: Omit<VehicleMovement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  deleteVehicleMovement: (id: string) => Promise<void>;
  saveInspection: (
    data: Omit<VehicleInspection, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  authorizeInspectionServerAction: (
    action: InspectionAttachmentAction,
    targetId?: string
  ) => Promise<{ allowed: boolean; reason?: string }>;
  createInspectionCorrectionVersion: (
    originalInspectionId: string,
    correctionReason: string,
    overrides?: Partial<VehicleInspection>
  ) => Promise<string>;
  postApprovedInspectionCharge: (
    inspectionId: string,
    proposalId: string
  ) => Promise<{ ok: boolean; target?: 'finance' | 'deposit'; recordId?: string; reason?: string }>;
  deleteInspection: (id: string) => Promise<void>;
  saveDeposit: (
    data: Omit<DepositRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteDeposit: (id: string) => Promise<void>;
  saveCashSession: (
    data: Omit<CashSession, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteCashSession: (id: string) => Promise<void>;
  createBankTransfer: (
    data: Omit<BankTransfer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  deleteBankTransfer: (id: string) => Promise<void>;
  importBankStatementLines: (
    lines: Array<Omit<BankStatementLine, 'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>>
  ) => Promise<number>;
  reconcileBankStatementLine: (lineId: string, transactionId: string) => Promise<void>;
  reconcileBankStatementMulti: (params: {
    lineIds: string[];
    transactionIds: string[];
  }) => Promise<{ ok: boolean; mode?: 'one_to_one' | 'one_to_many' | 'many_to_one'; divergenceAmount?: number; error?: string }>;
  ignoreBankStatementLine: (lineId: string) => Promise<void>;
  deleteBankStatementLine: (id: string) => Promise<void>;
  // Section 13 & 15: Accounting & Invoicing
  seedDefaultSncPlan: () => Promise<{ accountsCreated: number; centersCreated: number }>;
  syncVehicleCostCenters: () => Promise<number>;
  saveSncAccount: (
    data: Omit<SncAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteSncAccount: (id: string) => Promise<void>;
  saveCostCenter: (
    data: Omit<CostCenter, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteCostCenter: (id: string) => Promise<void>;
  saveJournalEntry: (
    data: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  reverseJournalEntry: (entry: JournalEntry, reason?: string) => Promise<string>;
  deleteJournalEntry: (id: string) => Promise<void>;
  saveAccountingClosure: (
    data: Omit<AccountingClosure, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteAccountingClosure: (id: string) => Promise<void>;
  saveInvoice: (
    data: Omit<InvoiceDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    options?: { syncToFinance?: boolean }
  ) => Promise<string>;
  recordInvoicePayment: (
    invoice: InvoiceDocument,
    payment: Omit<InvoicePaymentRecord, 'id'>,
    options?: { issueReceiptDoc?: boolean }
  ) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  // Section 16: Purchasing & Suppliers
  saveSupplier: (
    data: Omit<Supplier, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteSupplier: (id: string) => Promise<void>;
  savePurchaseQuote: (
    data: Omit<PurchaseQuote, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deletePurchaseQuote: (id: string) => Promise<void>;
  savePurchaseOrder: (
    data: Omit<PurchaseOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  receivePurchaseOrder: (
    order: PurchaseOrder,
    options?: {
      updateStock?: boolean;
      createPayable?: boolean;
      receivedDate?: string;
      receivedByLine?: Record<string, number>;
      notes?: string;
    }
  ) => Promise<void>;
  deletePurchaseOrder: (id: string) => Promise<void>;
  authorizePurchasingServerAction: (
    action: PurchasingAction,
    invoiceId?: string
  ) => Promise<{ allowed: boolean; status: number; reason?: string }>;
  saveSupplierInvoice: (
    data: Omit<SupplierInvoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    options?: {
      createPayable?: boolean;
      updateStock?: boolean;
      linkExistingTransactionId?: string;
      auditReason?: string;
    }
  ) => Promise<string>;
  approveSupplierInvoice: (
    invoiceId: string,
    decision: 'approved' | 'rejected',
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  settleSupplierInvoicePayment: (
    invoiceId: string,
    input: {
      amount: number;
      effectiveDate: string;
      paymentMethod: PaymentMethod;
      bankAccountId?: string;
      proofUrl?: string;
      proofName?: string;
      notes?: string;
      transactionId?: string;
    }
  ) => Promise<{ ok: boolean; remainingBalance: number; error?: string }>;
  createCreditNoteOrReturnForInvoice: (
    originalInvoice: SupplierInvoice,
    params: {
      docType: 'credit_note' | 'return_note';
      documentNumber: string;
      issueDate: string;
      reason: string;
      subtotalNet: number;
      totalVat: number;
      totalGross: number;
      returnToStock?: boolean;
      items?: PurchaseLineItem[];
      atcud?: string;
      notes?: string;
    }
  ) => Promise<{ ok: boolean; creditNoteId?: string; error?: string }>;
  deleteSupplierInvoice: (id: string) => Promise<void>;
  // Section 17: Workshop Parts Stock
  saveStockPart: (
    data: Omit<StockPart, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteStockPart: (id: string) => Promise<void>;
  recordStockMovement: (params: {
    partId: string;
    movementType: 'in' | 'out' | 'inventory_adjustment';
    quantity: number;
    unitCost: number;
    date: string;
    referenceType?: StockMovement['referenceType'];
    referenceId?: string;
    referenceLabel?: string;
    vehicleId?: string;
    vehiclePlate?: string;
    notes?: string;
  }) => Promise<void>;
  // Section 18: Smart API Integrations
  saveIntegrationConfig: (
    platform: IntegrationPlatform,
    updates: Partial<Omit<IntegrationConfig, 'id' | 'platform' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  importIntegrationBatch: (params: {
    platform: IntegrationPlatform;
    sourceType: 'api' | 'csv' | 'xlsx' | 'pdf';
    fileName?: string;
    sourceDocumentUrl?: string;
    sourceDocumentMime?: string;
    companyAccountLabel?: string;
    targetCompanyId?: string;
    supplierInvoiceId?: string;
    supplierInvoiceNumber?: string;
    rows: Array<
      Partial<
        Omit<
          IntegrationRecord,
          'id' | 'platform' | 'sourceType' | 'ownerId' | 'createdAt' | 'updatedAt'
        >
      >
    >;
    autoPostFinance?: boolean;
    autoUpdateOdometer?: boolean;
    replaceExistingInPeriod?: { periodStart: string; periodEnd: string };
    notes?: string;
  }) => Promise<{
    syncLogId: string;
    importedCount: number;
    duplicateCount: number;
    unmatchedCount: number;
    divergenceCount: number;
    errorCount: number;
    replacedCount?: number;
  }>;
  cleanupDuplicateIntegrationRecords: (options?: {
    periodStart?: string;
    periodEnd?: string;
    scope?: 'company' | 'group';
  }) => Promise<{ removedCount: number }>;
  getAuthorizedCompanyRecords: (companyId: string) => {
    parties: Party[];
    clients: Client[];
    vehicles: Vehicle[];
    fleetCardAssignments: FleetCardAssignment[];
  };
  updateIntegrationRecord: (
    id: string,
    updates: Partial<IntegrationRecord>
  ) => Promise<void>;
  postIntegrationRecordToErp: (
    record: IntegrationRecord,
    mode: 'finance' | 'tvde' | 'bill_client' | 'update_km'
  ) => Promise<{ ok: boolean; message: string }>;
  deleteIntegrationRecord: (id: string) => Promise<void>;
  deleteIntegrationSyncLog: (id: string) => Promise<void>;
  resetCompanyIntegrations: (options?: {
    companyId?: string;
    clearConfigs?: boolean;
    clearRecords?: boolean;
    clearSyncLogs?: boolean;
    clearFleetCards?: boolean;
  }) => Promise<{
    ok: boolean;
    deletedConfigs: number;
    deletedRecords: number;
    deletedSyncLogs: number;
    deletedFleetCards: number;
    error?: string;
  }>;
  saveFleetCardAssignment: (
    data: Omit<FleetCardAssignment, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteFleetCardAssignment: (id: string) => Promise<void>;
  // Section 20: Insurance & Claims + Delivery Coverage Enforcement
  checkVehicleInsuranceCoverage: (
    vehicleId: string,
    intendedUsage: InsuranceUsageType,
    refDate?: string
  ) => InsuranceCoverageCheck;
  saveInsurancePolicy: (
    data: Omit<InsurancePolicy, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    autoPostExpense?: boolean
  ) => Promise<string>;
  deleteInsurancePolicy: (id: string) => Promise<void>;
  saveInsuranceClaim: (
    data: Omit<InsuranceClaim, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteInsuranceClaim: (id: string) => Promise<void>;
  // Section 21: Traffic Fines & Tolls + Auto Driver Identification
  identifyResponsibleDriver: (
    vehicleIdOrPlate: string,
    infractionDateTime: string
  ) => DriverIdentificationMatch;
  saveTrafficFineToll: (
    data: Omit<TrafficFineToll, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  payTrafficFineToll: (
    record: TrafficFineToll,
    params: { paidDate: string; paymentReference?: string; bankAccountId?: string; method?: PaymentMethod }
  ) => Promise<void>;
  authorizeChargeTrafficFineToll: (
    record: TrafficFineToll,
    params: {
      target: 'tvde_settlement' | 'accounts_receivable' | 'deposit_deduction' | 'company_absorbed';
      adminFee?: number;
      notes?: string;
    }
  ) => Promise<void>;
  deleteTrafficFineToll: (id: string) => Promise<void>;
  // Section 22: Seminovos (Compra, Preparação & Venda de Viaturas)
  transferVehicleToSeminovos: (params: {
    vehicleId: string;
    transferDate: string;
    reason: string;
    initialSaleStatus: 'preparing' | 'available';
    askingPrice?: number;
    minAuthorizedPrice?: number;
    requestAccountingReclass?: boolean;
  }) => Promise<{ ok: boolean; dealId?: string; impediments?: TransferImpediment[]; error?: string }>;
  returnVehicleFromSeminovosToFleet: (params: {
    dealId: string;
    reason: string;
  }) => Promise<{ ok: boolean; error?: string; websiteUnpublished?: boolean }>;
  // Inter-company Vehicle Transfer & Loan
  transferOrLoanVehicleBetweenCompanies: (params: {
    vehicleId: string;
    mode: 'loan' | 'transfer';
    targetCompanyId: string;
    date: string;
    expectedReturnDate?: string;
    kmAtTransfer?: number;
    keepOriginalOwner?: boolean;
    reason: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  returnLoanedVehicleToOwner: (params: {
    vehicleId: string;
    returnDate: string;
    kmAtReturn?: number;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  // Persistent Vehicle Catalog (Brands, Models, Colors, Versions)
  vehicleCatalog: MergedVehicleCatalog;
  saveVehicleCatalogOption: (
    kind: 'brand' | 'model' | 'color' | 'version',
    value: string,
    brandContext?: string
  ) => Promise<{ ok: boolean; value?: string; error?: string }>;
  removeVehicleCatalogOption: (
    kind: 'brand' | 'model' | 'color' | 'version',
    value: string,
    brandContext?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  confirmSeminovosSaleIdempotent: (dealId: string) => Promise<{
    ok: boolean;
    alreadyConfirmed?: boolean;
    createdReceivablesCount?: number;
    depositAppliedAmount?: number;
    error?: string;
  }>;
  toggleSeminovosWebsiteListing: (params: {
    dealId: string;
    publish: boolean;
    publicPrice?: number;
    description?: string;
    photoUrls?: string[];
  }) => Promise<{ ok: boolean; error?: string }>;
  saveVehiclePreventivePlans: (
    vehicleId: string,
    plans: Vehicle['preventivePlans']
  ) => Promise<void>;
  saveVehicleSaleDeal: (
    data: Omit<VehicleSaleDeal, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    options?: { postToFinance?: boolean; generateInvoice?: boolean; postAccounting?: boolean }
  ) => Promise<string>;
  recordVehicleSaleInstallmentPayment: (
    deal: VehicleSaleDeal,
    installmentId: string,
    params: { paidDate: string; method: PaymentMethod; bankAccountId?: string }
  ) => Promise<void>;
  generateSaleContractFromDeal: (
    deal: VehicleSaleDeal
  ) => Promise<{ ok: boolean; contractNumber?: string; message: string }>;
  deleteVehicleSaleDeal: (id: string) => Promise<void>;
  // Section 23: SIDÃO EM AÇÃO AI Proposals (Human-in-the-loop)
  saveAiActionProposal: (
    data: Omit<AiActionProposal, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<string>;
  reviewAiActionProposal: (
    id: string,
    decision: 'approved' | 'rejected',
    reviewNotes?: string,
    executeAction?: boolean
  ) => Promise<string | null>;
  deleteAiActionProposal: (id: string) => Promise<void>;
  // Section 24: Client & Driver Portal Requests
  savePortalRequest: (
    data: Omit<PortalRequest, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  replyPortalRequest: (
    id: string,
    reply: string,
    status: PortalRequest['status']
  ) => Promise<void>;
  escalatePortalRequestToErp: (
    requestId: string,
    target: 'maintenance' | 'insurance_claim'
  ) => Promise<{ ok: boolean; recordRef?: string; message: string }>;
  deletePortalRequest: (id: string) => Promise<void>;
  // Section 24B: Livrete Digital TVDE (Controlo de Horas - Portaria 7/2022)
  startDriverWorkActivity: (params: {
    driverId: string;
    driverName: string;
    driverUserId?: string;
    driverNif?: string;
    cmtvdeNumber?: string;
    vehicleId?: string;
    vehiclePlate?: string;
    activity: DriverWorkActivity;
    startKm?: number;
    locationLabel?: string;
    notes?: string;
    source?: DriverWorkLogSource;
  }) => Promise<string>;
  stopDriverWorkActivity: (params: {
    logId: string;
    endKm?: number;
    notes?: string;
  }) => Promise<void>;
  saveManualDriverWorkLog: (
    data: Omit<DriverWorkLog, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  deleteDriverWorkLog: (id: string) => Promise<void>;
  // Section 25: Commercial Website Manager & Inquiries
  saveWebsiteConfig: (
    data: Partial<Omit<WebsiteConfig, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  saveWebsiteInquiry: (
    data: Omit<WebsiteInquiry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<string>;
  convertWebsiteInquiryToReservation: (
    inquiryId: string
  ) => Promise<{ ok: boolean; refNumber?: string; message: string }>;
  deleteWebsiteInquiry: (id: string) => Promise<void>;
  // Section 26: Security, Backup, Restore & GDPR
  createBackupSnapshot: (
    triggerType: BackupSnapshot['triggerType'],
    retentionDays?: number,
    notes?: string
  ) => Promise<{ snapshot: BackupSnapshot; bundleJson: string }>;
  restoreBackupBundle: (
    bundleJson: string
  ) => Promise<{ ok: boolean; restoredCount: number; message: string }>;
  anonymizeClientGdpr: (clientId: string) => Promise<void>;
  // Recycle Bin actions
  restoreRecord: (colName: SoftDeleteCollection, id: string) => Promise<void>;
  permanentDeleteRecord: (colName: SoftDeleteCollection, id: string) => Promise<void>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stripUndefinedDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out;
  }
  return value;
}

function cleanUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== '') {
      result[k] = stripUndefinedDeep(v);
    }
  }
  return result as Partial<T>;
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua)
      ? 'macOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /iPhone|iPad/i.test(ua)
          ? 'iOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Dispositivo';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua)
          ? 'Safari'
          : 'Browser';
  return `${browser} · ${os}`;
}

function sanitizeForAudit(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  const skipKeys = new Set([
    'createdAt',
    'updatedAt',
    'logoUrl',
    'signatureUrl',
    'contractTemplates',
    'photoUrl',
    'idDocument',
    'drivingLicense',
    'attachments',
    'media',
    'viewPhotos',
    'damageMarkers',
    'clientSignatureUrl',
    'staffSignatureUrl',
    'companySignatureUrl',
    'clauseBody',
    'versionHistory',
    'aiSuggestions',
    'proofUrl',
    'receipts',
    'deductions',
    'history',
  ]);
  for (const [k, v] of Object.entries(obj)) {
    if (skipKeys.has(k) || v === undefined) continue;
    if (typeof v === 'string') {
      out[k] = v.length > 200 ? `${v.slice(0, 200)}…` : v;
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = `[${v.length} itens]`;
    }
  }
  return out;
}

function computeChangedFields(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined
): string[] {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  const changed: string[] = [];
  for (const k of keys) {
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])) {
      changed.push(k);
    }
  }
  return changed.slice(0, 40);
}

const COLLECTION_TO_MODULE: Record<SoftDeleteCollection, ModuleId> = {
  vehicles: 'vehicles',
  parties: 'parties',
  clients: 'clients',
  contracts: 'contracts',
  bank_accounts: 'treasury',
  transactions: 'finance',
  tvde_earnings: 'tvde',
  documents: 'documents',
  maintenances: 'maintenance',
  client_events: 'clients',
  driver_vehicle_assignments: 'tvde',
  driver_settlements: 'tvde',
  driver_work_logs: 'tvde',
  vehicle_movements: 'vehicles',
  inspections: 'inspections',
  deposits: 'deposits',
  cash_sessions: 'treasury',
  bank_transfers: 'treasury',
  bank_statement_lines: 'treasury',
  chart_of_accounts: 'accounting',
  cost_centers: 'accounting',
  journal_entries: 'accounting',
  accounting_closures: 'accounting',
  invoices: 'invoicing',
  suppliers: 'purchasing',
  purchase_quotes: 'purchasing',
  purchase_orders: 'purchasing',
  supplier_invoices: 'purchasing',
  stock_parts: 'maintenance',
  stock_movements: 'maintenance',
  integration_configs: 'integrations',
  integration_sync_logs: 'integrations',
  integration_records: 'integrations',
  fleet_card_assignments: 'integrations',
  insurance_policies: 'insurance',
  insurance_claims: 'insurance',
  traffic_fines_tolls: 'fines_tolls',
  vehicle_sales: 'vehicle_sales',
  ai_proposals: 'sidao_ai',
  portal_requests: 'portal',
  website_inquiries: 'website',
};

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activePanelState, setActivePanelState] = useState<PortalPanelId | null>(null);

  const [mfaConfig, setMfaConfig] = useState<UserMfaConfig | null>(null);
  const [mfaLoaded, setMfaLoaded] = useState(false);
  const [mfaVerified, setMfaVerified] = useState(false);
  const [sessionRevokedNotice, setSessionRevokedNotice] = useState<string | null>(null);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);

  const [companies, setCompanies] = useState<CompanyConfig[]>([]);
  const [companiesLoaded, setCompaniesLoaded] = useState(false);
  const [activeCompanyId, setActiveCompanyIdState] = useState<string>(
    () => localStorage.getItem('saf_erp_company_id') || 'comp_saf_pt'
  );
  const [activeBranchId, setActiveBranchIdState] = useState<string>(
    () => localStorage.getItem('saf_erp_branch_id') || 'all'
  );

  const [customRoles, setCustomRoles] = useState<RoleDefinition[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [rawVehicles, setRawVehicles] = useState<Vehicle[]>([]);
  const [rawVehicleAttachments, setRawVehicleAttachments] = useState<VehiclePrivateAttachment[]>([]);
  const [rawParties, setRawParties] = useState<Party[]>([]);
  const [rawPartyAttachments, setRawPartyAttachments] = useState<PartyPrivateAttachment[]>([]);
  const [rawClients, setRawClients] = useState<Client[]>([]);
  const [rawContracts, setRawContracts] = useState<Contract[]>([]);
  const [rawBankAccounts, setRawBankAccounts] = useState<BankAccount[]>([]);
  const [rawTransactions, setRawTransactions] = useState<Transaction[]>([]);
  const [rawTvdeEarnings, setRawTvdeEarnings] = useState<TvdeEarning[]>([]);
  const [rawDocuments, setRawDocuments] = useState<FleetDocument[]>([]);
  const [rawMaintenances, setRawMaintenances] = useState<MaintenanceOrder[]>([]);
  const [rawClientEvents, setRawClientEvents] = useState<ClientEvent[]>([]);
  const [rawDriverAssignments, setRawDriverAssignments] = useState<DriverVehicleAssignment[]>([]);
  const [rawDriverSettlements, setRawDriverSettlements] = useState<DriverSettlement[]>([]);
  const [rawDriverWorkLogs, setRawDriverWorkLogs] = useState<DriverWorkLog[]>([]);
  const [rawVehicleMovements, setRawVehicleMovements] = useState<VehicleMovement[]>([]);
  const [rawInspections, setRawInspections] = useState<VehicleInspection[]>([]);
  const [rawDeposits, setRawDeposits] = useState<DepositRecord[]>([]);
  const [rawCashSessions, setRawCashSessions] = useState<CashSession[]>([]);
  const [rawBankTransfers, setRawBankTransfers] = useState<BankTransfer[]>([]);
  const [rawBankStatementLines, setRawBankStatementLines] = useState<BankStatementLine[]>([]);
  const [rawSncAccounts, setRawSncAccounts] = useState<SncAccount[]>([]);
  const [rawCostCenters, setRawCostCenters] = useState<CostCenter[]>([]);
  const [rawJournalEntries, setRawJournalEntries] = useState<JournalEntry[]>([]);
  const [rawAccountingClosures, setRawAccountingClosures] = useState<AccountingClosure[]>([]);
  const [rawInvoices, setRawInvoices] = useState<InvoiceDocument[]>([]);
  const [rawSuppliers, setRawSuppliers] = useState<Supplier[]>([]);
  const [rawPurchaseQuotes, setRawPurchaseQuotes] = useState<PurchaseQuote[]>([]);
  const [rawPurchaseOrders, setRawPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [rawSupplierInvoices, setRawSupplierInvoices] = useState<SupplierInvoice[]>([]);
  const [rawStockParts, setRawStockParts] = useState<StockPart[]>([]);
  const [rawStockMovements, setRawStockMovements] = useState<StockMovement[]>([]);
  const [rawIntegrationConfigs, setRawIntegrationConfigs] = useState<IntegrationConfig[]>([]);
  const [rawIntegrationSyncLogs, setRawIntegrationSyncLogs] = useState<IntegrationSyncLog[]>([]);
  const [rawIntegrationRecords, setRawIntegrationRecords] = useState<IntegrationRecord[]>([]);
  const [rawFleetCardAssignments, setRawFleetCardAssignments] = useState<FleetCardAssignment[]>([]);
  const [rawInsurancePolicies, setRawInsurancePolicies] = useState<InsurancePolicy[]>([]);
  const [rawInsuranceClaims, setRawInsuranceClaims] = useState<InsuranceClaim[]>([]);
  const [rawTrafficFinesTolls, setRawTrafficFinesTolls] = useState<TrafficFineToll[]>([]);
  const [rawVehicleSales, setRawVehicleSales] = useState<VehicleSaleDeal[]>([]);
  const [rawAiProposals, setRawAiProposals] = useState<AiActionProposal[]>([]);
  const [rawPortalRequests, setRawPortalRequests] = useState<PortalRequest[]>([]);
  const [rawWebsiteConfigs, setRawWebsiteConfigs] = useState<WebsiteConfig[]>([]);
  const [rawWebsiteInquiries, setRawWebsiteInquiries] = useState<WebsiteInquiry[]>([]);
  const [rawBackupSnapshots, setRawBackupSnapshots] = useState<BackupSnapshot[]>([]);

  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const loginMethodRef = useRef<'login_google' | 'login_password'>('login_google');
  const bootstrappedCompanyRef = useRef(false);

  const [language, setLanguageState] = useState<LanguageCode>(() => {
    const saved = localStorage.getItem('saf_erp_lang') as LanguageCode | null;
    return saved && ['pt-PT', 'pt-BR', 'en', 'fr'].includes(saved) ? saved : 'pt-PT';
  });

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('saf_erp_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('saf_erp_theme', theme);
  }, [theme]);

  const setLanguage = useCallback((lang: LanguageCode) => {
    setLanguageState(lang);
    localStorage.setItem('saf_erp_lang', lang);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setActiveCompanyId = useCallback((companyId: string) => {
    setActiveCompanyIdState(companyId);
    setActiveBranchIdState('all');
    localStorage.setItem('saf_erp_company_id', companyId);
    localStorage.setItem('saf_erp_branch_id', 'all');
  }, []);

  const setActiveBranchId = useCallback((branchId: string) => {
    setActiveBranchIdState(branchId);
    localStorage.setItem('saf_erp_branch_id', branchId);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const logAccessEvent = useCallback(
    async (
      targetUid: string,
      email: string,
      name: string,
      eventType: AccessLog['eventType'],
      details?: string,
      companyId?: string
    ) => {
      try {
        const id = generateId('alog');
        await setDoc(doc(db, 'access_logs', id), {
          uid: targetUid,
          userEmail: email.slice(0, 180),
          userName: name.slice(0, 120),
          eventType,
          deviceLabel: detectDeviceLabel().slice(0, 120),
          companyId: companyId || activeCompanyId || 'comp_saf_pt',
          details: (details || '').slice(0, 260),
          createdAt: serverTimestamp(),
        });
      } catch {
        // Never break user flow if logging fails
      }
    },
    [activeCompanyId]
  );

  // Auth listener, profile bootstrap, session registration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        setUserProfile(null);
        setIsSuperAdmin(false);
        setIsAdmin(false);
        setActivePanelState(null);
        setMfaConfig(null);
        setMfaLoaded(false);
        setMfaVerified(false);
        setCurrentSessionId(null);
        setCompanies([]);
        setCompaniesLoaded(false);
        setCustomRoles([]);
        setUsers([]);
        setRawVehicles([]);
        setRawParties([]);
        setRawPartyAttachments([]);
        setRawClients([]);
        setRawContracts([]);
        setRawBankAccounts([]);
        setRawTransactions([]);
        setRawTvdeEarnings([]);
        setRawDocuments([]);
        setRawMaintenances([]);
        setRawClientEvents([]);
        setRawDriverAssignments([]);
        setRawDriverSettlements([]);
        setRawDriverWorkLogs([]);
        setRawVehicleMovements([]);
        setRawInspections([]);
        setRawDeposits([]);
        setRawCashSessions([]);
        setRawBankTransfers([]);
        setRawBankStatementLines([]);
        setRawSncAccounts([]);
        setRawCostCenters([]);
        setRawJournalEntries([]);
        setRawAccountingClosures([]);
        setRawInvoices([]);
        setRawFleetCardAssignments([]);
        setRawInsurancePolicies([]);
        setRawInsuranceClaims([]);
        setRawTrafficFinesTolls([]);
        setRawVehicleSales([]);
        setRawAiProposals([]);
        setRawPortalRequests([]);
        setRawWebsiteConfigs([]);
        setRawWebsiteInquiries([]);
        setRawBackupSnapshots([]);
        setSessions([]);
        setAccessLogs([]);
        setAuditLogs([]);
        bootstrappedCompanyRef.current = false;
        setAuthReady(true);
        return;
      }

      try {
        const isBootstrappedSuper =
          (firebaseUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL &&
          firebaseUser.emailVerified;
        let superFlag = isBootstrappedSuper;
        let adminFlag = isBootstrappedSuper;

        try {
          const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
          if (adminSnap.exists()) {
            adminFlag = true;
            if (adminSnap.data()?.role === 'superadmin') superFlag = true;
          }
        } catch {
          // Non-admin read is allowed on own uid; ignore if absent
        }

        const profileRef = doc(db, 'users', firebaseUser.uid);
        const profileSnap = await getDoc(profileRef);
        const displayName = (
          firebaseUser.displayName ||
          firebaseUser.email?.split('@')[0] ||
          'Utilizador'
        ).slice(0, 120);
        const email = (firebaseUser.email || '').trim().toLowerCase().slice(0, 180);
        const nowIso = new Date().toISOString();

        let loadedProfile: UserProfile;

        if (!profileSnap.exists()) {
          // Check if an admin pre-created an invited profile for this email
          let invitedProfileData: Partial<UserProfile> | null = null;
          try {
            const inviteSnap = await getDocs(
              query(collection(db, 'users'), where('email', '==', email), limit(5))
            );
            const match = inviteSnap.docs.find((d) => d.id !== firebaseUser.uid);
            if (match) {
              invitedProfileData = match.data() as Partial<UserProfile>;
            }
          } catch {
            // Non-admin list may be restricted by rules; fallback to pending_approval below
          }

          if (superFlag || adminFlag) {
            const initialRole: UserRole = superFlag ? 'superadmin' : 'admin';
            const newProfile = {
              uid: firebaseUser.uid,
              displayName,
              email,
              role: initialRole,
              department: superFlag ? 'Direção Geral' : 'Administração',
              active: true,
              accountStatus: 'active' as const,
              authorizedPanels: ['erp'] as PortalPanelId[],
              twoFactorEnabled: false,
              lastLoginAt: nowIso,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(profileRef, newProfile);
            loadedProfile = {
              id: firebaseUser.uid,
              ...newProfile,
              createdAt: undefined,
              updatedAt: undefined,
            };
          } else if (invitedProfileData && invitedProfileData.active !== false && invitedProfileData.archived !== true) {
            const mergedInvite = cleanUndefined({
              uid: firebaseUser.uid,
              displayName: (invitedProfileData.displayName || displayName).slice(0, 120),
              email,
              role: invitedProfileData.role || 'employee',
              jobTitle: invitedProfileData.jobTitle,
              department: invitedProfileData.department,
              active: true,
              accountStatus: 'active' as const,
              allowedCompanyIds: invitedProfileData.allowedCompanyIds || [],
              allowedBranchIds: invitedProfileData.allowedBranchIds || [],
              authorizedPanels: invitedProfileData.authorizedPanels,
              linkedClientId: invitedProfileData.linkedClientId,
              linkedDriverId: invitedProfileData.linkedDriverId,
              scopedPermissions: invitedProfileData.scopedPermissions,
              twoFactorEnabled: false,
              lastLoginAt: nowIso,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await setDoc(profileRef, mergedInvite);
            loadedProfile = {
              id: firebaseUser.uid,
              ...(mergedInvite as Omit<UserProfile, 'id'>),
              createdAt: undefined,
              updatedAt: undefined,
            };
          } else {
            // Public self-registration creates an active Client account restricted strictly to the Client Portal
            const selfClientId = `cli_${firebaseUser.uid}`;
            const selfPartyId = `pty_${firebaseUser.uid}`;
            const clientProfile = {
              uid: firebaseUser.uid,
              displayName,
              email,
              role: 'client' as UserRole,
              department: 'Portal do Cliente',
              active: true,
              accountStatus: 'active' as const,
              allowedCompanyIds: ['comp_saf_pt'],
              authorizedPanels: ['client'] as PortalPanelId[],
              linkedClientId: selfClientId,
              twoFactorEnabled: false,
              lastLoginAt: nowIso,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(profileRef, clientProfile);

            // Auto-create linked Client & Unified Party records so the customer appears in Clientes (not Funcionários)
            try {
              const clientRef = doc(db, 'clients', selfClientId);
              const existingClientSnap = await getDoc(clientRef);
              if (!existingClientSnap.exists()) {
                await setDoc(clientRef, {
                  companyId: 'comp_saf_pt',
                  partyId: selfPartyId,
                  entityKind: 'individual',
                  name: displayName,
                  type: 'client',
                  email,
                  country: 'Portugal',
                  status: 'active',
                  notes: 'Registo automático pelo Portal do Cliente',
                  ownerId: firebaseUser.uid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
              const partyRef = doc(db, 'parties', selfPartyId);
              const existingPartySnap = await getDoc(partyRef);
              if (!existingPartySnap.exists()) {
                await setDoc(partyRef, {
                  companyId: 'comp_saf_pt',
                  entityType: 'individual',
                  profiles: ['client'],
                  name: displayName,
                  taxId: '',
                  taxCountry: 'PT',
                  address: { street: '', postalCode: '', city: '', country: 'PT' },
                  email,
                  linkedClientId: selfClientId,
                  status: 'active',
                  notes: 'Registo automático pelo Portal do Cliente',
                  ownerId: firebaseUser.uid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            } catch {
              // Non-blocking: client profile in users/{uid} is already active for Portal do Cliente
            }

            loadedProfile = {
              id: firebaseUser.uid,
              ...clientProfile,
              createdAt: undefined,
              updatedAt: undefined,
            };
          }
        } else {
          const data = profileSnap.data() as Omit<UserProfile, 'id'>;
          if (isBootstrappedSuper && (data.role !== 'superadmin' || !data.active)) {
            await updateDoc(profileRef, {
              role: 'superadmin',
              active: true,
              accountStatus: 'active',
              archived: false,
              lastLoginAt: nowIso,
              updatedAt: serverTimestamp(),
            });
            loadedProfile = {
              id: profileSnap.id,
              ...data,
              role: 'superadmin',
              active: true,
              accountStatus: 'active',
              archived: false,
              lastLoginAt: nowIso,
            };
          } else {
            if (isUserAccountActive(data)) {
              if (data.role === 'admin' || data.role === 'superadmin') adminFlag = true;
              if (data.role === 'superadmin') superFlag = true;
              await updateDoc(profileRef, {
                lastLoginAt: nowIso,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
            loadedProfile = { id: profileSnap.id, ...data, lastLoginAt: nowIso };
          }
        }

        setUserProfile(loadedProfile);
        setIsSuperAdmin(superFlag);
        setIsAdmin(adminFlag);

        // Restore 2FA verification flag for this browser session if already verified
        const sessionMfaKey = `saf_erp_2fa_ok_${firebaseUser.uid}`;
        setMfaVerified(sessionStorage.getItem(sessionMfaKey) === 'true');

        // Pending approval or deactivated/blocked user check — block before loading operational data or creating session
        if (!isUserAccountActive(loadedProfile) && !superFlag) {
          await logAccessEvent(
            firebaseUser.uid,
            email,
            displayName,
            'blocked_attempt',
            loadedProfile.accountStatus === 'pending_approval'
              ? 'Conta pendente de aprovação administrativa'
              : loadedProfile.blockedReason || 'Conta bloqueada ou desativada pelo administrador'
          );
          setCompaniesLoaded(true);
          setAuthReady(true);
          return;
        }

        // Register or refresh active session
        const sessionKey = `saf_erp_sid_${firebaseUser.uid}`;
        let sid = sessionStorage.getItem(sessionKey);
        if (!sid) {
          sid = generateId('sess');
          sessionStorage.setItem(sessionKey, sid);
          await setDoc(doc(db, 'user_sessions', sid), {
            uid: firebaseUser.uid,
            userEmail: email,
            userName: displayName,
            deviceLabel: detectDeviceLabel().slice(0, 120),
            companyId: localStorage.getItem('saf_erp_company_id') || 'comp_saf_pt',
            revoked: false,
            startedAt: serverTimestamp(),
            lastSeenAt: serverTimestamp(),
          });
          await logAccessEvent(
            firebaseUser.uid,
            email,
            displayName,
            loginMethodRef.current,
            `Sessão iniciada (${detectDeviceLabel()})`
          );
        } else {
          await setDoc(
            doc(db, 'user_sessions', sid),
            {
              uid: firebaseUser.uid,
              userEmail: email,
              userName: displayName,
              deviceLabel: detectDeviceLabel().slice(0, 120),
              revoked: false,
              lastSeenAt: serverTimestamp(),
            },
            { merge: true }
          ).catch(() => {});
        }
        setCurrentSessionId(sid);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [logAccessEvent]);

  const isPendingApproval = useMemo(
    () =>
      Boolean(
        user &&
          userProfile &&
          !isSuperAdmin &&
          userProfile.accountStatus === 'pending_approval'
      ),
    [user, userProfile, isSuperAdmin]
  );

  const isBlocked = useMemo(
    () =>
      Boolean(
        user &&
          userProfile &&
          !isSuperAdmin &&
          !isPendingApproval &&
          !isUserAccountActive(userProfile)
      ),
    [user, userProfile, isSuperAdmin, isPendingApproval]
  );

  const authorizedPanels = useMemo<PortalPanelId[]>(
    () => resolveUserEffectivePanels(userProfile, isSuperAdmin),
    [userProfile, isSuperAdmin]
  );

  const setActivePanel = useCallback(
    (panel: PortalPanelId | null) => {
      setActivePanelState(panel);
      if (user?.uid) {
        const key = `saf_erp_active_panel_${user.uid}`;
        if (panel) {
          sessionStorage.setItem(key, panel);
        } else {
          sessionStorage.removeItem(key);
        }
      }
    },
    [user?.uid]
  );

  useEffect(() => {
    if (!user?.uid || isPendingApproval || isBlocked) {
      setActivePanelState(null);
      return;
    }
    if (authorizedPanels.length === 1) {
      setActivePanelState(authorizedPanels[0]);
      return;
    }
    if (authorizedPanels.length > 1) {
      const saved = sessionStorage.getItem(`saf_erp_active_panel_${user.uid}`) as PortalPanelId | null;
      if (saved && authorizedPanels.includes(saved)) {
        setActivePanelState(saved);
      } else if (activePanelState && !authorizedPanels.includes(activePanelState)) {
        setActivePanelState(null);
      }
    } else {
      setActivePanelState(null);
    }
  }, [user?.uid, authorizedPanels, isPendingApproval, isBlocked, activePanelState]);

  const profileReady = useMemo(
    () => authReady && (!user || isPendingApproval || isBlocked || (Boolean(userProfile) && companiesLoaded)),
    [authReady, user, isPendingApproval, isBlocked, userProfile, companiesLoaded]
  );

  // Live Firestore subscriptions gated on authReady + uid + active (not pending/blocked)
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || isBlocked || isPendingApproval) return;
    setLoadingData(true);

    const buildQuery = (colName: string, ownerField = 'ownerId', maxDocs = 300) =>
      isAdmin
        ? query(collection(db, colName), limit(maxDocs))
        : query(collection(db, colName), where(ownerField, '==', uid), limit(maxDocs));

    const unsubs: (() => void)[] = [];

    // Listen to own profile live (detect remote block/role/permission change immediately)
    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Omit<UserProfile, 'id'>;
            setUserProfile({ id: snap.id, ...data });
          }
        },
        () => {}
      )
    );

    // Listen to own MFA config
    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid, 'security', 'mfa'),
        (snap) => {
          if (snap.exists()) {
            setMfaConfig(snap.data() as UserMfaConfig);
          } else {
            setMfaConfig(null);
          }
          setMfaLoaded(true);
        },
        () => {
          setMfaConfig(null);
          setMfaLoaded(true);
        }
      )
    );

    // Companies: active users load authorized companies (rules enforce active account & scope)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'companies'), limit(50)),
        (snap) => {
          setCompanies(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyConfig, 'id'>) })));
          setCompaniesLoaded(true);
        },
        () => {
          // Fallback to own companies if broad read is restricted
          onSnapshot(
            query(collection(db, 'companies'), where('ownerId', '==', uid), limit(50)),
            (snap2) => {
              setCompanies(snap2.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyConfig, 'id'>) })));
              setCompaniesLoaded(true);
            },
            () => setCompaniesLoaded(true)
          );
        }
      )
    );

    // Custom roles (scoped by ownerId for non-admins; built-in roles are merged locally)
    unsubs.push(
      onSnapshot(
        buildQuery('roles', 'ownerId', 60),
        (snap) => {
          setCustomRoles(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RoleDefinition, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'roles')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('vehicles'),
        (snap) => {
          setRawVehicles(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Vehicle, 'id'>) })));
          setLoadingData(false);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'vehicles')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('parties'),
        (snap) =>
          setRawParties(
            snap.docs.map((d) => {
              const raw = d.data() as Omit<Party, 'id'>;
              const normalizedDrivingLicense = raw.drivingLicense
                ? {
                    ...raw.drivingLicense,
                    categories: normalizeLicenseCategoriesArray(
                      (raw.drivingLicense as unknown as { categories?: unknown }).categories
                    ),
                  }
                : undefined;
              return {
                id: d.id,
                ...raw,
                ...(normalizedDrivingLicense ? { drivingLicense: normalizedDrivingLicense } : {}),
              };
            })
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'parties')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('clients'),
        (snap) => setRawClients(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Client, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'clients')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('contracts'),
        (snap) => setRawContracts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Contract, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'contracts')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('bank_accounts'),
        (snap) =>
          setRawBankAccounts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BankAccount, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'bank_accounts')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('transactions'),
        (snap) =>
          setRawTransactions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('tvde_earnings'),
        (snap) =>
          setRawTvdeEarnings(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TvdeEarning, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'tvde_earnings')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('documents'),
        (snap) =>
          setRawDocuments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FleetDocument, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'documents')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('maintenances'),
        (snap) =>
          setRawMaintenances(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MaintenanceOrder, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'maintenances')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('client_events'),
        (snap) =>
          setRawClientEvents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClientEvent, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'client_events')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('driver_vehicle_assignments'),
        (snap) =>
          setRawDriverAssignments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverVehicleAssignment, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'driver_vehicle_assignments')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('fleet_card_assignments', 'ownerId', 300),
        (snap) =>
          setRawFleetCardAssignments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FleetCardAssignment, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'fleet_card_assignments')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('driver_settlements'),
        (snap) =>
          setRawDriverSettlements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DriverSettlement, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'driver_settlements')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('vehicle_movements'),
        (snap) =>
          setRawVehicleMovements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VehicleMovement, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'vehicle_movements')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('inspections'),
        (snap) =>
          setRawInspections(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VehicleInspection, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'inspections')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('deposits'),
        (snap) =>
          setRawDeposits(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DepositRecord, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'deposits')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('cash_sessions'),
        (snap) =>
          setRawCashSessions(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CashSession, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'cash_sessions')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('bank_transfers'),
        (snap) =>
          setRawBankTransfers(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BankTransfer, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'bank_transfers')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('bank_statement_lines', 'ownerId', 500),
        (snap) =>
          setRawBankStatementLines(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BankStatementLine, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'bank_statement_lines')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('chart_of_accounts', 'ownerId', 400),
        (snap) =>
          setRawSncAccounts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SncAccount, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'chart_of_accounts')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('cost_centers', 'ownerId', 400),
        (snap) =>
          setRawCostCenters(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CostCenter, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'cost_centers')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('journal_entries', 'ownerId', 500),
        (snap) =>
          setRawJournalEntries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<JournalEntry, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'journal_entries')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('accounting_closures', 'ownerId', 120),
        (snap) =>
          setRawAccountingClosures(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AccountingClosure, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'accounting_closures')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('invoices', 'ownerId', 500),
        (snap) =>
          setRawInvoices(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InvoiceDocument, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'invoices')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('suppliers', 'ownerId', 400),
        (snap) =>
          setRawSuppliers(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'suppliers')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('purchase_quotes', 'ownerId', 300),
        (snap) =>
          setRawPurchaseQuotes(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseQuote, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'purchase_quotes')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('purchase_orders', 'ownerId', 400),
        (snap) =>
          setRawPurchaseOrders(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseOrder, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'purchase_orders')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('supplier_invoices', 'ownerId', 400),
        (snap) =>
          setRawSupplierInvoices(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupplierInvoice, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'supplier_invoices')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('stock_parts', 'ownerId', 500),
        (snap) =>
          setRawStockParts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockPart, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'stock_parts')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('stock_movements', 'ownerId', 500),
        (snap) =>
          setRawStockMovements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockMovement, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'stock_movements')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('integration_configs', 'ownerId', 100),
        (snap) =>
          setRawIntegrationConfigs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<IntegrationConfig, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'integration_configs')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('integration_sync_logs', 'ownerId', 300),
        (snap) =>
          setRawIntegrationSyncLogs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<IntegrationSyncLog, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'integration_sync_logs')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('integration_records', 'ownerId', 2500),
        (snap) =>
          setRawIntegrationRecords(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<IntegrationRecord, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'integration_records')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('insurance_policies', 'ownerId', 400),
        (snap) =>
          setRawInsurancePolicies(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InsurancePolicy, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'insurance_policies')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('insurance_claims', 'ownerId', 400),
        (snap) =>
          setRawInsuranceClaims(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InsuranceClaim, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'insurance_claims')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('traffic_fines_tolls', 'ownerId', 500),
        (snap) =>
          setRawTrafficFinesTolls(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TrafficFineToll, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'traffic_fines_tolls')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('vehicle_sales', 'ownerId', 400),
        (snap) =>
          setRawVehicleSales(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VehicleSaleDeal, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'vehicle_sales')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('ai_proposals', 'ownerId', 300),
        (snap) =>
          setRawAiProposals(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AiActionProposal, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'ai_proposals')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('portal_requests', 'ownerId', 400),
        (snap) =>
          setRawPortalRequests(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PortalRequest, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'portal_requests')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('website_config', 'ownerId', 20),
        (snap) =>
          setRawWebsiteConfigs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebsiteConfig, 'id'>) }))
          ),
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('website_inquiries', 'ownerId', 400),
        (snap) =>
          setRawWebsiteInquiries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebsiteInquiry, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'website_inquiries')
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('backup_snapshots', 'ownerId', 120),
        (snap) =>
          setRawBackupSnapshots(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BackupSnapshot, 'id'>) }))
          ),
        () => {}
      )
    );

    unsubs.push(
      onSnapshot(
        buildQuery('users', 'uid', 200),
        (snap) => setUsers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'users')
      )
    );

    // User Sessions
    unsubs.push(
      onSnapshot(
        buildQuery('user_sessions', 'uid', 100),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserSession, 'id'>) }));
          setSessions(list);
          if (currentSessionId) {
            const mine = list.find((s) => s.id === currentSessionId);
            if (mine && mine.revoked) {
              setSessionRevokedNotice('A sua sessão foi terminada remotamente por um administrador.');
              sessionStorage.removeItem(`saf_erp_sid_${uid}`);
              sessionStorage.removeItem(`saf_erp_2fa_ok_${uid}`);
              firebaseSignOut(auth).catch(() => {});
            }
          }
        },
        () => {}
      )
    );

    // Access Logs
    unsubs.push(
      onSnapshot(
        isAdmin
          ? query(collection(db, 'access_logs'), orderBy('createdAt', 'desc'), limit(150))
          : query(collection(db, 'access_logs'), where('uid', '==', uid), limit(100)),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AccessLog, 'id'>) }));
          setAccessLogs(list);
        },
        () => {}
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, isAdmin, isBlocked, isPendingApproval, currentSessionId]);

  // Dedicated live listener for Livrete Digital TVDE (driver_work_logs)
  useEffect(() => {
    if (!authReady || !uid || isBlocked || isPendingApproval) {
      setRawDriverWorkLogs([]);
      return;
    }
    const staffCanReadAll =
      isAdmin ||
      ['superadmin', 'admin', 'manager', 'fleet_manager', 'commercial', 'receptionist', 'finance', 'accountant', 'readonly'].includes(
        userProfile?.role || ''
      );
    const q = staffCanReadAll
      ? query(collection(db, 'driver_work_logs'), orderBy('startAt', 'desc'), limit(600))
      : query(collection(db, 'driver_work_logs'), where('driverUserId', '==', uid), limit(600));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<DriverWorkLog, 'id'>) }))
          .sort((a, b) => (b.startAt || '').localeCompare(a.startAt || ''));
        setRawDriverWorkLogs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'driver_work_logs')
    );
    return () => unsub();
  }, [authReady, uid, isAdmin, userProfile?.role, isBlocked, isPendingApproval]);

  // Auto-bootstrap default Portugal company (Sidnei Faria Unipessoal Lda.) ONLY for admins when DB has 0 companies
  useEffect(() => {
    if (!authReady || !uid || !isAdmin || !companiesLoaded || bootstrappedCompanyRef.current) return;
    if (companies.length === 0) {
      bootstrappedCompanyRef.current = true;
      const companyDocId = 'comp_saf_pt';
      const { id: docId, ...companyPayload } = createDefaultPortugalCompany(uid, companyDocId);
      setDoc(doc(db, 'companies', docId), {
        ...companyPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [authReady, uid, isAdmin, companiesLoaded, companies.length]);

  // Merge built-in roles with custom overrides / custom roles
  const allRoles = useMemo<RoleDefinition[]>(() => {
    const map = new Map<string, RoleDefinition>();
    for (const r of BUILT_IN_ROLES) {
      map.set(r.id, r);
    }
    for (const cr of customRoles) {
      map.set(cr.id, cr);
    }
    return Array.from(map.values());
  }, [customRoles]);

  const currentRole = useMemo<RoleDefinition>(() => {
    if (isSuperAdmin) {
      return allRoles.find((r) => r.id === 'superadmin') || BUILT_IN_ROLES[0];
    }
    return resolveRole(userProfile?.role, customRoles);
  }, [isSuperAdmin, userProfile?.role, allRoles, customRoles]);

  const hasPermission = useCallback(
    (moduleId: ModuleId, permission: PermissionKey): boolean => {
      if (isBlocked || isPendingApproval) return false;
      return hasScopedModulePermission({
        profile: userProfile,
        role: currentRole,
        moduleId,
        permission,
        companyId: activeCompanyId,
        branchId: activeBranchId,
        isSuperAdmin,
      });
    },
    [userProfile, currentRole, activeCompanyId, activeBranchId, isSuperAdmin, isBlocked, isPendingApproval]
  );

  const canViewPartyAttachments = hasPermission('parties', 'view_attachments');
  const canViewVehicleFinancials = hasPermission('vehicles', 'view_financials');
  const canViewVehicleAttachments =
    hasPermission('vehicles', 'access_documents') ||
    hasPermission('vehicles', 'view_attachments') ||
    canViewVehicleFinancials;
  const canQueryAllAudits =
    isAdmin || hasPermission('audit', 'view') || hasPermission('audit', 'view_audit');

  // Subscribe to audit logs according to active role's audit permission
  useEffect(() => {
    if (!authReady || !uid || isBlocked) {
      setAuditLogs([]);
      return;
    }
    const q = canQueryAllAudits
      ? query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(300))
      : query(collection(db, 'audit_logs'), where('actorUid', '==', uid), limit(150));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }));
        setAuditLogs(list);
      },
      () => {}
    );
    return () => unsub();
  }, [authReady, uid, isBlocked, canQueryAllAudits]);

  // Subscribe to private identification attachments ONLY when the active user role has view_attachments
  useEffect(() => {
    if (!authReady || !uid || isBlocked || !canViewPartyAttachments) {
      setRawPartyAttachments([]);
      return;
    }
    const q = isAdmin
      ? query(collection(db, 'party_attachments'), limit(600))
      : query(collection(db, 'party_attachments'), where('ownerId', '==', uid), limit(600));
    const unsub = onSnapshot(
      q,
      (snap) =>
        setRawPartyAttachments(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartyPrivateAttachment, 'id'>) }))
        ),
      () => {
        setRawPartyAttachments([]);
      }
    );
    return () => unsub();
  }, [authReady, uid, isAdmin, isBlocked, canViewPartyAttachments]);

  // Subscribe to private vehicle attachments ONLY when user has vehicle document/financial permissions
  useEffect(() => {
    if (!authReady || !uid || isBlocked || !canViewVehicleAttachments) {
      setRawVehicleAttachments([]);
      return;
    }
    const q = isAdmin
      ? query(collection(db, 'vehicle_attachments'), limit(600))
      : query(collection(db, 'vehicle_attachments'), where('ownerId', '==', uid), limit(600));
    const unsub = onSnapshot(
      q,
      (snap) =>
        setRawVehicleAttachments(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<VehiclePrivateAttachment, 'id'>) }))
        ),
      () => {
        setRawVehicleAttachments([]);
      }
    );
    return () => unsub();
  }, [authReady, uid, isAdmin, isBlocked, canViewVehicleAttachments]);

  const canWrite = useMemo(() => {
    if (!userProfile || isBlocked) return false;
    return (
      isSuperAdmin ||
      hasPermission('vehicles', 'create') ||
      hasPermission('parties', 'create') ||
      hasPermission('contracts', 'create') ||
      hasPermission('finance', 'create') ||
      hasPermission('clients', 'create') ||
      hasPermission('settings', 'edit')
    );
  }, [userProfile, isBlocked, isSuperAdmin, hasPermission]);

  const verifyBackendPermission = useCallback(
    async (moduleId: ModuleId, permission: PermissionKey): Promise<BackendAuthResult> => {
      try {
        const token = await getIdToken();
        if (!token) {
          return { allowed: false, reason: 'Utilizador não autenticado.' };
        }
        const resp = await fetch('/api/rbac/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            roleId: userProfile?.role || 'employee',
            customRoles,
            moduleId,
            permission,
            companyId: activeCompanyId,
            allowedCompanyIds: userProfile?.allowedCompanyIds || [],
            branchId: activeBranchId !== 'all' ? activeBranchId : undefined,
            allowedBranchIds: userProfile?.allowedBranchIds || [],
            active: userProfile?.active ?? true,
            accountStatus: userProfile?.accountStatus,
            archived: userProfile?.archived,
            scopedPermissions: userProfile?.scopedPermissions,
          }),
        });
        const data = (await resp.json()) as BackendAuthResult;
        return data;
      } catch (err) {
        return {
          allowed: false,
          reason: err instanceof Error ? err.message : 'Erro ao contactar servidor de permissões.',
        };
      }
    },
    [getIdToken, userProfile, customRoles, activeCompanyId, activeBranchId]
  );

  // Visible companies respecting user restrictions
  const fallbackCompany = useMemo(
    () => createDefaultPortugalCompany(uid || '', 'comp_saf_pt'),
    [uid]
  );

  const visibleCompanies = useMemo(() => {
    const source = companies.length > 0 ? companies : [fallbackCompany];
    if (isSuperAdmin) return source;
    const allowed = userProfile?.allowedCompanyIds;
    if (allowed && allowed.length > 0) {
      const filtered = source.filter((c) => allowed.includes(c.id));
      if (filtered.length > 0) return filtered;
      return companies.length > 0 ? [] : source;
    }
    return source;
  }, [companies, fallbackCompany, isSuperAdmin, userProfile?.allowedCompanyIds]);

  const primaryCompanyId = useMemo(
    () =>
      visibleCompanies.find((c) => c.country === 'PT')?.id ||
      visibleCompanies[0]?.id ||
      'comp_saf_pt',
    [visibleCompanies]
  );

  const activeCompany = useMemo<CompanyConfig>(() => {
    return (
      visibleCompanies.find((c) => c.id === activeCompanyId) ||
      visibleCompanies[0] ||
      fallbackCompany
    );
  }, [visibleCompanies, activeCompanyId, fallbackCompany]);

  // Keep activeCompanyId valid if restrictions change
  useEffect(() => {
    if (visibleCompanies.length > 0 && !visibleCompanies.some((c) => c.id === activeCompanyId)) {
      setActiveCompanyIdState(visibleCompanies[0].id);
    }
  }, [visibleCompanies, activeCompanyId]);

  const companySettings = useMemo<CompatibleCompanySettings>(
    () => ({
      ...activeCompany,
      nif: activeCompany.taxId || '',
    }),
    [activeCompany]
  );

  // Scope operational records strictly by company (isolating PT vs BR), branch, and active status
  const filterOperational = useCallback(
    <T extends { companyId?: string; branchId?: string; deletedAt?: string }>(items: T[]): T[] => {
      return items.filter((item) => {
        if (item.deletedAt) return false;
        const matchesCompany =
          item.companyId === activeCompany.id ||
          (!item.companyId && activeCompany.country === 'PT' && activeCompany.id === primaryCompanyId);
        if (!matchesCompany) return false;
        if (activeBranchId !== 'all' && item.branchId && item.branchId !== activeBranchId) {
          return false;
        }
        return true;
      });
    },
    [activeCompany.id, activeCompany.country, primaryCompanyId, activeBranchId]
  );

  const filterGroupAccessible = useCallback(
    <T extends { deletedAt?: unknown; companyId?: string }>(items: T[]): T[] => {
      const allowedIds = new Set(visibleCompanies.map((c) => c.id));
      return items.filter((item) => {
        if (item.deletedAt) return false;
        if (!item.companyId) return allowedIds.has(primaryCompanyId);
        return allowedIds.has(item.companyId);
      });
    },
    [visibleCompanies, primaryCompanyId]
  );

  const vehicles = useMemo(() => {
    const ownedOrOperational = filterOperational(rawVehicles);
    const ownedIds = new Set(ownedOrOperational.map((v) => v.id));
    // Include vehicles temporarily loaned INTO the active company from another group company
    const borrowedIntoActive = rawVehicles.filter(
      (v) =>
        !v.deletedAt &&
        !ownedIds.has(v.id) &&
        v.custodyStatus === 'loaned' &&
        v.loanedToCompanyId === activeCompany.id
    );
    return [...ownedOrOperational, ...borrowedIntoActive].map((v) =>
      sanitizeVehicleForPermissions(v, canViewVehicleFinancials)
    );
  }, [rawVehicles, filterOperational, activeCompany.id, canViewVehicleFinancials]);

  const groupClients = useMemo(
    () =>
      filterGroupAccessible(rawClients).sort((a, b) =>
        (a.name || '').localeCompare(b.name || '')
      ),
    [rawClients, filterGroupAccessible]
  );
  const groupParties = useMemo(
    () =>
      filterGroupAccessible(rawParties).sort((a, b) =>
        (a.name || '').localeCompare(b.name || '')
      ),
    [rawParties, filterGroupAccessible]
  );
  const groupVehicles = useMemo(
    () =>
      filterGroupAccessible(rawVehicles).map((v) =>
        sanitizeVehicleForPermissions(v, canViewVehicleFinancials)
      ),
    [rawVehicles, filterGroupAccessible, canViewVehicleFinancials]
  );
  const groupIntegrationRecords = useMemo(
    () =>
      filterGroupAccessible(rawIntegrationRecords).sort((a, b) =>
        (b.recordDate || '').localeCompare(a.recordDate || '')
      ),
    [rawIntegrationRecords, filterGroupAccessible]
  );
  const groupFleetCardAssignments = useMemo(
    () =>
      filterGroupAccessible(rawFleetCardAssignments).sort((a, b) =>
        (b.startDateTime || '').localeCompare(a.startDateTime || '')
      ),
    [rawFleetCardAssignments, filterGroupAccessible]
  );
  const groupContracts = useMemo(
    () => filterGroupAccessible(rawContracts),
    [rawContracts, filterGroupAccessible]
  );
  const groupTrafficFinesTolls = useMemo(
    () => filterGroupAccessible(rawTrafficFinesTolls),
    [rawTrafficFinesTolls, filterGroupAccessible]
  );
  const groupTransactions = useMemo(
    () => filterGroupAccessible(rawTransactions),
    [rawTransactions, filterGroupAccessible]
  );
  const groupDriverAssignments = useMemo(
    () => filterGroupAccessible(rawDriverAssignments),
    [rawDriverAssignments, filterGroupAccessible]
  );
  const groupDriverSettlements = useMemo(
    () => filterGroupAccessible(rawDriverSettlements),
    [rawDriverSettlements, filterGroupAccessible]
  );
  const vehicleAttachments = useMemo(
    () =>
      canViewVehicleAttachments
        ? filterOperational(rawVehicleAttachments).filter(
            (a) => !a.isFinancialSensitive || canViewVehicleFinancials
          )
        : [],
    [canViewVehicleAttachments, canViewVehicleFinancials, rawVehicleAttachments, filterOperational]
  );
  const clients = useMemo(() => filterOperational(rawClients), [rawClients, filterOperational]);
  const contracts = useMemo(() => filterOperational(rawContracts), [rawContracts, filterOperational]);
  const bankAccounts = useMemo(() => filterOperational(rawBankAccounts), [rawBankAccounts, filterOperational]);
  const transactions = useMemo(() => filterOperational(rawTransactions), [rawTransactions, filterOperational]);
  const tvdeEarnings = useMemo(() => filterOperational(rawTvdeEarnings), [rawTvdeEarnings, filterOperational]);
  const documents = useMemo(() => filterOperational(rawDocuments), [rawDocuments, filterOperational]);
  const maintenances = useMemo(() => filterOperational(rawMaintenances), [rawMaintenances, filterOperational]);
  const clientEvents = useMemo(() => filterOperational(rawClientEvents), [rawClientEvents, filterOperational]);
  const driverAssignments = useMemo(
    () => filterOperational(rawDriverAssignments),
    [rawDriverAssignments, filterOperational]
  );
  const driverWorkLogs = useMemo(
    () => filterOperational(rawDriverWorkLogs),
    [rawDriverWorkLogs, filterOperational]
  );
  const driverSettlements = useMemo(
    () => filterOperational(rawDriverSettlements),
    [rawDriverSettlements, filterOperational]
  );
  const vehicleMovements = useMemo(
    () => filterOperational(rawVehicleMovements),
    [rawVehicleMovements, filterOperational]
  );
  const inspections = useMemo(
    () => filterOperational(rawInspections),
    [rawInspections, filterOperational]
  );
  const deposits = useMemo(
    () => filterOperational(rawDeposits),
    [rawDeposits, filterOperational]
  );
  const cashSessions = useMemo(
    () => filterOperational(rawCashSessions),
    [rawCashSessions, filterOperational]
  );
  const bankTransfers = useMemo(
    () => filterOperational(rawBankTransfers),
    [rawBankTransfers, filterOperational]
  );
  const bankStatementLines = useMemo(
    () => filterOperational(rawBankStatementLines),
    [rawBankStatementLines, filterOperational]
  );
  const sncAccounts = useMemo(
    () => filterOperational(rawSncAccounts).sort((a, b) => a.code.localeCompare(b.code)),
    [rawSncAccounts, filterOperational]
  );
  const costCenters = useMemo(
    () => filterOperational(rawCostCenters).sort((a, b) => a.code.localeCompare(b.code)),
    [rawCostCenters, filterOperational]
  );
  const journalEntries = useMemo(
    () =>
      filterOperational(rawJournalEntries).sort((a, b) =>
        (b.date || '').localeCompare(a.date || '')
      ),
    [rawJournalEntries, filterOperational]
  );
  const accountingClosures = useMemo(
    () =>
      filterOperational(rawAccountingClosures).sort((a, b) =>
        b.period.localeCompare(a.period)
      ),
    [rawAccountingClosures, filterOperational]
  );
  const invoices = useMemo(
    () =>
      filterOperational(rawInvoices).sort((a, b) =>
        (b.issueDate || '').localeCompare(a.issueDate || '') ||
        (b.documentNumber || '').localeCompare(a.documentNumber || '')
      ),
    [rawInvoices, filterOperational]
  );
  const suppliers = useMemo(
    () => filterOperational(rawSuppliers).sort((a, b) => a.name.localeCompare(b.name)),
    [rawSuppliers, filterOperational]
  );
  const persistedParties = useMemo(
    () => filterOperational(rawParties),
    [rawParties, filterOperational]
  );
  const parties = useMemo(
    () => buildUnifiedPartyList(persistedParties, clients, suppliers),
    [persistedParties, clients, suppliers]
  );
  const legacyDuplicateGroups = useMemo(
    () => detectLegacyDuplicateGroups(persistedParties, clients, suppliers),
    [persistedParties, clients, suppliers]
  );
  const partyAttachments = useMemo(
    () => (canViewPartyAttachments ? filterOperational(rawPartyAttachments) : []),
    [canViewPartyAttachments, rawPartyAttachments, filterOperational]
  );
  const purchaseQuotes = useMemo(
    () => filterOperational(rawPurchaseQuotes).sort((a, b) => (b.requestDate || '').localeCompare(a.requestDate || '')),
    [rawPurchaseQuotes, filterOperational]
  );
  const purchaseOrders = useMemo(
    () => filterOperational(rawPurchaseOrders).sort((a, b) => (b.orderDate || '').localeCompare(a.orderDate || '')),
    [rawPurchaseOrders, filterOperational]
  );
  const supplierInvoices = useMemo(
    () => filterOperational(rawSupplierInvoices).sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '')),
    [rawSupplierInvoices, filterOperational]
  );
  const stockParts = useMemo(
    () => filterOperational(rawStockParts).sort((a, b) => a.name.localeCompare(b.name)),
    [rawStockParts, filterOperational]
  );
  const stockMovements = useMemo(
    () => filterOperational(rawStockMovements).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [rawStockMovements, filterOperational]
  );
  const integrationConfigs = useMemo(
    () => filterOperational(rawIntegrationConfigs),
    [rawIntegrationConfigs, filterOperational]
  );
  const integrationSyncLogs = useMemo(
    () => filterOperational(rawIntegrationSyncLogs).sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || '')),
    [rawIntegrationSyncLogs, filterOperational]
  );
  const integrationRecords = useMemo(
    () => filterOperational(rawIntegrationRecords).sort((a, b) => (b.recordDate || '').localeCompare(a.recordDate || '')),
    [rawIntegrationRecords, filterOperational]
  );
  const fleetCardAssignments = useMemo(
    () => filterOperational(rawFleetCardAssignments).sort((a, b) => (b.startDateTime || '').localeCompare(a.startDateTime || '')),
    [rawFleetCardAssignments, filterOperational]
  );
  const insurancePolicies = useMemo(
    () => filterOperational(rawInsurancePolicies).sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || '')),
    [rawInsurancePolicies, filterOperational]
  );
  const insuranceClaims = useMemo(
    () => filterOperational(rawInsuranceClaims).sort((a, b) => (b.accidentDateTime || '').localeCompare(a.accidentDateTime || '')),
    [rawInsuranceClaims, filterOperational]
  );
  const trafficFinesTolls = useMemo(
    () => filterOperational(rawTrafficFinesTolls).sort((a, b) => (b.infractionDateTime || '').localeCompare(a.infractionDateTime || '')),
    [rawTrafficFinesTolls, filterOperational]
  );
  const vehicleSales = useMemo(
    () => filterOperational(rawVehicleSales).sort((a, b) => (b.stockEntryDate || '').localeCompare(a.stockEntryDate || '')),
    [rawVehicleSales, filterOperational]
  );
  const aiProposals = useMemo(
    () => filterOperational(rawAiProposals),
    [rawAiProposals, filterOperational]
  );
  const portalRequests = useMemo(
    () => filterOperational(rawPortalRequests),
    [rawPortalRequests, filterOperational]
  );
  const websiteConfig = useMemo<WebsiteConfig>(() => {
    const found = rawWebsiteConfigs.find(
      (c) => c.companyId === activeCompany.id || c.id === `web_${activeCompany.id}`
    );
    if (found) {
      return {
        ...found,
        whatsappUrl: found.whatsappUrl || 'https://wa.link/6tzp9y',
        instagramUrl:
          found.instagramUrl ||
          'https://www.instagram.com/safrentcarpt?knvt=dTV6dnY5cG9teGll&utm_source=qr',
        tiktokUrl:
          found.tiktokUrl || 'https://www.tiktok.com/@safrentcarpt?_r=1&_t=ZG-9CAS3O3iLHV',
        contactEmail: found.contactEmail || 'safrentcarpt@gmail.com',
        contactAddress: found.contactAddress || `${activeCompany.city || 'Braga'}, Portugal`,
        openingHours: found.openingHours || 'Segunda a Sábado · 09:00 – 19:00',
      };
    }
    return {
      id: `web_${activeCompany.id}`,
      companyId: activeCompany.id,
      isExternallyPublished: false,
      siteTitle: 'SAF Rent a Car | Braga',
      logoUrl: activeCompany.logoUrl || '/src/assets/images/saf_brand_emblem_1797111068827.jpg',
      heroImageUrl: '/src/assets/images/saf_website_hero_1797166332289.jpg',
      heroHeadline: 'Aluguer e venda de viaturas em Braga',
      heroSubheadline:
        'Aluguer particular, frota TVDE, regime SLOT, Uber Eats e viaturas selecionadas para venda em Braga, com acompanhamento direto da equipa SAF.',
      aboutTitle: 'Sobre a SAF Rent a Car',
      aboutBody: `${activeCompany.companyName || 'Sidnei Faria Unipessoal Lda.'} opera em Braga com foco em soluções claras de aluguer particular, frota TVDE, SLOT, Uber Eats e venda de viaturas selecionadas, com acompanhamento técnico contínuo e contacto direto.`,
      whatsappNumber: activeCompany.whatsapp || activeCompany.phone || '+351 910 000 000',
      whatsappUrl: 'https://wa.link/6tzp9y',
      instagramUrl:
        'https://www.instagram.com/safrentcarpt?knvt=dTV6dnY5cG9teGll&utm_source=qr',
      tiktokUrl: 'https://www.tiktok.com/@safrentcarpt?_r=1&_t=ZG-9CAS3O3iLHV',
      contactEmail: 'safrentcarpt@gmail.com',
      contactPhone: activeCompany.phone || '+351 253 000 000',
      contactAddress: `${activeCompany.city || 'Braga'}, Portugal`,
      openingHours: 'Segunda a Sábado · 09:00 – 19:00',
      seoTitle: 'SAF Rent a Car | Braga — Aluguer e venda de viaturas em Braga',
      seoDescription:
        'Aluguer particular, TVDE, SLOT, Uber Eats e viaturas para venda em Braga. Peça disponibilidade online ou fale connosco pelo WhatsApp.',
      seoKeywords:
        'rent a car braga, aluguer viaturas braga, aluguer tvde braga, slot tvde, uber eats braga, viaturas para venda braga, saf rent a car',
      privacyPolicyText:
        'A Sidnei Faria Unipessoal Lda. (SAF Rent a Car | Braga) trata os seus dados pessoais em conformidade com o Regulamento Geral sobre a Proteção de Dados (RGPD - UE 2016/679) exclusivamente para resposta a pedidos de disponibilidade, elaboração de contratos de aluguer ou venda e cumprimento de obrigações legais. Pode exercer os direitos de acesso, retificação, portabilidade e apagamento através de safrentcarpt@gmail.com.',
      consentBannerText:
        'Utilizamos os seus dados apenas mediante consentimento explícito para processar o seu pedido de disponibilidade ou orçamento, em conformidade com o RGPD.',
      announcements: [],
      listings: [],
      ownerId: uid || '',
    };
  }, [rawWebsiteConfigs, activeCompany, uid]);
  const websiteInquiries = useMemo(
    () => filterOperational(rawWebsiteInquiries),
    [rawWebsiteInquiries, filterOperational]
  );
  const backupSnapshots = useMemo(
    () =>
      rawBackupSnapshots
        .filter((b) => !b.companyId || b.companyId === activeCompany.id)
        .sort((a, b) => (b.versionTag || '').localeCompare(a.versionTag || '')),
    [rawBackupSnapshots, activeCompany.id]
  );

  // Unified Recycle Bin list
  const deletedRecords = useMemo<DeletedRecordSummary[]>(() => {
    const out: DeletedRecordSummary[] = [];
    const pushIfDeleted = <T extends { id: string; companyId?: string; deletedAt?: string; deletedByName?: string }>(
      items: T[],
      col: SoftDeleteCollection,
      labelFn: (item: T) => string,
      subFn: (item: T) => string
    ) => {
      for (const item of items) {
        if (!item.deletedAt) continue;
        if (
          !isSuperAdmin &&
          item.companyId &&
          item.companyId !== activeCompany.id
        ) {
          continue;
        }
        out.push({
          id: item.id,
          collection: col,
          module: COLLECTION_TO_MODULE[col],
          label: labelFn(item),
          sublabel: subFn(item),
          companyId: item.companyId,
          deletedAt: item.deletedAt,
          deletedByName: item.deletedByName || 'Utilizador',
        });
      }
    };

    pushIfDeleted(rawVehicles, 'vehicles', (v) => `${v.plate} — ${v.brand} ${v.model}`, () => 'Viatura');
    pushIfDeleted(rawParties, 'parties', (p) => `${p.partyCode || p.id} — ${p.name}`, (p) => p.taxId || 'Pessoa / Empresa');
    pushIfDeleted(rawClients, 'clients', (c) => c.name, (c) => c.nif || 'Cliente / Motorista');
    pushIfDeleted(rawContracts, 'contracts', (c) => `${c.contractNumber} — ${c.clientName}`, (c) => c.vehiclePlate);
    pushIfDeleted(rawBankAccounts, 'bank_accounts', (b) => `${b.name} (${b.bankName})`, () => 'Conta Bancária');
    pushIfDeleted(rawTransactions, 'transactions', (t) => `${t.reference} — ${t.description}`, (t) => `${t.amount}`);
    pushIfDeleted(rawTvdeEarnings, 'tvde_earnings', (e) => `${e.platform.toUpperCase()} — ${e.driverName}`, (e) => e.vehiclePlate);
    pushIfDeleted(rawDocuments, 'documents', (d) => d.title, (d) => d.entityLabel);
    pushIfDeleted(rawMaintenances, 'maintenances', (m) => `${m.vehiclePlate} — ${m.description}`, () => 'Manutenção');
    pushIfDeleted(rawClientEvents, 'client_events', (e) => `${e.title} (${e.clientName})`, (e) => (e.eventType === 'fine' ? 'Multa' : 'Sinistro'));
    pushIfDeleted(rawDriverAssignments, 'driver_vehicle_assignments', (a) => `${a.driverName} → ${a.vehiclePlate}`, (a) => a.startDateTime);
    pushIfDeleted(rawDriverSettlements, 'driver_settlements', (s) => `Acerto ${s.driverName}`, (s) => `${s.periodStart} → ${s.periodEnd}`);
    pushIfDeleted(rawDriverWorkLogs, 'driver_work_logs', (w) => `Livrete ${w.driverName} (${w.activity})`, (w) => w.startAt);
    pushIfDeleted(rawVehicleMovements, 'vehicle_movements', (m) => `Movimento ${m.vehiclePlate} (${m.movementType})`, (m) => m.dateTime);
    pushIfDeleted(rawInspections, 'inspections', (i) => `${i.inspectionNumber} — ${i.vehiclePlate}`, (i) => (i.inspectionType === 'delivery' ? 'Vistoria Entrega' : 'Vistoria Devolução'));
    pushIfDeleted(rawDeposits, 'deposits', (d) => `${d.depositNumber} — ${d.clientName}`, (d) => `${d.amount}`);
    pushIfDeleted(rawCashSessions, 'cash_sessions', (s) => `${s.sessionNumber} — ${s.accountName}`, (s) => s.openingDate);
    pushIfDeleted(rawBankTransfers, 'bank_transfers', (t) => `${t.reference} (${t.fromAccountName} → ${t.toAccountName})`, (t) => `${t.amount}`);
    pushIfDeleted(rawBankStatementLines, 'bank_statement_lines', (l) => l.description, (l) => `${l.date} · ${l.amount}`);
    pushIfDeleted(rawSncAccounts, 'chart_of_accounts', (a) => `${a.code} — ${a.name}`, (a) => `Classe ${a.sncClass}`);
    pushIfDeleted(rawCostCenters, 'cost_centers', (c) => `${c.code} — ${c.name}`, (c) => c.category);
    pushIfDeleted(rawJournalEntries, 'journal_entries', (j) => `${j.entryNumber} — ${j.description}`, (j) => `${j.date} · ${j.totalDebit}`);
    pushIfDeleted(rawAccountingClosures, 'accounting_closures', (c) => `Fecho ${c.period}`, (c) => c.closureType);
    pushIfDeleted(rawInvoices, 'invoices', (inv) => `${inv.documentNumber} — ${inv.clientName}`, (inv) => `${inv.totalGross}`);
    pushIfDeleted(rawSuppliers, 'suppliers', (s) => `${s.code} — ${s.name}`, (s) => s.nif);
    pushIfDeleted(rawPurchaseQuotes, 'purchase_quotes', (q) => `${q.quoteNumber} — ${q.title}`, (q) => q.status);
    pushIfDeleted(rawPurchaseOrders, 'purchase_orders', (o) => `${o.orderNumber} — ${o.supplierName}`, (o) => `${o.totalGross}`);
    pushIfDeleted(rawSupplierInvoices, 'supplier_invoices', (i) => `${i.documentNumber} — ${i.supplierName}`, (i) => `${i.totalGross}`);
    pushIfDeleted(rawStockParts, 'stock_parts', (p) => `${p.sku} — ${p.name}`, (p) => `${p.currentQty} ${p.unit}`);
    pushIfDeleted(rawStockMovements, 'stock_movements', (m) => `${m.partSku} (${m.movementType})`, (m) => `${m.quantity}`);
    pushIfDeleted(rawIntegrationRecords, 'integration_records', (r) => `${r.platform.toUpperCase()} — ${r.vehiclePlate || r.driverName || r.recordDate}`, (r) => `${r.netAmount}`);
    pushIfDeleted(rawInsurancePolicies, 'insurance_policies', (p) => `${p.policyNumber} — ${p.vehiclePlate}`, (p) => p.insurerName);
    pushIfDeleted(rawInsuranceClaims, 'insurance_claims', (c) => `${c.claimNumber} — ${c.vehiclePlate}`, (c) => c.insurerName);
    pushIfDeleted(rawTrafficFinesTolls, 'traffic_fines_tolls', (f) => `${f.processNumber} — ${f.vehiclePlate}`, (f) => `${f.recordType === 'toll' ? 'Portagem' : 'Multa'} · ${f.authority}`);
    pushIfDeleted(rawVehicleSales, 'vehicle_sales', (s) => `${s.dealNumber} — ${s.vehiclePlate}`, (s) => `${s.vehicleLabel} · ${s.status}`);
    pushIfDeleted(rawAiProposals, 'ai_proposals', (p) => p.title, (p) => p.status);
    pushIfDeleted(rawPortalRequests, 'portal_requests', (r) => r.subject, (r) => r.requesterName);
    pushIfDeleted(rawWebsiteInquiries, 'website_inquiries', (q) => `${q.customerName} — ${q.inquiryType}`, (q) => q.vehiclePlate || q.status);

    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }, [
    rawVehicles,
    rawParties,
    rawClients,
    rawContracts,
    rawBankAccounts,
    rawTransactions,
    rawTvdeEarnings,
    rawDocuments,
    rawMaintenances,
    rawClientEvents,
    rawDriverAssignments,
    rawDriverSettlements,
    rawDriverWorkLogs,
    rawVehicleMovements,
    rawInspections,
    rawDeposits,
    rawCashSessions,
    rawBankTransfers,
    rawBankStatementLines,
    rawSncAccounts,
    rawCostCenters,
    rawJournalEntries,
    rawAccountingClosures,
    rawInvoices,
    rawSuppliers,
    rawPurchaseQuotes,
    rawPurchaseOrders,
    rawSupplierInvoices,
    rawStockParts,
    rawStockMovements,
    rawIntegrationRecords,
    rawInsurancePolicies,
    rawInsuranceClaims,
    rawTrafficFinesTolls,
    rawVehicleSales,
    rawAiProposals,
    rawPortalRequests,
    rawWebsiteInquiries,
    isSuperAdmin,
    activeCompany.id,
  ]);

  // Helper to build a sanitized, PII-masked, secret-free audit log Firestore payload
  const buildFirestoreAuditPayload = useCallback(
    (params: {
      module: AuditLog['module'];
      recordId: string;
      recordLabel: string;
      action: AuditLog['action'];
      origin?: AuditLog['origin'];
      integrationName?: string;
      triggeredByUid?: string;
      triggeredByName?: string;
      outcome?: AuditLog['outcome'];
      reason?: string;
      vehiclePlate?: string;
      contractNumber?: string;
      addedPermissions?: string[];
      removedPermissions?: string[];
      details?: string;
      before?: Record<string, unknown>;
      after?: Record<string, unknown>;
    }): { id: string; payload: Record<string, unknown> } => {
      const id = generateId('aud');
      const activeBranch = activeCompany.branches?.find((b) => b.id === activeBranchId);
      const inferredPlate =
        params.vehiclePlate ||
        (typeof params.after?.plate === 'string' ? params.after.plate : undefined) ||
        (typeof params.after?.vehiclePlate === 'string' ? params.after.vehiclePlate : undefined) ||
        (typeof params.before?.plate === 'string' ? params.before.plate : undefined) ||
        (typeof params.before?.vehiclePlate === 'string' ? params.before.vehiclePlate : undefined);
      const inferredContract =
        params.contractNumber ||
        (typeof params.after?.contractNumber === 'string' ? params.after.contractNumber : undefined) ||
        (typeof params.before?.contractNumber === 'string' ? params.before.contractNumber : undefined);

      const built = buildAuditEventRecord({
        id,
        actorUid: uid || 'system',
        actorName: (userProfile?.displayName || user?.displayName || user?.email || 'Utilizador').slice(0, 120),
        actorEmail: (userProfile?.email || user?.email || 'sistema@safrentacar.pt').slice(0, 180),
        companyId: activeCompany.id,
        companyName: activeCompany.tradeName || activeCompany.companyName,
        branchId: activeBranchId !== 'all' ? activeBranchId : undefined,
        branchName: activeBranch?.name,
        module: params.module,
        recordId: params.recordId,
        recordLabel: params.recordLabel,
        action: params.action,
        origin: params.origin || 'user',
        integrationName: params.integrationName,
        triggeredByUid: params.triggeredByUid,
        triggeredByName: params.triggeredByName,
        outcome: params.outcome || 'success',
        reason: params.reason,
        vehiclePlate: inferredPlate,
        contractNumber: inferredContract,
        addedPermissions: params.addedPermissions,
        removedPermissions: params.removedPermissions,
        details: params.details,
        before: params.before,
        after: params.after,
      });

      const { id: _ignoreId, ...rest } = built;
      return {
        id,
        payload: {
          ...cleanUndefined(rest as unknown as Record<string, unknown>),
          createdAt: serverTimestamp(),
        },
      };
    },
    [uid, userProfile, user, activeCompany, activeBranchId]
  );

  // Atomic audit helper — attaches audit record to an existing Firestore writeBatch (same transaction!)
  const attachAuditToBatch = useCallback(
    (
      batch: ReturnType<typeof writeBatch>,
      params: Parameters<typeof buildFirestoreAuditPayload>[0]
    ) => {
      if (!uid) return;
      const { id, payload } = buildFirestoreAuditPayload(params);
      batch.set(doc(db, 'audit_logs', id), payload);
    },
    [uid, buildFirestoreAuditPayload]
  );

  // Audit writer helper (standalone for single-doc actions)
  const writeAuditLog = useCallback(
    async (params: Parameters<typeof buildFirestoreAuditPayload>[0]) => {
      if (!uid) return;
      try {
        const { id, payload } = buildFirestoreAuditPayload(params);
        await setDoc(doc(db, 'audit_logs', id), payload);
      } catch {
        // Non-blocking audit log fallback
      }
    },
    [uid, buildFirestoreAuditPayload]
  );

  const logAuditExport = useCallback(
    async (params: { format: 'csv' | 'json'; recordCount: number; filterSummary?: string }) => {
      await writeAuditLog({
        module: 'audit',
        recordId: `export_${Date.now()}`,
        recordLabel: `Exportação de Auditoria (${params.format.toUpperCase()})`,
        action: 'export',
        origin: 'user',
        outcome: 'success',
        details: `Exportados ${params.recordCount} eventos em ${params.format.toUpperCase()}${params.filterSummary ? ` · Filtros: ${params.filterSummary}` : ''}`,
      });
    },
    [writeAuditLog]
  );

  const logAccessDenied = useCallback(
    async (params: { module: AuditLog['module']; actionName: string; recordId?: string; reason: string }) => {
      await writeAuditLog({
        module: params.module,
        recordId: params.recordId || `denied_${Date.now()}`,
        recordLabel: `Tentativa negada: ${params.actionName}`,
        action: 'access_denied',
        origin: 'user',
        outcome: 'denied',
        reason: params.reason,
        details: params.reason,
      });
    },
    [writeAuditLog]
  );

  const logSensitiveAccess = useCallback(
    async (params: { module: AuditLog['module']; recordId: string; recordLabel: string; details: string; vehiclePlate?: string }) => {
      await writeAuditLog({
        module: params.module,
        recordId: params.recordId,
        recordLabel: params.recordLabel,
        action: 'sensitive_access',
        origin: 'user',
        outcome: 'success',
        vehiclePlate: params.vehiclePlate,
        details: params.details,
      });
    },
    [writeAuditLog]
  );

  // ==================== AUTH & 2FA ACTIONS ====================

  const signInWithGoogle = useCallback(async () => {
    setSessionRevokedNotice(null);
    loginMethodRef.current = 'login_google';
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setSessionRevokedNotice(null);
    loginMethodRef.current = 'login_password';
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const registerWithEmail = useCallback(async (displayName: string, email: string, password: string) => {
    setSessionRevokedNotice(null);
    loginMethodRef.current = 'login_password';
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) });
    }
  }, []);

  const sendPasswordReset = useCallback(
    async (email: string) => {
      await sendPasswordResetEmail(auth, email.trim());
      if (uid) {
        await logAccessEvent(uid, email.trim(), userProfile?.displayName || email.trim(), 'password_reset', 'Pedido de recuperação de palavra-passe');
      }
    },
    [uid, userProfile, logAccessEvent]
  );

  const signOut = useCallback(async () => {
    if (uid) {
      if (currentSessionId) {
        await updateDoc(doc(db, 'user_sessions', currentSessionId), {
          revoked: true,
          lastSeenAt: serverTimestamp(),
        }).catch(() => {});
      }
      await logAccessEvent(
        uid,
        userProfile?.email || user?.email || '',
        userProfile?.displayName || user?.displayName || 'Utilizador',
        'logout',
        'Sessão terminada pelo utilizador'
      );
      sessionStorage.removeItem(`saf_erp_sid_${uid}`);
      sessionStorage.removeItem(`saf_erp_2fa_ok_${uid}`);
      sessionStorage.removeItem(`saf_erp_active_panel_${uid}`);
    }
    setActivePanelState(null);
    await firebaseSignOut(auth);
  }, [uid, currentSessionId, userProfile, user, logAccessEvent]);

  const setup2FA = useCallback(async () => {
    const token = await getIdToken();
    if (!token) throw new Error('Sessão inválida');
    const resp = await fetch('/api/auth/2fa/setup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) throw new Error('Não foi possível inicializar o 2FA no servidor.');
    return (await resp.json()) as { secret: string; otpauthUrl: string; backupCodes: string[] };
  }, [getIdToken]);

  const confirmEnable2FA = useCallback(
    async (secret: string, code: string, backupCodes: string[]) => {
      if (!uid) return { ok: false, error: 'Não autenticado' };
      const token = await getIdToken();
      if (!token) return { ok: false, error: 'Token inválido' };
      const resp = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ secret, code }),
      });
      const data = (await resp.json()) as { valid?: boolean; error?: string };
      if (!resp.ok || !data.valid) {
        return { ok: false, error: data.error || 'Código 2FA inválido.' };
      }

      await setDoc(doc(db, 'users', uid, 'security', 'mfa'), {
        enabled: true,
        secret,
        backupCodes,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', uid), {
        twoFactorEnabled: true,
        updatedAt: serverTimestamp(),
      });
      sessionStorage.setItem(`saf_erp_2fa_ok_${uid}`, 'true');
      setMfaVerified(true);
      await logAccessEvent(
        uid,
        userProfile?.email || user?.email || '',
        userProfile?.displayName || 'Utilizador',
        '2fa_enabled',
        'Autenticação em dois fatores (TOTP) ativada'
      );
      return { ok: true };
    },
    [uid, getIdToken, userProfile, user, logAccessEvent]
  );

  const verify2FALogin = useCallback(
    async (code: string) => {
      if (!uid || !mfaConfig) return { ok: false, error: 'Configuração 2FA indisponível' };
      const token = await getIdToken();
      if (!token) return { ok: false, error: 'Token inválido' };
      const resp = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          secret: mfaConfig.secret,
          code,
          backupCodes: mfaConfig.backupCodes || [],
        }),
      });
      const data = (await resp.json()) as { valid?: boolean; usedBackupCode?: string; error?: string };
      if (!resp.ok || !data.valid) {
        await logAccessEvent(
          uid,
          userProfile?.email || user?.email || '',
          userProfile?.displayName || 'Utilizador',
          '2fa_failed',
          'Código 2FA inválido no acesso'
        );
        return { ok: false, error: data.error || 'Código 2FA inválido ou expirado.' };
      }

      if (data.usedBackupCode) {
        const remaining = (mfaConfig.backupCodes || []).filter((c) => c !== data.usedBackupCode);
        await updateDoc(doc(db, 'users', uid, 'security', 'mfa'), {
          backupCodes: remaining,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      sessionStorage.setItem(`saf_erp_2fa_ok_${uid}`, 'true');
      setMfaVerified(true);
      await logAccessEvent(
        uid,
        userProfile?.email || user?.email || '',
        userProfile?.displayName || 'Utilizador',
        '2fa_verified',
        data.usedBackupCode ? 'Verificação 2FA via código de recuperação' : 'Verificação 2FA (TOTP) concluída'
      );
      return { ok: true };
    },
    [uid, mfaConfig, getIdToken, userProfile, user, logAccessEvent]
  );

  const disable2FA = useCallback(
    async (code?: string) => {
      if (!uid || !mfaConfig) return { ok: false, error: '2FA não está ativo.' };
      if (code) {
        const token = await getIdToken();
        if (!token) return { ok: false, error: 'Token inválido' };
        const resp = await fetch('/api/auth/2fa/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            secret: mfaConfig.secret,
            code,
            backupCodes: mfaConfig.backupCodes || [],
          }),
        });
        const data = (await resp.json()) as { valid?: boolean; error?: string };
        if (!resp.ok || !data.valid) {
          return { ok: false, error: data.error || 'Código 2FA inválido.' };
        }
      }

      await setDoc(doc(db, 'users', uid, 'security', 'mfa'), {
        enabled: false,
        secret: '',
        backupCodes: [],
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', uid), {
        twoFactorEnabled: false,
        updatedAt: serverTimestamp(),
      });
      sessionStorage.removeItem(`saf_erp_2fa_ok_${uid}`);
      setMfaVerified(false);
      await logAccessEvent(
        uid,
        userProfile?.email || user?.email || '',
        userProfile?.displayName || 'Utilizador',
        '2fa_disabled',
        'Autenticação em dois fatores desativada'
      );
      return { ok: true };
    },
    [uid, mfaConfig, getIdToken, userProfile, user, logAccessEvent]
  );

  const revokeSession = useCallback(
    async (sessionId: string) => {
      if (!uid) return;
      try {
        await updateDoc(doc(db, 'user_sessions', sessionId), {
          revoked: true,
          lastSeenAt: serverTimestamp(),
        });
        await logAccessEvent(
          uid,
          userProfile?.email || user?.email || '',
          userProfile?.displayName || 'Utilizador',
          'session_revoked',
          `Sessão ${sessionId} revogada`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `user_sessions/${sessionId}`);
      }
    },
    [uid, userProfile, user, logAccessEvent]
  );

  const mfaRequired = Boolean(user && mfaLoaded && mfaConfig?.enabled && !mfaVerified);

  // ==================== AUTO NUMBERING ====================

  const getNextAutoNumber = useCallback(
    (kind: 'contract' | 'transaction'): string => {
      const cfg = activeCompany.autoNumbering;
      const year = new Date().getFullYear();
      const prefix = kind === 'contract' ? cfg.contractPrefix || 'CT' : cfg.transactionPrefix || 'FT';
      const pad = Math.max(3, Math.min(8, cfg.padDigits || 4));
      const count = (kind === 'contract' ? rawContracts.length : rawTransactions.length) + 1;
      const seq = String(count).padStart(pad, '0');
      return cfg.includeYear ? `${prefix}-${year}-${seq}` : `${prefix}-${seq}`;
    },
    [activeCompany.autoNumbering, rawContracts.length, rawTransactions.length]
  );

  const getNextClientCode = useCallback(
    (isDriver = false): string => {
      const year = new Date().getFullYear();
      const prefix = isDriver ? 'MOT' : 'CLI';
      const seq = String(rawClients.length + 1).padStart(4, '0');
      return `${prefix}-${year}-${seq}`;
    },
    [rawClients.length]
  );

  // ==================== COMPANY & ROLE MUTATIONS ====================

  const saveCompany = useCallback(
    async (data: Partial<CompanyConfig>, existingId?: string): Promise<string> => {
      if (!uid) {
        throw new Error('Sessão expirada. Inicie sessão novamente para guardar.');
      }
      const id = existingId || data.id || generateId('comp');
      const existing = companies.find((c) => c.id === id);
      const base = existing || createDefaultPortugalCompany(uid, id);

      const rawBranches = Array.isArray(data.branches) ? data.branches : base.branches || [];
      const sanitizedBranches = rawBranches.map((br, idx) => {
        const status: 'active' | 'archived' =
          br.status === 'archived' || br.active === false ? 'archived' : 'active';
        return {
          id: (br.id || `br_${id.slice(-6)}_${idx + 1}`).trim().slice(0, 64),
          companyId: id,
          name: (br.name || '').trim().slice(0, 120),
          code: (br.code || '').trim().toUpperCase().slice(0, 24),
          address: (br.address || '').trim().slice(0, 240),
          postalCode: (br.postalCode || '').trim().slice(0, 24),
          city: (br.city || '').trim().slice(0, 80),
          phone: (br.phone || '').trim().slice(0, 40),
          email: (br.email || '').trim().slice(0, 160),
          status,
          active: status === 'active',
        };
      });

      const merged: CompanyConfig = {
        ...base,
        ...data,
        id,
        companyName: (data.companyName ?? base.companyName).trim().slice(0, 150),
        tradeName: (data.tradeName ?? base.tradeName).trim().slice(0, 120),
        taxId: (data.taxId ?? base.taxId ?? '').trim().slice(0, 40),
        country: data.country ?? base.country ?? 'PT',
        currency: (data.currency ?? base.currency ?? 'EUR').trim().slice(0, 10),
        timezone: (data.timezone ?? base.timezone ?? (data.country === 'BR' ? 'America/Sao_Paulo' : 'Europe/Lisbon')).trim().slice(0, 60),
        address: (data.address ?? base.address ?? '').trim().slice(0, 240),
        postalCode: (data.postalCode ?? base.postalCode ?? '').trim().slice(0, 24),
        city: (data.city ?? base.city ?? '').trim().slice(0, 80),
        phone: (data.phone ?? base.phone ?? '').trim().slice(0, 40),
        whatsapp: (data.whatsapp ?? base.whatsapp ?? '').trim().slice(0, 40),
        email: (data.email ?? base.email ?? '').trim().slice(0, 160),
        website: (data.website ?? base.website ?? '').trim().slice(0, 200),
        logoUrl: (data.logoUrl ?? base.logoUrl ?? '').slice(0, 180000),
        signatureUrl: (data.signatureUrl ?? base.signatureUrl ?? '').slice(0, 180000),
        shareCapital: (data.shareCapital ?? base.shareCapital ?? '').trim().slice(0, 60),
        commercialData: (data.commercialData ?? base.commercialData ?? '').trim().slice(0, 240),
        cae: (data.cae ?? base.cae ?? '').trim().slice(0, 120),
        iban: (data.iban ?? base.iban ?? '').trim().slice(0, 64),
        bicSwift: (data.bicSwift ?? base.bicSwift ?? '').trim().slice(0, 32),
        vatRegime: (data.vatRegime ?? base.vatRegime ?? '').trim().slice(0, 140),
        taxRate: Number(data.taxRate ?? base.taxRate ?? 23) || 0,
        retentionRate: Number(data.retentionRate ?? base.retentionRate ?? 0) || 0,
        fiscalNotes: (data.fiscalNotes ?? base.fiscalNotes ?? '').trim().slice(0, 1000),
        branches: sanitizedBranches,
        ownerId: base.ownerId || uid,
      };

      // CRITICAL: Strip `id`, `createdAt`, `updatedAt` so the document complies strictly with firestore.rules hasOnly()
      const {
        id: _omitId,
        createdAt: _omitCreated,
        updatedAt: _omitUpdated,
        ...rawFirestoreFields
      } = merged;
      const firestorePayload = stripUndefinedDeep(rawFirestoreFields) as Record<string, unknown>;

      try {
        const companyRef = doc(db, 'companies', id);
        const remoteSnap = await getDoc(companyRef);
        const docExists = remoteSnap.exists();
        if (docExists) {
          await updateDoc(companyRef, {
            ...firestorePayload,
            ownerId: (remoteSnap.data()?.ownerId as string) || merged.ownerId || uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(companyRef, {
            ...firestorePayload,
            ownerId: merged.ownerId || uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Immediately sync local state ONLY after Firestore write confirmed
        setCompanies((prev) => {
          const existsLocally = prev.some((c) => c.id === id);
          if (existsLocally) {
            return prev.map((c) => (c.id === id ? merged : c));
          }
          return [...prev, merged];
        });

        await writeAuditLog({
          module: 'companies',
          recordId: id,
          recordLabel: `${merged.tradeName} (${merged.country})`,
          action: docExists ? 'update' : 'create',
          before: existing as unknown as Record<string, unknown> | undefined,
          after: merged as unknown as Record<string, unknown>,
        }).catch(() => {});

        return id;
      } catch (err) {
        handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, `companies/${id}`);
      }
    },
    [uid, companies, writeAuditLog]
  );

  const deleteCompany = useCallback(
    async (id: string) => {
      if (!uid || !isAdmin || companies.length <= 1) return;
      const prev = companies.find((c) => c.id === id);
      try {
        await deleteDoc(doc(db, 'companies', id));
        await writeAuditLog({
          module: 'companies',
          recordId: id,
          recordLabel: prev?.tradeName || id,
          action: 'permanent_delete',
          before: prev as unknown as Record<string, unknown> | undefined,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `companies/${id}`);
      }
    },
    [uid, isAdmin, companies, writeAuditLog]
  );

  const saveCompanySettings = useCallback(
    async (data: Partial<CompanyConfig> & { nif?: string }) => {
      const { nif, ...rest } = data;
      await saveCompany(
        {
          ...rest,
          ...(nif !== undefined ? { taxId: nif } : {}),
        },
        activeCompany.id
      );
    },
    [saveCompany, activeCompany.id]
  );

  const vehicleCatalog = useMemo<MergedVehicleCatalog>(
    () => mergeVehicleCatalog(visibleCompanies, rawVehicles),
    [visibleCompanies, rawVehicles]
  );

  const saveVehicleCatalogOption = useCallback(
    async (
      kind: 'brand' | 'model' | 'color' | 'version',
      rawValue: string,
      brandContext?: string
    ): Promise<{ ok: boolean; value?: string; error?: string }> => {
      const trimmed = rawValue.trim();
      if (!trimmed) {
        return { ok: false, error: 'Introduza um nome válido antes de guardar.' };
      }
      if (!uid) {
        return { ok: false, error: 'Sessão inválida. Inicie sessão novamente.' };
      }
      try {
        const { next, value } = upsertCatalogOption(
          activeCompany.vehicleCatalog,
          kind,
          trimmed,
          brandContext
        );
        await saveCompany({ vehicleCatalog: next }, activeCompany.id);
        return { ok: true, value };
      } catch (err) {
        return {
          ok: false,
          error: formatSaveError(err, 'Não foi possível guardar a opção no catálogo.'),
        };
      }
    },
    [uid, activeCompany.id, activeCompany.vehicleCatalog, saveCompany]
  );

  const removeVehicleCatalogOption = useCallback(
    async (
      kind: 'brand' | 'model' | 'color' | 'version',
      rawValue: string,
      brandContext?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      try {
        const next = deleteCatalogOption(
          activeCompany.vehicleCatalog,
          kind,
          rawValue,
          brandContext
        );
        await saveCompany({ vehicleCatalog: next }, activeCompany.id);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: formatSaveError(err, 'Não foi possível remover a opção do catálogo.'),
        };
      }
    },
    [uid, activeCompany.id, activeCompany.vehicleCatalog, saveCompany]
  );

  const saveRole = useCallback(
    async (
      role: Omit<RoleDefinition, 'createdAt' | 'updatedAt'>,
      reason?: string
    ): Promise<{ ok: boolean; error?: string; addedPermissions?: string[]; removedPermissions?: string[] }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const existing = allRoles.find((r) => r.id === role.id);
      const customExisting = customRoles.find((r) => r.id === role.id);

      // Enforce anti-privilege-escalation locally and on server
      const escalationCheck = checkRolePermissionEscalation({
        actorRole: currentRole,
        isActorSuperAdmin: isSuperAdmin,
        targetRoleId: role.id,
        targetPermissions: role.permissions,
        targetIsGlobalSuperAdmin: role.isGlobalSuperAdmin,
      });
      if (!escalationCheck.allowed) {
        await logAccessDenied({
          module: 'roles',
          actionName: `Alterar perfil ${role.name}`,
          recordId: role.id,
          reason: escalationCheck.reason || 'Tentativa de escalada de privilégios bloqueada.',
        });
        return { ok: false, error: escalationCheck.reason };
      }

      // Server-side validation call
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token) {
          const resp = await fetch('/api/rbac/roles/validate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              actorRoleId: currentRole.id,
              active: userProfile?.active ?? true,
              customRoles,
              targetRoleId: role.id,
              previousPermissions: existing?.permissions,
              targetPermissions: role.permissions,
              targetIsGlobalSuperAdmin: role.isGlobalSuperAdmin,
            }),
          });
          if (!resp.ok) {
            const errJson = (await resp.json().catch(() => ({}))) as { reason?: string };
            const msg = errJson.reason || 'Servidor recusou a alteração de permissões.';
            await logAccessDenied({ module: 'roles', actionName: `Alterar perfil ${role.name}`, recordId: role.id, reason: msg });
            return { ok: false, error: msg };
          }
        }
      } catch {
        // Local check already verified if network unavailable
      }

      const id = role.id || generateId('role');
      const permDiff = diffRolePermissions(existing?.permissions, role.permissions);
      const payload = {
        ...role,
        id,
        name: role.name.trim().slice(0, 80),
        description: role.description.trim().slice(0, 300),
        ownerId: customExisting?.ownerId || uid,
        updatedAt: serverTimestamp(),
        ...(customExisting ? {} : { createdAt: serverTimestamp() }),
      };

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'roles', id), payload, { merge: true });
        attachAuditToBatch(batch, {
          module: 'roles',
          recordId: id,
          recordLabel: payload.name,
          action: existing ? 'permission_change' : 'create',
          origin: 'user',
          outcome: 'success',
          reason: reason?.trim() || (existing ? 'Atualização da matriz de permissões do perfil' : 'Criação de perfil personalizado'),
          addedPermissions: permDiff.added,
          removedPermissions: permDiff.removed,
          details: `Perfil "${payload.name}": +${permDiff.added.length} adicionadas, -${permDiff.removed.length} removidas.`,
          before: existing
            ? { name: existing.name, description: existing.description, totalPermissoes: Object.values(existing.permissions || {}).flat().length }
            : undefined,
          after: { name: payload.name, description: payload.description, totalPermissoes: Object.values(payload.permissions || {}).flat().length },
        });
        await batch.commit();
        return { ok: true, addedPermissions: permDiff.added, removedPermissions: permDiff.removed };
      } catch (err) {
        handleFirestoreError(err, customExisting ? OperationType.UPDATE : OperationType.CREATE, `roles/${id}`);
        return { ok: false, error: 'Erro ao guardar perfil na base de dados.' };
      }
    },
    [uid, allRoles, customRoles, currentRole, isSuperAdmin, userProfile, attachAuditToBatch, logAccessDenied]
  );

  const deleteRole = useCallback(
    async (roleId: string) => {
      if (!uid || !isAdmin) return;
      const prev = customRoles.find((r) => r.id === roleId);
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'roles', roleId));
        attachAuditToBatch(batch, {
          module: 'roles',
          recordId: roleId,
          recordLabel: prev?.name || roleId,
          action: 'permanent_delete',
          origin: 'user',
          outcome: 'success',
          before: prev ? { name: prev.name } : undefined,
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `roles/${roleId}`);
      }
    },
    [uid, isAdmin, customRoles, attachAuditToBatch]
  );

  const createManagedUser = useCallback(
    async (data: {
      displayName: string;
      email: string;
      role: UserRole;
      jobTitle?: string;
      department?: string;
      allowedCompanyIds?: string[];
      allowedBranchIds?: string[];
      authorizedPanels?: PortalPanelId[];
      linkedClientId?: string;
      linkedDriverId?: string;
      scopedPermissions?: ScopedPermissionsMap;
      active: boolean;
      sendInvite?: boolean;
    }): Promise<{ ok: boolean; id?: string; inviteSent?: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const cleanEmail = data.email.trim().toLowerCase();
      if (!data.displayName.trim() || !cleanEmail.includes('@')) {
        return { ok: false, error: 'Nome e e-mail válido são obrigatórios.' };
      }
      if (users.some((u) => !u.archived && u.email.trim().toLowerCase() === cleanEmail)) {
        return { ok: false, error: 'Já existe uma conta ativa/registada com este e-mail.' };
      }

      const nextRole = resolveRole(data.role, customRoles);
      const targetId = generateId('usr');
      const assignCheck = checkUserRoleAssignment({
        actorUid: uid,
        actorRole: currentRole,
        isActorSuperAdmin: isSuperAdmin,
        targetUid: targetId,
        nextTargetRole: nextRole,
      });
      if (!assignCheck.allowed) {
        await logAccessDenied({
          module: 'users',
          actionName: `Criar utilizador ${cleanEmail}`,
          recordId: targetId,
          reason: assignCheck.reason || 'Sem permissão para atribuir este perfil.',
        });
        return { ok: false, error: assignCheck.reason };
      }

      const nowIso = new Date().toISOString();
      const actorName = (userProfile?.displayName || user?.displayName || user?.email || 'Administrador').slice(0, 120);
      const accountStatus: UserProfile['accountStatus'] = !data.active
        ? 'deactivated'
        : data.sendInvite
          ? 'invited'
          : 'active';

      const effectivePanels: PortalPanelId[] =
        data.authorizedPanels && data.authorizedPanels.length > 0
          ? data.authorizedPanels
          : data.role === 'client'
            ? ['client']
            : data.role === 'driver'
              ? ['driver']
              : ['erp'];

      const payload = cleanUndefined({
        uid: targetId,
        displayName: data.displayName.trim().slice(0, 120),
        email: cleanEmail.slice(0, 180),
        role: data.role,
        jobTitle: data.jobTitle?.trim().slice(0, 80) || undefined,
        department: data.department?.trim().slice(0, 80) || undefined,
        active: data.active,
        accountStatus,
        archived: false,
        allowedCompanyIds: data.allowedCompanyIds || [],
        allowedBranchIds: data.allowedBranchIds || [],
        authorizedPanels: effectivePanels,
        linkedClientId: data.linkedClientId?.trim() || undefined,
        linkedDriverId: data.linkedDriverId?.trim() || undefined,
        scopedPermissions: data.scopedPermissions,
        approvedAt: data.active ? nowIso : undefined,
        approvedBy: data.active ? actorName : undefined,
        invitedAt: data.sendInvite ? nowIso : undefined,
        invitedBy: data.sendInvite ? actorName : undefined,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'users', targetId), payload);
        if ((data.role === 'admin' || data.role === 'superadmin') && data.active) {
          batch.set(doc(db, 'admins', targetId), {
            email: cleanEmail,
            role: data.role,
            grantedBy: uid,
            createdAt: serverTimestamp(),
          });
        }
        attachAuditToBatch(batch, {
          module: 'users',
          recordId: targetId,
          recordLabel: `${data.displayName.trim()} (${cleanEmail})`,
          action: data.sendInvite ? 'user_invited' : 'create',
          origin: 'user',
          outcome: 'success',
          details: `Utilizador criado com perfil ${nextRole.name}${data.sendInvite ? ' · Convite enviado para definir palavra-passe' : ''}`,
          after: {
            displayName: data.displayName.trim(),
            email: cleanEmail,
            role: nextRole.name,
            jobTitle: data.jobTitle || '',
            active: data.active,
            accountStatus,
            authorizedPanels: effectivePanels.join(', '),
            linkedClientId: data.linkedClientId || '',
            linkedDriverId: data.linkedDriverId || '',
            allowedCompanyIds: (data.allowedCompanyIds || []).join(', '),
            allowedBranchIds: (data.allowedBranchIds || []).join(', '),
          },
        });
        await batch.commit();

        let inviteSent = false;
        if (data.sendInvite) {
          try {
            await sendPasswordResetEmail(auth, cleanEmail);
            inviteSent = true;
          } catch {
            inviteSent = false;
          }
        }
        return { ok: true, id: targetId, inviteSent };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao cadastrar utilizador.';
        return { ok: false, error: msg };
      }
    },
    [uid, users, customRoles, currentRole, isSuperAdmin, userProfile, user, attachAuditToBatch, logAccessDenied]
  );

  const updateUserAccess = useCallback(
    async (
      targetUid: string,
      updates: {
        role: UserRole;
        active: boolean;
        displayName?: string;
        accountStatus?: UserProfile['accountStatus'];
        blockedReason?: string;
        jobTitle?: string;
        department?: string;
        allowedCompanyIds?: string[];
        allowedBranchIds?: string[];
        authorizedPanels?: PortalPanelId[];
        linkedClientId?: string;
        linkedDriverId?: string;
        scopedPermissions?: ScopedPermissionsMap;
        archived?: boolean;
        reason?: string;
      },
      email: string
    ): Promise<{ ok: boolean; error?: string; revokedSessions?: number }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const prev = users.find((u) => u.uid === targetUid || u.id === targetUid);
      const prevRole = prev ? resolveRole(prev.role, customRoles) : undefined;
      const nextRole = resolveRole(updates.role, customRoles);

      // Protect the last active administrator locally before any write
      const lastAdminGuard = canModifyOrDeactivateAdmin({
        users,
        targetUid,
        nextRole: updates.role,
        nextActive: updates.active,
        nextArchived: updates.archived ?? false,
        nextAccountStatus: updates.accountStatus || (updates.active ? 'active' : 'deactivated'),
      });
      if (!lastAdminGuard.allowed) {
        return { ok: false, error: lastAdminGuard.reason };
      }

      // Enforce anti-self-escalation and anti-privilege-escalation
      const assignCheck = checkUserRoleAssignment({
        actorUid: uid,
        actorRole: currentRole,
        isActorSuperAdmin: isSuperAdmin,
        targetUid,
        previousTargetRole: prevRole,
        nextTargetRole: nextRole,
      });
      if (!assignCheck.allowed) {
        await logAccessDenied({
          module: 'users',
          actionName: `Alterar acessos de ${prev?.displayName || email}`,
          recordId: targetUid,
          reason: assignCheck.reason || 'Alteração de permissões bloqueada.',
        });
        return { ok: false, error: assignCheck.reason };
      }

      // Server-side authorization check (including last-admin guard)
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token) {
          const resp = await fetch('/api/users/manage/authorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              actorRoleId: currentRole.id,
              actorActive: userProfile?.active ?? true,
              actorAccountStatus: userProfile?.accountStatus,
              customRoles,
              targetUid,
              previousTargetRoleId: prev?.role,
              nextTargetRoleId: updates.role,
              nextActive: updates.active,
              nextArchived: updates.archived ?? false,
              nextAccountStatus: updates.accountStatus || (updates.active ? 'active' : 'deactivated'),
              usersSnapshot: users.map((u) => ({
                id: u.id,
                uid: u.uid,
                role: u.role,
                active: u.active,
                accountStatus: u.accountStatus,
                archived: u.archived,
              })),
            }),
          });
          if (!resp.ok) {
            const errJson = (await resp.json().catch(() => ({}))) as { reason?: string };
            const msg = errJson.reason || 'Servidor recusou a alteração de acessos.';
            await logAccessDenied({ module: 'users', actionName: `Alterar acessos de ${email}`, recordId: targetUid, reason: msg });
            return { ok: false, error: msg };
          }
        }
      } catch {
        // Local validation already enforced
      }

      const isApproving = prev?.accountStatus === 'pending_approval' && updates.active;
      const isDeactivating = (prev?.active ?? true) && !updates.active;
      const permDiff = diffRolePermissions(prevRole, nextRole);
      const nowIso = new Date().toISOString();
      const actorName = (userProfile?.displayName || user?.displayName || user?.email || 'Administrador').slice(0, 120);
      const nextStatus: UserProfile['accountStatus'] =
        updates.archived
          ? 'archived'
          : updates.accountStatus || (updates.active ? 'active' : 'deactivated');

      const batch = writeBatch(db);
      let revokedSessions = 0;

      try {
        const userPatch: Record<string, unknown> = {
          role: updates.role,
          active: updates.archived ? false : updates.active,
          archived: Boolean(updates.archived),
          accountStatus: nextStatus,
          blockedReason: updates.active && !updates.archived
            ? ''
            : (updates.blockedReason || updates.reason || 'Conta desativada pelo administrador').slice(0, 200),
          allowedCompanyIds: updates.allowedCompanyIds ?? prev?.allowedCompanyIds ?? [],
          allowedBranchIds: updates.allowedBranchIds ?? prev?.allowedBranchIds ?? [],
          updatedAt: serverTimestamp(),
        };
        if (updates.displayName !== undefined && updates.displayName.trim()) {
          userPatch.displayName = updates.displayName.trim().slice(0, 120);
        }
        if (updates.department !== undefined) {
          userPatch.department = updates.department.trim().slice(0, 80);
        }
        if (updates.jobTitle !== undefined) {
          userPatch.jobTitle = updates.jobTitle.trim().slice(0, 80);
        }
        if (updates.authorizedPanels !== undefined) {
          userPatch.authorizedPanels = updates.authorizedPanels;
        }
        if (updates.linkedClientId !== undefined) {
          userPatch.linkedClientId = updates.linkedClientId.trim();
        }
        if (updates.linkedDriverId !== undefined) {
          userPatch.linkedDriverId = updates.linkedDriverId.trim();
        }
        if (updates.scopedPermissions !== undefined) {
          userPatch.scopedPermissions = stripUndefinedDeep(updates.scopedPermissions);
        }
        if (isApproving) {
          userPatch.approvedAt = nowIso;
          userPatch.approvedBy = actorName;
        }
        if (isDeactivating || updates.archived) {
          userPatch.deactivatedAt = nowIso;
          userPatch.deactivatedBy = actorName;
        }
        if (updates.archived) {
          userPatch.archivedAt = nowIso;
          userPatch.archivedBy = actorName;
        }
        batch.update(doc(db, 'users', targetUid), userPatch);

        const adminRef = doc(db, 'admins', targetUid);
        if ((updates.role === 'admin' || updates.role === 'superadmin') && updates.active && !updates.archived) {
          batch.set(adminRef, {
            email,
            role: updates.role,
            grantedBy: uid,
            createdAt: serverTimestamp(),
          });
        } else {
          batch.delete(adminRef);
        }

        // Automatically terminate ALL active sessions when a user is deactivated/archived/blocked
        if (!updates.active || updates.archived) {
          const userActiveSessions = sessions.filter((s) => s.uid === targetUid && !s.revoked);
          for (const s of userActiveSessions) {
            batch.update(doc(db, 'user_sessions', s.id), {
              revoked: true,
              lastSeenAt: serverTimestamp(),
            });
            revokedSessions++;
          }
        }

        const auditAction: AuditLog['action'] = updates.archived
          ? 'user_archived'
          : isApproving
            ? 'user_approved'
            : isDeactivating
              ? 'user_deactivated'
              : permDiff.changed || prev?.role !== updates.role || updates.scopedPermissions !== undefined
                ? 'permission_change'
                : 'update';

        attachAuditToBatch(batch, {
          module: 'users',
          recordId: targetUid,
          recordLabel: updates.displayName || prev?.displayName || email,
          action: auditAction,
          origin: 'user',
          outcome: 'success',
          reason:
            updates.reason ||
            updates.blockedReason ||
            (updates.archived
              ? 'Arquivo de conta com preservação do histórico'
              : isApproving
                ? 'Aprovação de registo público e atribuição de perfil'
                : isDeactivating
                  ? 'Desativação de conta e encerramento de sessões'
                  : 'Atualização de perfil, vínculos e grelha de permissões'),
          addedPermissions: permDiff.added,
          removedPermissions: permDiff.removed,
          details: isDeactivating || updates.archived
            ? `Conta de ${prev?.displayName || email} ${updates.archived ? 'arquivada' : 'desativada'}. ${revokedSessions} sessão(ões) encerrada(s). Identidade preservada no histórico.`
            : `Perfil: ${prevRole?.name || prev?.role || '—'} → ${nextRole.name}.`,
          before: prev
            ? {
                role: prevRole?.name || prev.role,
                active: prev.active,
                accountStatus: prev.accountStatus || (prev.active ? 'active' : 'blocked'),
                allowedCompanyIds: (prev.allowedCompanyIds || []).join(', '),
                allowedBranchIds: (prev.allowedBranchIds || []).join(', '),
              }
            : undefined,
          after: {
            role: nextRole.name,
            active: updates.archived ? false : updates.active,
            accountStatus: nextStatus,
            authorizedPanels: (updates.authorizedPanels || prev?.authorizedPanels || []).join(', '),
            linkedClientId: updates.linkedClientId ?? prev?.linkedClientId ?? '',
            linkedDriverId: updates.linkedDriverId ?? prev?.linkedDriverId ?? '',
            allowedCompanyIds: (updates.allowedCompanyIds ?? prev?.allowedCompanyIds ?? []).join(', '),
            allowedBranchIds: (updates.allowedBranchIds ?? prev?.allowedBranchIds ?? []).join(', '),
          },
        });

        await batch.commit();
        return { ok: true, revokedSessions };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao atualizar acessos do utilizador.';
        return { ok: false, error: msg };
      }
    },
    [uid, users, customRoles, currentRole, isSuperAdmin, userProfile, user, sessions, attachAuditToBatch, logAccessDenied]
  );

  const approvePendingUser = useCallback(
    async (
      targetUid: string,
      config: {
        role: UserRole;
        allowedCompanyIds: string[];
        allowedBranchIds?: string[];
        authorizedPanels?: PortalPanelId[];
        linkedClientId?: string;
        linkedDriverId?: string;
        scopedPermissions?: ScopedPermissionsMap;
        reason?: string;
      }
    ): Promise<{ ok: boolean; error?: string }> => {
      const target = users.find((u) => u.uid === targetUid || u.id === targetUid);
      if (!target) return { ok: false, error: 'Utilizador pendente não encontrado.' };
      return updateUserAccess(
        target.id,
        {
          role: config.role,
          active: true,
          accountStatus: 'active',
          archived: false,
          allowedCompanyIds: config.allowedCompanyIds,
          allowedBranchIds: config.allowedBranchIds || [],
          authorizedPanels: config.authorizedPanels,
          linkedClientId: config.linkedClientId,
          linkedDriverId: config.linkedDriverId,
          scopedPermissions: config.scopedPermissions,
          reason: config.reason || 'Aprovação de registo pendente pelo administrador',
        },
        target.email
      );
    },
    [users, updateUserAccess]
  );

  const archiveOrDeleteUser = useCallback(
    async (
      targetUid: string,
      reason?: string
    ): Promise<{ ok: boolean; mode?: 'archived' | 'deleted'; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const target = users.find((u) => u.uid === targetUid || u.id === targetUid);
      if (!target) return { ok: false, error: 'Utilizador não encontrado.' };

      const guard = canModifyOrDeactivateAdmin({
        users,
        targetUid: target.id,
        isDeleting: true,
      });
      if (!guard.allowed) {
        return { ok: false, error: guard.reason };
      }

      // Check if user has ANY operational or audit history — if so, archive instead of hard delete
      const hasHistory =
        auditLogs.some((a) => a.actorUid === target.uid || a.actorUid === target.id) ||
        accessLogs.some((a) => a.uid === target.uid || a.uid === target.id) ||
        rawContracts.some((c) => c.ownerId === target.uid || c.updatedBy === target.uid) ||
        rawTransactions.some((t) => t.ownerId === target.uid || t.updatedBy === target.uid) ||
        rawInspections.some((i) => i.ownerId === target.uid || i.updatedBy === target.uid) ||
        rawMaintenances.some((m) => m.ownerId === target.uid || m.updatedBy === target.uid);

      if (hasHistory) {
        const res = await updateUserAccess(
          target.id,
          {
            role: target.role,
            active: false,
            archived: true,
            accountStatus: 'archived',
            blockedReason: reason || 'Conta arquivada preservando histórico operacional e autoria.',
            reason: reason || 'Conta arquivada por possuir histórico registado no sistema.',
          },
          target.email
        );
        return res.ok ? { ok: true, mode: 'archived' } : { ok: false, error: res.error };
      }

      // Clean unused account with no history — permanent delete permitted
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'users', target.id));
        batch.delete(doc(db, 'admins', target.id));
        const userActiveSessions = sessions.filter((s) => s.uid === target.uid && !s.revoked);
        for (const s of userActiveSessions) {
          batch.update(doc(db, 'user_sessions', s.id), { revoked: true, lastSeenAt: serverTimestamp() });
        }
        attachAuditToBatch(batch, {
          module: 'users',
          recordId: target.id,
          recordLabel: `${target.displayName} (${target.email})`,
          action: 'permanent_delete',
          origin: 'user',
          outcome: 'success',
          reason: reason || 'Eliminação de conta sem histórico operacional',
          before: { displayName: target.displayName, email: target.email, role: target.role },
        });
        await batch.commit();
        return { ok: true, mode: 'deleted' };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Erro ao excluir utilizador.' };
      }
    },
    [
      uid,
      users,
      auditLogs,
      accessLogs,
      rawContracts,
      rawTransactions,
      rawInspections,
      rawMaintenances,
      sessions,
      updateUserAccess,
      attachAuditToBatch,
    ]
  );

  const bindAdminFirebaseUid = useCallback(
    async (params: {
      confirmedFirebaseUid: string;
      email: string;
      displayName: string;
      role: 'admin' | 'superadmin';
      adminLinkSecret?: string;
      sourceProfileId?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const cleanUid = params.confirmedFirebaseUid.trim();
      const cleanEmail = params.email.trim().toLowerCase();
      if (!cleanUid || cleanUid.length < 16 || !/^[A-Za-z0-9_-]+$/.test(cleanUid)) {
        return { ok: false, error: 'UID Firebase inválido. Copie o UID confirmado na consola Firebase Authentication.' };
      }
      if (!cleanEmail.includes('@')) {
        return { ok: false, error: 'Indique o e-mail associado a este UID Firebase.' };
      }

      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return { ok: false, error: 'Token de autenticação indisponível.' };

        const resp = await fetch('/api/admin/bind-uid', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            confirmedFirebaseUid: cleanUid,
            email: cleanEmail,
            displayName: params.displayName.trim(),
            role: params.role,
            actorRoleId: currentRole.id,
            actorActive: userProfile?.active ?? true,
            adminLinkSecret: params.adminLinkSecret?.trim() || undefined,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string; reason?: string };
        if (!resp.ok || !data.ok) {
          return { ok: false, error: data.error || data.reason || 'Operação privilegiada recusada pelo servidor.' };
        }

        const nowIso = new Date().toISOString();
        const sourceProfile = params.sourceProfileId
          ? users.find((u) => u.id === params.sourceProfileId || u.uid === params.sourceProfileId)
          : undefined;
        const targetRef = doc(db, 'users', cleanUid);
        const targetSnap = await getDoc(targetRef);

        const batch = writeBatch(db);
        batch.set(doc(db, 'admins', cleanUid), {
          email: cleanEmail,
          role: params.role,
          grantedBy: uid,
          createdAt: serverTimestamp(),
        });

        const profilePayload = cleanUndefined({
          uid: cleanUid,
          displayName: (params.displayName.trim() || sourceProfile?.displayName || cleanEmail.split('@')[0]).slice(0, 120),
          email: cleanEmail.slice(0, 180),
          role: params.role,
          active: true,
          archived: false,
          accountStatus: 'active' as const,
          boundFirebaseUid: cleanUid,
          authorizedPanels: sourceProfile?.authorizedPanels || (['erp'] as PortalPanelId[]),
          allowedCompanyIds: sourceProfile?.allowedCompanyIds || [],
          allowedBranchIds: sourceProfile?.allowedBranchIds || [],
          approvedAt: nowIso,
          approvedBy: userProfile?.displayName || user?.email || 'Administrador',
          updatedAt: serverTimestamp(),
          ...(targetSnap.exists() ? {} : { createdAt: serverTimestamp() }),
        });
        batch.set(targetRef, profilePayload, { merge: true });

        attachAuditToBatch(batch, {
          module: 'users',
          recordId: cleanUid,
          recordLabel: `${params.displayName || cleanEmail} (UID: ${cleanUid})`,
          action: 'admin_uid_bound',
          origin: 'user',
          outcome: 'success',
          reason: 'Vinculação privilegiada de conta administrativa por UID confirmado no Firebase',
          after: {
            confirmedFirebaseUid: cleanUid,
            email: cleanEmail,
            role: params.role,
          },
        });

        await batch.commit();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Erro ao vincular UID administrativo.' };
      }
    },
    [uid, currentRole.id, userProfile, user, users, attachAuditToBatch]
  );

  const updateUserRole = useCallback(
    async (targetUid: string, role: UserRole, active: boolean, email: string) => {
      const existing = users.find((u) => u.uid === targetUid || u.id === targetUid);
      await updateUserAccess(
        targetUid,
        {
          role,
          active,
          blockedReason: existing?.blockedReason,
          jobTitle: existing?.jobTitle,
          department: existing?.department,
          allowedCompanyIds: existing?.allowedCompanyIds,
          allowedBranchIds: existing?.allowedBranchIds,
          authorizedPanels: existing?.authorizedPanels,
          linkedClientId: existing?.linkedClientId,
          linkedDriverId: existing?.linkedDriverId,
          scopedPermissions: existing?.scopedPermissions,
        },
        email
      );
    },
    [users, updateUserAccess]
  );

  // ==================== OPERATIONAL MUTATIONS WITH AUDIT & SOFT DELETE ====================

  const actorStamp = useCallback(
    (overrideCompanyId?: string, overrideBranchId?: string) => {
      const actorName = (userProfile?.displayName || user?.displayName || user?.email || 'Utilizador').slice(0, 120);
      const resolvedCompanyId = overrideCompanyId || activeCompany.id;
      const resolvedBranchId =
        overrideBranchId !== undefined
          ? overrideBranchId
          : overrideCompanyId && overrideCompanyId !== activeCompany.id
            ? undefined
            : activeBranchId !== 'all'
              ? activeBranchId
              : undefined;
      return {
        companyId: resolvedCompanyId,
        ...(resolvedBranchId ? { branchId: resolvedBranchId } : {}),
        updatedBy: uid || '',
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      };
    },
    [userProfile, user, activeCompany.id, activeBranchId, uid]
  );

  const getAuthorizedCompanyRecords = useCallback(
    (companyId: string) => {
      const targetCompany = visibleCompanies.find((c) => c.id === companyId);
      if (!targetCompany) {
        return { parties: [], clients: [], vehicles: [], fleetCardAssignments: [] };
      }
      const matchesTarget = (item: { companyId?: string; deletedAt?: string }) =>
        !item.deletedAt &&
        (item.companyId === companyId ||
          (!item.companyId && targetCompany.country === 'PT' && companyId === primaryCompanyId));
      return {
        parties: rawParties.filter(matchesTarget),
        clients: rawClients.filter(matchesTarget),
        vehicles: rawVehicles.filter(matchesTarget),
        fleetCardAssignments: rawFleetCardAssignments.filter(matchesTarget),
      };
    },
    [visibleCompanies, primaryCompanyId, rawParties, rawClients, rawVehicles, rawFleetCardAssignments]
  );

  const softDeleteHelper = useCallback(
    async (colName: SoftDeleteCollection, id: string, label: string, prev?: Record<string, unknown>) => {
      if (!uid) return;
      const actorName = (userProfile?.displayName || user?.displayName || user?.email || 'Utilizador').slice(0, 120);
      const deletedAt = new Date().toISOString();
      try {
        await updateDoc(doc(db, colName, id), {
          deletedAt,
          deletedBy: uid,
          deletedByName: actorName,
          updatedBy: uid,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: COLLECTION_TO_MODULE[colName],
          recordId: id,
          recordLabel: label,
          action: 'soft_delete',
          before: prev,
          after: { deletedAt, deletedByName: actorName },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `${colName}/${id}`);
      }
    },
    [uid, userProfile, user, writeAuditLog]
  );

  const restoreRecord = useCallback(
    async (colName: SoftDeleteCollection, id: string) => {
      if (!uid) return;
      const actorName = (userProfile?.displayName || user?.displayName || user?.email || 'Utilizador').slice(0, 120);
      const summary = deletedRecords.find((r) => r.collection === colName && r.id === id);
      try {
        await updateDoc(doc(db, colName, id), {
          deletedAt: deleteField(),
          deletedBy: deleteField(),
          deletedByName: deleteField(),
          updatedBy: uid,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: COLLECTION_TO_MODULE[colName],
          recordId: id,
          recordLabel: summary?.label || id,
          action: 'restore',
          before: { deletedAt: summary?.deletedAt || '' },
          after: { restoredBy: actorName },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `${colName}/${id}`);
      }
    },
    [uid, userProfile, user, deletedRecords, writeAuditLog]
  );

  const permanentDeleteRecord = useCallback(
    async (colName: SoftDeleteCollection, id: string) => {
      if (!uid || !isAdmin) return;
      const summary = deletedRecords.find((r) => r.collection === colName && r.id === id);
      try {
        await deleteDoc(doc(db, colName, id));
        await writeAuditLog({
          module: COLLECTION_TO_MODULE[colName],
          recordId: id,
          recordLabel: summary?.label || id,
          action: 'permanent_delete',
          before: { label: summary?.label || id },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `${colName}/${id}`);
      }
    },
    [uid, isAdmin, deletedRecords, writeAuditLog]
  );

  const saveVehicle = useCallback(
    async (
      data: Omit<Vehicle, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      options?: { autoCreatePayable?: boolean; plateChangeReason?: string }
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('veh');
      const prev = existingId ? rawVehicles.find((v) => v.id === existingId) : undefined;
      const plateClean = data.plate.trim().toUpperCase().slice(0, 24);
      const plateCountryClean = normalizePlateCountry(data.plateCountry || activeCompany.country || 'PT');
      const vinClean = data.vin ? normalizeVin(data.vin).slice(0, 40) : undefined;

      // Enforce unique VIN across fleet + unique active plate per country
      const uniqueness = validateVehicleUniqueness({
        vehicles: rawVehicles,
        plate: plateClean,
        plateCountry: plateCountryClean,
        vin: vinClean,
        status: data.status,
        ignoreVehicleId: existingId,
      });
      if (!uniqueness.valid) {
        throw new Error(uniqueness.error || 'Matrícula ativa ou VIN duplicado.');
      }

      const stamp = actorStamp(data.companyId, data.branchId);
      const batch = writeBatch(db);
      const ref = doc(db, 'vehicles', id);

      // Permanent internal identifier (never changes after creation)
      const internalCode = (
        prev?.internalCode ||
        data.internalCode?.trim() ||
        `VTR-${String(rawVehicles.length + 1).padStart(4, '0')}`
      ).slice(0, 40);

      // Maintain complete plate history whenever plate/country changes
      const plateHistory = updatePlateHistory({
        existingHistory: prev?.plateHistory || data.plateHistory,
        previousPlate: prev?.plate,
        previousCountry: prev?.plateCountry,
        newPlate: plateClean,
        newCountry: plateCountryClean,
        firstRegistrationDate: data.firstRegistrationDate,
        portugalRegistrationDate: data.portugalRegistrationDate,
        changedBy: stamp.updatedByName,
        reason: options?.plateChangeReason,
      }).slice(-30);

      // Seed or preserve mileage history
      let mileageHistory: VehicleMileageReading[] = prev?.mileageHistory
        ? [...prev.mileageHistory]
        : data.mileageHistory
          ? [...data.mileageHistory]
          : [];
      let nextCurrentKm = Number(data.currentKm) || 0;
      let nextOffset = Number(prev?.odometerOffsetKm ?? data.odometerOffsetKm ?? 0) || 0;

      if (!prev && mileageHistory.length === 0) {
        const initKm = Number(data.initialKm ?? data.currentKm ?? 0) || 0;
        mileageHistory = [
          {
            id: generateId('km'),
            km: initKm,
            dateTime: data.acquisitionDate ? `${data.acquisitionDate}T09:00:00.000Z` : new Date().toISOString(),
            source: data.acquisitionDate || (data.purchasePrice && data.purchasePrice > 0) ? 'purchase' : 'manual',
            recordedBy: stamp.updatedByName,
            recordedByUid: uid,
            notes: 'Quilometragem inicial na ficha da viatura',
            reviewStatus: 'valid',
          },
        ];
        if (nextCurrentKm > initKm) {
          mileageHistory.push({
            id: generateId('km'),
            km: nextCurrentKm,
            dateTime: new Date().toISOString(),
            source: 'manual',
            recordedBy: stamp.updatedByName,
            recordedByUid: uid,
            notes: 'Quilometragem atual registada na criação',
            reviewStatus: 'valid',
          });
        }
      } else if (prev && nextCurrentKm !== prev.currentKm) {
        const appended = recordVehicleMileageReading({
          vehicle: {
            currentKm: prev.currentKm,
            initialKm: prev.initialKm,
            odometerOffsetKm: prev.odometerOffsetKm,
            mileageHistory,
          },
          km: nextCurrentKm,
          source: 'manual',
          recordedBy: stamp.updatedByName,
          recordedByUid: uid,
          notes: 'Atualização direta na ficha da viatura',
          idGenerator: () => generateId('km'),
        });
        mileageHistory = appended.nextHistory;
        nextCurrentKm = appended.nextCurrentKm;
        nextOffset = appended.nextOdometerOffsetKm;
      }

      // Protect financial fields if user lacks vehicles:view_financials on edit
      const finSource: Partial<Vehicle> = canViewVehicleFinancials ? data : prev || {};
      const purchaseBase = Number(finSource.purchasePrice) || 0;
      const purchaseVatRate = Number(finSource.purchaseVatRate) || 0;
      const purchaseVatAmount =
        finSource.purchaseVatAmount !== undefined
          ? Number(finSource.purchaseVatAmount) || 0
          : Number(((purchaseBase * purchaseVatRate) / 100).toFixed(2));
      const purchaseTotalAmount =
        finSource.purchaseTotalAmount !== undefined && Number(finSource.purchaseTotalAmount) > 0
          ? Number(finSource.purchaseTotalAmount)
          : Number((purchaseBase + purchaseVatAmount).toFixed(2));
      const purchasePaidAmount =
        finSource.purchasePaidAmount !== undefined
          ? Number(finSource.purchasePaidAmount) || 0
          : finSource.purchasePaymentStatus === 'paid'
            ? purchaseTotalAmount
            : 0;
      const pendingPurchaseBalance = Math.max(0, Number((purchaseTotalAmount - purchasePaidAmount).toFixed(2)));

      let linkedPayableTransactionId = finSource.linkedPayableTransactionId || prev?.linkedPayableTransactionId;

      // Auto-link or create Accounts Payable entry when there is pending purchase balance
      if (
        canViewVehicleFinancials &&
        options?.autoCreatePayable &&
        pendingPurchaseBalance > 0 &&
        !linkedPayableTransactionId
      ) {
        const txId = generateId('tx');
        linkedPayableTransactionId = txId;
        const txDate = finSource.acquisitionDate || new Date().toISOString().slice(0, 10);
        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: (finSource.purchaseInvoiceRef || `COMP-${plateClean}`).slice(0, 50),
            type: 'expense',
            category: 'vehicle_purchase',
            description: `Aquisição de viatura ${plateClean} (${data.brand.trim()} ${data.model.trim()})${finSource.purchaseInvoiceRef ? ` · Doc ${finSource.purchaseInvoiceRef}` : ''}`.slice(0, 240),
            amount: pendingPurchaseBalance,
            netAmount: purchaseBase,
            vatAmount: purchaseVatAmount,
            vatRate: purchaseVatRate,
            date: txDate,
            competenceDate: txDate,
            dueDate: txDate,
            status: 'pending',
            paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
            vehicleId: id,
            vehiclePlate: plateClean,
            supplierName: finSource.supplier?.trim().slice(0, 120),
            operationType: 'vehicle_purchase',
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }

      const resolvedOwnerType = data.ownerType || prev?.ownerType || 'group_company';
      const resolvedOwnerCompanyId =
        resolvedOwnerType === 'group_company'
          ? (data.ownerCompanyId || prev?.ownerCompanyId || activeCompany.id).slice(0, 128)
          : undefined;
      const matchedOwnerCompany = resolvedOwnerCompanyId
        ? visibleCompanies.find((c) => c.id === resolvedOwnerCompanyId) || activeCompany
        : undefined;
      const resolvedOwnerName = (
        data.ownerCompanyName?.trim() ||
        prev?.ownerCompanyName ||
        matchedOwnerCompany?.companyName ||
        matchedOwnerCompany?.tradeName ||
        activeCompany.companyName ||
        activeCompany.tradeName ||
        ''
      ).slice(0, 160);
      const resolvedOwnerNif = (
        data.ownerCompanyNif?.trim() ||
        prev?.ownerCompanyNif ||
        matchedOwnerCompany?.taxId ||
        ''
      ).slice(0, 32);

      try {
        // Strip Firestore metadata and legacy stray keys so update/create always satisfies firestore.rules hasOnly()
        const {
          id: _omitId,
          ownerId: _omitOwnerId,
          createdAt: _omitCreatedAt,
          updatedAt: _omitUpdatedAt,
          deletedAt: _omitDeletedAt,
          deletedBy: _omitDeletedBy,
          deletedByName: _omitDeletedByName,
          insuranceCompany: _omitLegacyInsCo,
          insurancePolicy: _omitLegacyInsPol,
          ...safeVehicleData
        } = data as Vehicle & { insuranceCompany?: string; insurancePolicy?: string };

        const rawVehicleFields: Record<string, unknown> = {
          ...safeVehicleData,
          ownerType: resolvedOwnerType,
          ownerCompanyId: resolvedOwnerCompanyId ?? null,
          ownerCompanyName: resolvedOwnerName || null,
          ownerCompanyNif: resolvedOwnerNif || null,
          custodyStatus: data.custodyStatus || prev?.custodyStatus || 'own',
          loanedToCompanyId: data.loanedToCompanyId?.slice(0, 128) ?? null,
          loanedToCompanyName: data.loanedToCompanyName?.slice(0, 160) ?? null,
          loanStartDate: data.loanStartDate?.slice(0, 32) ?? null,
          loanExpectedReturnDate: data.loanExpectedReturnDate?.slice(0, 32) ?? null,
          loanReason: data.loanReason?.slice(0, 300) ?? null,
          interCompanyTransfers: (data.interCompanyTransfers || prev?.interCompanyTransfers)?.slice(-40),
          internalCode,
          plate: plateClean,
          plateCountry: plateCountryClean,
          plateHistory,
          firstRegistrationDate: data.firstRegistrationDate?.trim().slice(0, 32) ?? null,
          portugalRegistrationDate: data.portugalRegistrationDate?.trim().slice(0, 32) ?? null,
          brand: data.brand.trim().slice(0, 80),
          model: data.model.trim().slice(0, 100),
          version: data.version?.trim().slice(0, 120) ?? null,
          color: data.color?.trim().slice(0, 60) ?? null,
          bodyType: data.bodyType ?? null,
          vin: vinClean ?? null,
          category: data.category?.trim().slice(0, 80) ?? null,
          hybridCombustionFuel:
            data.fuelType === 'hybrid' || data.fuelType === 'plugin_hybrid'
              ? data.hybridCombustionFuel || 'petrol'
              : null,
          engineDisplacement: data.engineDisplacement?.trim().slice(0, 32) ?? null,
          doors: data.doors !== undefined ? Number(data.doors) : null,
          authorizedUses: data.authorizedUses ? data.authorizedUses.slice(0, 10) : undefined,
          currentKm: nextCurrentKm,
          initialKm: data.initialKm !== undefined ? Number(data.initialKm) : prev?.initialKm,
          odometerOffsetKm: nextOffset > 0 ? nextOffset : null,
          mileageHistory: mileageHistory.slice(-200),
          supplierPartyId: finSource.supplierPartyId?.slice(0, 128) ?? null,
          supplier: finSource.supplier?.trim().slice(0, 120) ?? null,
          acquisitionDate: finSource.acquisitionDate?.trim().slice(0, 32) ?? null,
          purchasePrice: finSource.purchasePrice !== undefined ? purchaseBase : null,
          purchaseCurrency: finSource.purchaseCurrency?.slice(0, 10) || (purchaseBase > 0 ? activeCompany.currency || 'EUR' : null),
          purchaseVatRate: finSource.purchaseVatRate !== undefined ? purchaseVatRate : null,
          purchaseVatAmount: purchaseBase > 0 || purchaseVatAmount > 0 ? purchaseVatAmount : null,
          purchaseTotalAmount: purchaseTotalAmount > 0 ? purchaseTotalAmount : null,
          purchaseInvoiceRef: finSource.purchaseInvoiceRef?.trim().slice(0, 80) ?? null,
          purchaseAttachmentId: finSource.purchaseAttachmentId?.slice(0, 128) ?? null,
          purchasePaymentMethod: finSource.purchasePaymentMethod?.slice(0, 40) ?? null,
          purchasePaymentStatus: finSource.purchasePaymentStatus ?? null,
          purchasePaidAmount: finSource.purchasePaidAmount !== undefined ? purchasePaidAmount : null,
          purchaseInstallmentsCount: finSource.purchaseInstallmentsCount !== undefined ? Number(finSource.purchaseInstallmentsCount) : null,
          linkedPayableTransactionId: linkedPayableTransactionId ?? null,
          purchaseExpenses: finSource.purchaseExpenses ? finSource.purchaseExpenses.slice(0, 40) : undefined,
          accountingClassification: finSource.accountingClassification || prev?.accountingClassification || 'fixed_asset_tangible',
          marketValue: finSource.marketValue ?? null,
          salePrice: finSource.salePrice ?? null,
          financingEntity: finSource.financingEntity?.trim().slice(0, 120) ?? null,
          financingContractRef: finSource.financingContractRef?.trim().slice(0, 80) ?? null,
          financingBalance: finSource.financingBalance ?? null,
          monthlyInstallment: finSource.monthlyInstallment ?? null,
          depreciationAnnualPct: finSource.depreciationAnnualPct ?? null,
          insuranceProvider: data.insuranceProvider?.trim().slice(0, 120) ?? null,
          insurancePolicyNumber: data.insurancePolicyNumber?.trim().slice(0, 80) ?? null,
          duaReference: data.duaReference?.trim().slice(0, 80) ?? null,
          duaExpiry: data.duaExpiry?.trim().slice(0, 32) ?? null,
          tvdeLicenseNumber: data.tvdeLicenseNumber?.trim().slice(0, 80) ?? null,
          tvdeLicenseExpiry: data.tvdeLicenseExpiry?.trim().slice(0, 32) ?? null,
          tiresSpec: data.tiresSpec?.trim().slice(0, 80) ?? null,
          tiresCondition: data.tiresCondition?.trim().slice(0, 80) ?? null,
          keysNotes: data.keysNotes?.trim().slice(0, 240) ?? null,
          media: data.media ? data.media.slice(0, 12) : undefined,
          equipment: data.equipment ? data.equipment.slice(0, 30) : undefined,
          notes: data.notes?.trim().slice(0, 1500) ?? null,
          ...stamp,
        };
        let existingSnap = null;
        if (existingId) {
          try {
            existingSnap = await getDocFromServer(ref);
          } catch {
            existingSnap = await getDoc(ref);
          }
        }
        const existingRaw = existingSnap?.exists()
          ? (existingSnap.data() as Record<string, unknown>)
          : undefined;
        let auditAfter: Record<string, unknown>;
        if (existingRaw) {
          const { patch, sanitizedPreview } = buildVehicleUpdatePatch({
            existingRaw,
            mergedFields: rawVehicleFields,
            fallbackUid: uid,
          });
          batch.update(ref, patch);
          auditAfter = sanitizedPreview;
        } else {
          const sanitizedVehicleDoc = sanitizeVehicleDocForFirestore({
            mergedFields: rawVehicleFields,
            fallbackUid: uid,
          });
          batch.set(ref, sanitizedVehicleDoc);
          auditAfter = sanitizedVehicleDoc;
        }
        await batch.commit();
        await writeAuditLog({
          module: 'vehicles',
          recordId: id,
          recordLabel: `${internalCode} · ${plateClean} — ${data.brand} ${data.model}`,
          action: existingId ? 'update' : 'create',
          details:
            prev && normalizePlate(prev.plate) !== normalizePlate(plateClean)
              ? `Alteração de matrícula: ${prev.plate} → ${plateClean}`
              : undefined,
          before: prev as unknown as Record<string, unknown> | undefined,
          after: auditAfter,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `vehicles/${id}`);
        return id;
      }
    },
    [uid, rawVehicles, activeCompany, canViewVehicleFinancials, actorStamp, writeAuditLog]
  );

  const recordVehicleMileage = useCallback(
    async (
      vehicleId: string,
      params: {
        km: number;
        source: VehicleMileageSource;
        dateTime?: string;
        referenceId?: string;
        referenceLabel?: string;
        notes?: string;
        justification?: string;
        previousOdometerFinalKm?: number;
        newOdometerStartKm?: number;
      }
    ) => {
      if (!uid) throw new Error('Sessão inválida.');
      const veh = rawVehicles.find((v) => v.id === vehicleId);
      if (!veh) throw new Error('Viatura não encontrada.');
      const stamp = actorStamp();

      const res = recordVehicleMileageReading({
        vehicle: veh,
        km: params.km,
        source: params.source,
        recordedBy: stamp.updatedByName,
        recordedByUid: uid,
        dateTime: params.dateTime,
        referenceId: params.referenceId,
        referenceLabel: params.referenceLabel,
        notes: params.notes,
        justification: params.justification,
        previousOdometerFinalKm: params.previousOdometerFinalKm,
        newOdometerStartKm: params.newOdometerStartKm,
        idGenerator: () => generateId('km'),
      });

      const patch = cleanUndefined({
        currentKm: res.nextCurrentKm,
        odometerOffsetKm: res.nextOdometerOffsetKm > 0 ? res.nextOdometerOffsetKm : undefined,
        mileageHistory: res.nextHistory,
        ...stamp,
      });

      const batch = writeBatch(db);
      batch.update(doc(db, 'vehicles', vehicleId), patch);
      const isCartrack = params.source === 'cartrack';
      attachAuditToBatch(batch, {
        module: 'vehicles',
        recordId: vehicleId,
        recordLabel: `${veh.plate} — Leitura ${params.km.toLocaleString('pt-PT')} km (${isCartrack ? 'Cartrack' : params.source})`,
        action: 'update',
        origin: isCartrack ? 'integration' : 'user',
        integrationName: isCartrack ? 'Cartrack' : undefined,
        triggeredByUid: isCartrack ? uid : undefined,
        triggeredByName: isCartrack ? stamp.updatedByName : undefined,
        vehiclePlate: veh.plate,
        reason: params.justification,
        before: { currentKm: veh.currentKm },
        after: { currentKm: res.nextCurrentKm },
        details:
          res.warningMessage ||
          params.justification ||
          `Origem: ${isCartrack ? `Integração Cartrack (iniciada por ${stamp.updatedByName})` : params.source} · Km: ${veh.currentKm} → ${res.nextCurrentKm}`,
      });
      await batch.commit();

      return {
        reading: res.reading,
        discrepancyDetected: res.discrepancyDetected,
        warningMessage: res.warningMessage,
      };
    },
    [uid, rawVehicles, actorStamp, attachAuditToBatch]
  );

  const resolveVehicleMileageDiscrepancy = useCallback(
    async (
      vehicleId: string,
      readingId: string,
      justification: string,
      applyKmToVehicle = false
    ) => {
      if (!uid) return;
      if (!justification.trim()) {
        throw new Error('Indique uma justificação para resolver a divergência de quilometragem.');
      }
      const veh = rawVehicles.find((v) => v.id === vehicleId);
      if (!veh) return;
      const stamp = actorStamp();
      const target = (veh.mileageHistory || []).find((r) => r.id === readingId);
      if (!target) return;

      const updatedHistory = (veh.mileageHistory || []).map((r) =>
        r.id === readingId
          ? {
              ...r,
              reviewStatus: 'resolved' as const,
              justification: `${justification.trim()} (Validado por ${stamp.updatedByName})`,
            }
          : r
      );

      const patch: Record<string, unknown> = {
        mileageHistory: updatedHistory,
        ...stamp,
      };
      if (applyKmToVehicle) {
        patch.currentKm = target.km;
      }

      await updateDoc(doc(db, 'vehicles', vehicleId), patch);
      await writeAuditLog({
        module: 'vehicles',
        recordId: vehicleId,
        recordLabel: `${veh.plate} — Divergência KM resolvida (${target.km} km)`,
        action: 'approve',
        details: justification.trim(),
      });
    },
    [uid, rawVehicles, actorStamp, writeAuditLog]
  );

  const saveVehicleAttachment = useCallback(
    async (params: {
      vehicleId: string;
      category: VehiclePrivateAttachment['category'];
      title: string;
      fileName: string;
      mimeType: string;
      dataUrl: string;
      isFinancialSensitive?: boolean;
    }): Promise<VehiclePrivateAttachment> => {
      if (!uid) throw new Error('Sessão inválida.');
      const isFin =
        params.isFinancialSensitive ??
        (params.category === 'purchase_invoice' || params.category === 'purchase_expense');
      if (isFin && !canViewVehicleFinancials) {
        throw new Error('Sem permissão financeira para anexar comprovativos de compra da viatura.');
      }
      if (!canViewVehicleAttachments) {
        throw new Error('Sem permissão para gerir documentos e anexos da viatura.');
      }
      const stamp = actorStamp();
      const attId = generateId('vatt');
      const nowIso = new Date().toISOString();
      const docPayload = cleanUndefined({
        vehicleId: params.vehicleId,
        category: params.category,
        title: params.title.trim().slice(0, 160),
        fileName: params.fileName.trim().slice(0, 180),
        mimeType: params.mimeType.slice(0, 80),
        dataUrl: params.dataUrl.slice(0, 740000),
        isFinancialSensitive: isFin,
        uploadedBy: stamp.updatedByName,
        uploadedByUid: uid,
        uploadedAt: nowIso,
        ...stamp,
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'vehicle_attachments', attId), {
        ...docPayload,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });

      // Automatically link shortcut field on Vehicle
      const fieldByCategory: Partial<Record<VehiclePrivateAttachment['category'], string>> = {
        purchase_invoice: 'purchaseAttachmentId',
        dua: 'duaAttachmentId',
        insurance: 'insuranceAttachmentId',
        ipo: 'inspectionAttachmentId',
        iuc: 'iucAttachmentId',
        tvde: 'tvdeAttachmentId',
      };
      const linkField = fieldByCategory[params.category];
      if (linkField) {
        batch.update(doc(db, 'vehicles', params.vehicleId), {
          [linkField]: attId,
          ...stamp,
        });
      }

      await batch.commit();
      await writeAuditLog({
        module: 'vehicles',
        recordId: params.vehicleId,
        recordLabel: `Anexo (${params.category}): ${params.title}`,
        action: 'create',
        details: `Ficheiro ${params.fileName} carregado por ${stamp.updatedByName}`,
      });

      return {
        id: attId,
        vehicleId: params.vehicleId,
        category: params.category,
        title: params.title,
        fileName: params.fileName,
        mimeType: params.mimeType,
        dataUrl: params.dataUrl,
        isFinancialSensitive: isFin,
        uploadedBy: stamp.updatedByName,
        uploadedByUid: uid,
        uploadedAt: nowIso,
        ownerId: uid,
      };
    },
    [uid, canViewVehicleFinancials, canViewVehicleAttachments, actorStamp, activeCompany.id, writeAuditLog]
  );

  const openVehicleAttachmentSecure = useCallback(
    async (vehicleId: string, attachmentId: string): Promise<VehiclePrivateAttachment> => {
      if (!uid) throw new Error('Sessão inválida.');
      const existingMeta = rawVehicleAttachments.find((a) => a.id === attachmentId);
      const isFin = Boolean(
        existingMeta?.isFinancialSensitive ||
          existingMeta?.category === 'purchase_invoice' ||
          existingMeta?.category === 'purchase_expense'
      );

      if (isFin && !canViewVehicleFinancials) {
        throw new Error('Acesso negado (403): não tem permissão para consultar comprovativos financeiros da viatura.');
      }
      if (!canViewVehicleAttachments) {
        throw new Error('Acesso negado (403): não tem permissão para abrir anexos da viatura.');
      }

      // Server-side RBAC enforcement check
      const token = await getIdToken();
      if (token) {
        const resp = await fetch('/api/vehicles/attachments/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            vehicleId,
            attachmentId,
            isFinancialSensitive: isFin,
            roleId: currentRole.id,
            customRoles,
            active: !isBlocked,
          }),
        });
        if (!resp.ok) {
          const errJson = (await resp.json().catch(() => ({}))) as { reason?: string; error?: string };
          throw new Error(
            errJson.reason || errJson.error || `Acesso bloqueado pelo servidor (HTTP ${resp.status}).`
          );
        }
      }

      const snap = await getDoc(doc(db, 'vehicle_attachments', attachmentId));
      if (!snap.exists()) {
        throw new Error('Anexo da viatura não encontrado.');
      }
      const att = { id: snap.id, ...(snap.data() as Omit<VehiclePrivateAttachment, 'id'>) };
      if (att.isFinancialSensitive && !canViewVehicleFinancials) {
        throw new Error('Acesso negado (403): anexo financeiro restrito.');
      }

      await writeAuditLog({
        module: 'vehicles',
        recordId: vehicleId,
        recordLabel: `Consulta de anexo: ${att.title}`,
        action: 'export',
        details: `Anexo ${att.fileName} (${att.category}) consultado por ${actorStamp().updatedByName}`,
      });
      return att;
    },
    [
      uid,
      rawVehicleAttachments,
      canViewVehicleFinancials,
      canViewVehicleAttachments,
      getIdToken,
      currentRole.id,
      customRoles,
      isBlocked,
      actorStamp,
      writeAuditLog,
    ]
  );

  const deleteVehicle = useCallback(
    async (id: string) => {
      const prev = rawVehicles.find((v) => v.id === id);
      await softDeleteHelper(
        'vehicles',
        id,
        prev ? `${prev.plate} — ${prev.brand} ${prev.model}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawVehicles, softDeleteHelper]
  );

  // ==================== UNIFIED PESSOAS E EMPRESAS (CADASTRO ÚNICO) ====================
  const checkDriverDocumentsForHandover = useCallback(
    (
      clientOrDriverOrPartyId: string,
      options?: {
        operation?: 'reservation' | 'delivery' | 'driver_assignment';
        operationDate?: string;
        rentalEndDate?: string;
        driverWillDrive?: boolean;
        requiredCategory?: string;
      }
    ): ReturnType<typeof checkDriverHandoverEligibility> => {
      const party = parties.find(
        (p) =>
          p.id === clientOrDriverOrPartyId ||
          p.linkedClientId === clientOrDriverOrPartyId ||
          p.linkedSupplierId === clientOrDriverOrPartyId
      );
      const clientFallback = clients.find((c) => c.id === clientOrDriverOrPartyId);
      const fallbackParty: Party | null =
        party ||
        (clientFallback
          ? {
              id: `legacy_cli_${clientFallback.id}`,
              entityType: clientFallback.entityKind === 'company' ? 'company' : 'individual',
              profiles:
                clientFallback.type === 'both'
                  ? ['client', 'driver']
                  : clientFallback.type === 'driver'
                    ? ['driver']
                    : ['client'],
              status: clientFallback.status === 'blocked' ? 'blocked' : 'active',
              name: clientFallback.name,
              taxId: clientFallback.nif || clientFallback.cpfCnpj || '',
              address: {
                street: clientFallback.address || '',
                number: clientFallback.streetNumber,
                complement: clientFallback.addressComplement,
                postalCode: clientFallback.postalCode || '',
                city: clientFallback.city || '',
                country: clientFallback.country || activeCompany.country || 'PT',
              },
              idDocument: clientFallback.idDocument
                ? {
                    docType: (clientFallback.idDocument.docType as 'CC' | 'Passaporte' | 'Título de Residência' | 'BI' | 'Outro') || 'CC',
                    number: clientFallback.idDocument.number || '',
                    issuingCountry: clientFallback.idDocument.issuingCountry || 'PT',
                    issueDate: clientFallback.idDocument.issueDate,
                    expiryDate: clientFallback.idDocument.expiryDate,
                    noExpiry: (clientFallback.idDocument as { noExpiry?: boolean }).noExpiry,
                  }
                : undefined,
              drivingLicense: clientFallback.drivingLicense
                ? {
                    number: clientFallback.drivingLicense.number || clientFallback.licenseNumber || '',
                    issuingCountry: clientFallback.drivingLicense.issuingCountry || 'PT',
                    issueDate: clientFallback.drivingLicense.issueDate,
                    expiryDate: clientFallback.drivingLicense.expiryDate || clientFallback.licenseExpiry,
                    categories: ['B'],
                    categoriesDetailed: [
                      {
                        category: 'B',
                        expiryDate: clientFallback.drivingLicense.expiryDate || clientFallback.licenseExpiry || undefined,
                      },
                    ],
                  }
                : clientFallback.licenseNumber || clientFallback.licenseExpiry
                  ? {
                      number: clientFallback.licenseNumber || '',
                      issuingCountry: 'PT',
                      expiryDate: clientFallback.licenseExpiry || '',
                      categories: ['B'],
                      categoriesDetailed: [{ category: 'B', expiryDate: clientFallback.licenseExpiry || undefined }],
                    }
                  : undefined,
              ownerId: clientFallback.ownerId,
            }
          : null);

      return checkDriverHandoverEligibility({
        party: fallbackParty,
        operation: options?.operation || 'delivery',
        operationDate: options?.operationDate || new Date().toISOString().slice(0, 10),
        rentalEndDate: options?.rentalEndDate,
        driverWillDrive: options?.driverWillDrive ?? true,
        requiredCategory: options?.requiredCategory || 'B',
        alertDays: activeCompany.documentAlertDays,
      });
    },
    [parties, clients, activeCompany.country, activeCompany.documentAlertDays]
  );

  const saveParty = useCallback(
    async (
      data: Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const isEditingExisting = Boolean(existingId && !existingId.startsWith('legacy_'));
      const permNeeded: PermissionKey = isEditingExisting ? 'edit' : 'create';
      if (!hasPermission('parties', permNeeded) && !hasPermission('parties', 'edit')) {
        throw new Error('Sem permissão para criar ou editar fichas em Pessoas e Empresas.');
      }

      const entityType = data.entityType === 'company' ? 'company' : 'individual';
      const cleanedProfiles = Array.from(
        new Set(
          (data.profiles || []).filter((p): p is PartyProfileType =>
            entityType === 'company' ? p === 'client' || p === 'supplier' : ['client', 'supplier', 'driver'].includes(p)
          )
        )
      );
      if (cleanedProfiles.length === 0) {
        throw new Error('Selecione pelo menos um perfil ativo (Cliente, Fornecedor ou Motorista).');
      }

      const country = normalizeCountryCode(data.address?.country || activeCompany.country || 'PT');
      const normalizedTax = normalizeTaxId(data.taxId || '');
      if (normalizedTax) {
        const taxCheck = validateTaxId(normalizedTax, country, entityType);
        if (!taxCheck.valid) {
          throw new Error(taxCheck.reason || 'NIF/NIPC inválido.');
        }
      }
      if (data.address?.postalCode && data.address.postalCode.trim()) {
        const postalCheck = validatePostalCode(data.address.postalCode, country);
        if (!postalCheck.valid) {
          throw new Error(postalCheck.reason || 'Código postal inválido.');
        }
      }

      const existingPersisted =
        existingId && !existingId.startsWith('legacy_')
          ? rawParties.find((p) => p.id === existingId)
          : undefined;
      const virtualMatch =
        existingId && existingId.startsWith('legacy_')
          ? parties.find((p) => p.id === existingId)
          : undefined;

      const id = existingPersisted ? existingPersisted.id : generateId('pty');
      const stamp = actorStamp(data.companyId, data.branchId);
      const batch = writeBatch(db);

      const formattedAddress = formatStructuredAddress({
        street: data.address?.street || '',
        number: data.address?.number,
        complement: data.address?.complement,
        postalCode: data.address?.postalCode,
        city: data.address?.city,
        country,
      });

      const autoPartyCode = (
        data.partyCode?.trim() ||
        existingPersisted?.partyCode ||
        virtualMatch?.partyCode ||
        `ENT-${String(parties.length + 1).padStart(4, '0')}`
      ).slice(0, 40);

      let linkedClientId =
        data.linkedClientId || existingPersisted?.linkedClientId || virtualMatch?.linkedClientId;
      let linkedSupplierId =
        data.linkedSupplierId || existingPersisted?.linkedSupplierId || virtualMatch?.linkedSupplierId;

      const needsClientDoc = cleanedProfiles.includes('client') || cleanedProfiles.includes('driver');
      const needsSupplierDoc = cleanedProfiles.includes('supplier');

      // Sync linked Client/Driver record preserving ID, contracts, and financial history
      if (needsClientDoc) {
        const existingCli = linkedClientId
          ? rawClients.find((c) => c.id === linkedClientId)
          : undefined;
        const cliId = existingCli?.id || linkedClientId || generateId('cli');
        linkedClientId = cliId;

        const clientType: Client['type'] =
          cleanedProfiles.includes('client') && cleanedProfiles.includes('driver')
            ? 'both'
            : cleanedProfiles.includes('driver')
              ? 'driver'
              : 'client';

        const licenseCatStr = data.drivingLicense?.categories?.length
          ? buildCategoriesString(data.drivingLicense.categories)
          : data.drivingLicense?.categoriesLegacy || '';

        const syncedClientPayload = cleanUndefined({
          clientCode:
            existingCli?.clientCode ||
            getNextClientCode(clientType === 'driver'),
          partyId: id,
          entityKind: entityType === 'company' ? ('company' as const) : ('individual' as const),
          type: clientType,
          name: data.name.trim().slice(0, 160),
          nif: normalizedTax.slice(0, 30),
          nationality: data.nationality?.trim().slice(0, 80),
          birthDate: data.birthDate?.trim().slice(0, 32),
          email: (data.email || '').trim().slice(0, 160),
          phone: (data.phone || '').trim().slice(0, 40),
          whatsapp: data.whatsapp?.trim().slice(0, 40),
          address: formattedAddress.slice(0, 260),
          streetNumber: data.address?.number?.trim().slice(0, 24),
          addressComplement: data.address?.complement?.trim().slice(0, 120),
          postalCode: data.address?.postalCode?.trim().slice(0, 24),
          city: data.address?.city?.trim().slice(0, 100),
          country,
          primaryContactName: data.primaryContactName?.trim().slice(0, 120),
          companyLabel: data.employerCompanyName?.trim().slice(0, 140),
          iban: data.iban?.trim().toUpperCase().slice(0, 64),
          licenseNumber: data.drivingLicense?.number?.trim().slice(0, 60),
          licenseExpiry: data.drivingLicense?.expiryDate?.trim().slice(0, 32),
          idDocument:
            entityType === 'individual' && data.idDocument
              ? cleanUndefined({
                  docType: data.idDocument.docType,
                  number: data.idDocument.number?.trim().slice(0, 60),
                  issueDate: data.idDocument.issueDate?.trim().slice(0, 32),
                  expiryDate: data.idDocument.noExpiry ? '' : data.idDocument.expiryDate?.trim().slice(0, 32),
                  issuingEntity: data.idDocument.issuingEntity?.trim().slice(0, 120),
                })
              : undefined,
          drivingLicense:
            entityType === 'individual' && data.drivingLicense
              ? cleanUndefined({
                  number: data.drivingLicense.number?.trim().slice(0, 60),
                  categories: licenseCatStr.slice(0, 60),
                  issueDate: data.drivingLicense.issueDate?.trim().slice(0, 32),
                  expiryDate: data.drivingLicense.expiryDate?.trim().slice(0, 32),
                  issuingCountry: data.drivingLicense.issuingCountry?.trim().slice(0, 40),
                })
              : undefined,
          tvdeProfile: data.driverProfile || existingCli?.tvdeProfile,
          status:
            data.status === 'blocked'
              ? ('blocked' as const)
              : data.status === 'archived'
                ? ('inactive' as const)
                : ('active' as const),
          notes: data.notes?.trim().slice(0, 1500),
          ...stamp,
        });

        if (existingCli) {
          batch.update(doc(db, 'clients', cliId), syncedClientPayload);
        } else {
          batch.set(doc(db, 'clients', cliId), {
            ...syncedClientPayload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
      }

      // Sync linked Supplier record preserving ID, purchase orders, supplier invoices, and payables
      if (needsSupplierDoc) {
        const existingSup = linkedSupplierId
          ? rawSuppliers.find((s) => s.id === linkedSupplierId)
          : undefined;
        const supId = existingSup?.id || linkedSupplierId || generateId('sup');
        linkedSupplierId = supId;

        const syncedSupplierPayload = cleanUndefined({
          code: existingSup?.code || `FOR-${String(suppliers.length + 1).padStart(4, '0')}`,
          partyId: id,
          name: data.name.trim().slice(0, 160),
          nif: normalizedTax.slice(0, 36),
          address: formattedAddress.slice(0, 260),
          streetNumber: data.address?.number?.trim().slice(0, 24),
          addressComplement: data.address?.complement?.trim().slice(0, 120),
          postalCode: data.address?.postalCode?.trim().slice(0, 24),
          city: data.address?.city?.trim().slice(0, 100),
          country,
          contactPerson: (data.primaryContactName || existingSup?.contactPerson || '').trim().slice(0, 120),
          phone: (data.phone || '').trim().slice(0, 40),
          email: (data.email || '').trim().slice(0, 160),
          iban: data.iban?.trim().toUpperCase().slice(0, 64),
          paymentTerms: (data.supplierProfile?.paymentTerms || existingSup?.paymentTerms || '30 dias').slice(0, 80),
          category: data.supplierProfile?.category || existingSup?.category || 'services',
          rating: data.supplierProfile?.rating ?? existingSup?.rating ?? 4,
          active: data.status === 'active',
          notes: data.notes?.trim().slice(0, 1500),
          ...stamp,
        });

        if (existingSup) {
          batch.update(doc(db, 'suppliers', supId), syncedSupplierPayload);
        } else {
          batch.set(doc(db, 'suppliers', supId), {
            ...syncedSupplierPayload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
      }

      const partyPayload = cleanUndefined({
        partyCode: autoPartyCode,
        entityType,
        profiles: cleanedProfiles,
        status: data.status || 'active',
        name: data.name.trim().slice(0, 160),
        taxId: normalizedTax.slice(0, 36),
        address: cleanUndefined({
          street: (data.address?.street || '').trim().slice(0, 200),
          number: data.address?.number?.trim().slice(0, 24),
          complement: data.address?.complement?.trim().slice(0, 120),
          postalCode: data.address?.postalCode?.trim().slice(0, 24),
          city: data.address?.city?.trim().slice(0, 100),
          country,
        }),
        phone: data.phone?.trim().slice(0, 40),
        whatsapp: data.whatsapp?.trim().slice(0, 40),
        email: data.email?.trim().slice(0, 160),
        primaryContactName: data.primaryContactName?.trim().slice(0, 120),
        nationality: data.nationality?.trim().slice(0, 80),
        birthDate: data.birthDate?.trim().slice(0, 32),
        iban: data.iban?.trim().toUpperCase().slice(0, 64),
        employerCompanyPartyId:
          entityType === 'individual' ? data.employerCompanyPartyId?.slice(0, 80) : undefined,
        employerCompanyName:
          entityType === 'individual' ? data.employerCompanyName?.trim().slice(0, 160) : undefined,
        idDocument: entityType === 'individual' ? data.idDocument : undefined,
        drivingLicense: entityType === 'individual' ? data.drivingLicense : undefined,
        supplierProfile: needsSupplierDoc ? data.supplierProfile : undefined,
        driverProfile: cleanedProfiles.includes('driver') ? data.driverProfile : undefined,
        linkedClientId,
        linkedSupplierId,
        notes: data.notes?.trim().slice(0, 1800),
        ...stamp,
      });

      try {
        if (existingPersisted) {
          batch.update(doc(db, 'parties', id), partyPayload);
        } else {
          batch.set(doc(db, 'parties', id), {
            ...partyPayload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'parties',
          recordId: id,
          recordLabel: `${autoPartyCode} — ${data.name.trim()}`,
          action: existingPersisted ? 'update' : 'create',
          before: (existingPersisted || virtualMatch) as unknown as Record<string, unknown> | undefined,
          after: partyPayload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingPersisted ? OperationType.UPDATE : OperationType.CREATE, `parties/${id}`);
        return id;
      }
    },
    [
      uid,
      hasPermission,
      activeCompany.country,
      rawParties,
      parties,
      rawClients,
      rawSuppliers,
      suppliers.length,
      getNextClientCode,
      actorStamp,
      writeAuditLog,
    ]
  );

  const addProfileToExistingParty = useCallback(
    async (
      partyId: string,
      profile: PartyProfileType,
      extraData?: Partial<Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
    ): Promise<string> => {
      const target = parties.find((p) => p.id === partyId);
      if (!target) {
        throw new Error('Ficha existente não encontrada.');
      }
      if (target.entityType === 'company' && profile === 'driver') {
        throw new Error(
          'Empresas não podem ter o perfil Motorista diretamente. Associe motoristas individuais a esta empresa.'
        );
      }
      const nextProfiles = Array.from(new Set([...target.profiles, profile]));
      const { id: _ignore, ownerId: _owner, createdAt: _c, updatedAt: _u, ...rest } = target;
      return saveParty(
        {
          ...rest,
          ...extraData,
          profiles: nextProfiles,
          address: {
            ...target.address,
            ...(extraData?.address || {}),
          },
        },
        target.id
      );
    },
    [parties, saveParty]
  );

  const mergeLegacyDuplicates = useCallback(
    async (
      group: LegacyDuplicateGroup,
      mergedData: Omit<Party, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      archiveExtraIds?: { clientIds?: string[]; supplierIds?: string[]; partyIds?: string[] }
    ): Promise<string> => {
      if (!uid) return '';
      const primaryPartyId = group.parties[0]?.id;
      const primaryClientId = mergedData.linkedClientId || group.clients[0]?.id;
      const primarySupplierId = mergedData.linkedSupplierId || group.suppliers[0]?.id;

      const unifiedId = await saveParty(
        {
          ...mergedData,
          linkedClientId: primaryClientId,
          linkedSupplierId: primarySupplierId,
        },
        primaryPartyId
      );

      // Soft-archive any redundant secondary duplicate records without breaking primary contract/financial links
      const extraClients = (archiveExtraIds?.clientIds || group.clients.slice(1).map((c) => c.id)).filter(
        (cid) => cid !== primaryClientId
      );
      const extraSuppliers = (
        archiveExtraIds?.supplierIds || group.suppliers.slice(1).map((s) => s.id)
      ).filter((sid) => sid !== primarySupplierId);
      const extraParties = (archiveExtraIds?.partyIds || group.parties.slice(1).map((p) => p.id)).filter(
        (pid) => pid !== unifiedId
      );

      for (const cid of extraClients) {
        const cPrev = rawClients.find((c) => c.id === cid);
        await softDeleteHelper('clients', cid, `Duplicado fundido: ${cPrev?.name || cid}`);
      }
      for (const sid of extraSuppliers) {
        const sPrev = rawSuppliers.find((s) => s.id === sid);
        await softDeleteHelper('suppliers', sid, `Duplicado fundido: ${sPrev?.name || sid}`);
      }
      for (const pid of extraParties) {
        const pPrev = rawParties.find((p) => p.id === pid);
        await softDeleteHelper('parties', pid, `Duplicado fundido: ${pPrev?.name || pid}`);
      }

      await writeAuditLog({
        module: 'parties',
        recordId: unifiedId,
        recordLabel: `Fusão de duplicados (${group.taxId}) — ${mergedData.name}`,
        action: 'update',
        details: `Unificados: ${group.clients.length} cliente(s), ${group.suppliers.length} fornecedor(es), ${group.parties.length} ficha(s).`,
      });

      return unifiedId;
    },
    [uid, saveParty, rawClients, rawSuppliers, rawParties, softDeleteHelper, writeAuditLog]
  );

  const archiveParty = useCallback(
    async (partyId: string) => {
      if (!hasPermission('parties', 'delete')) {
        throw new Error('Sem permissão para arquivar fichas em Pessoas e Empresas.');
      }
      const existing = rawParties.find((p) => p.id === partyId);
      if (existing) {
        await softDeleteHelper(
          'parties',
          partyId,
          `${existing.partyCode || existing.id} — ${existing.name}`,
          existing as unknown as Record<string, unknown>
        );
        return;
      }
      const virtual = parties.find((p) => p.id === partyId);
      if (virtual) {
        const { id: _id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = virtual;
        const persistedId = await saveParty({ ...rest, status: 'archived' });
        await softDeleteHelper('parties', persistedId, `${virtual.partyCode || persistedId} — ${virtual.name}`);
      }
    },
    [hasPermission, rawParties, parties, saveParty, softDeleteHelper]
  );

  const savePartyAttachment = useCallback(
    async (params: {
      partyId: string;
      documentKind: 'id_document' | 'driving_license';
      side: 'front' | 'back';
      fileName: string;
      mimeType: string;
      dataUrl: string;
    }): Promise<PartyPrivateAttachment> => {
      if (!uid) throw new Error('Utilizador não autenticado.');
      if (!hasPermission('parties', 'edit') && !hasPermission('parties', 'create')) {
        throw new Error('Sem permissão para anexar documentos privados.');
      }
      if (params.dataUrl.length > 420000) {
        throw new Error('O ficheiro é demasiado grande (máximo ~300 KB após compressão).');
      }

      // Ensure party is persisted in Firestore before linking attachment
      let targetPartyId = params.partyId;
      let targetParty = rawParties.find((p) => p.id === targetPartyId);
      if (!targetParty) {
        const virtual = parties.find((p) => p.id === targetPartyId);
        if (!virtual) throw new Error('Ficha não encontrada.');
        const { id: _id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = virtual;
        targetPartyId = await saveParty(rest, virtual.id);
        targetParty = { ...virtual, id: targetPartyId };
      }

      const attId = generateId('patt');
      const nowIso = new Date().toISOString();
      const stamp = actorStamp();
      const attPayload: Omit<PartyPrivateAttachment, 'id' | 'createdAt' | 'updatedAt'> = {
        partyId: targetPartyId,
        documentKind: params.documentKind,
        side: params.side,
        fileName: params.fileName.trim().slice(0, 160),
        mimeType: params.mimeType.slice(0, 80),
        dataUrl: params.dataUrl,
        uploadedAt: nowIso,
        uploadedBy: stamp.updatedByName,
        uploadedByUid: uid,
        companyId: activeCompany.id,
        ownerId: uid,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'party_attachments', attId), {
        ...attPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (params.documentKind === 'id_document') {
        const nextIdDoc = {
          ...(targetParty.idDocument || { docType: 'CC' as const, number: '' }),
          ...(params.side === 'front' ? { frontAttachmentId: attId } : { backAttachmentId: attId }),
          updatedBy: stamp.updatedByName,
          updatedByUid: uid,
          updatedAt: nowIso,
        };
        batch.update(doc(db, 'parties', targetPartyId), {
          idDocument: nextIdDoc,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
      } else {
        const nextLic = {
          ...(targetParty.drivingLicense || { number: '', categories: [{ category: 'B' }] }),
          ...(params.side === 'front' ? { frontAttachmentId: attId } : { backAttachmentId: attId }),
          updatedBy: stamp.updatedByName,
          updatedByUid: uid,
          updatedAt: nowIso,
        };
        batch.update(doc(db, 'parties', targetPartyId), {
          drivingLicense: nextLic,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      await writeAuditLog({
        module: 'parties',
        recordId: targetPartyId,
        recordLabel: `${targetParty.name} — Anexo privado (${params.documentKind}/${params.side})`,
        action: 'update',
        details: `Ficheiro ${params.fileName} carregado por ${stamp.updatedByName}.`,
      });

      return { id: attId, ...attPayload };
    },
    [uid, hasPermission, rawParties, parties, saveParty, actorStamp, activeCompany.id, writeAuditLog]
  );

  const openPartyAttachmentSecure = useCallback(
    async (partyId: string, attachmentId: string): Promise<PartyPrivateAttachment> => {
      if (!uid) throw new Error('Utilizador não autenticado.');
      if (!hasPermission('parties', 'view_attachments')) {
        throw new Error(
          'Acesso negado: o seu perfil não tem permissão para visualizar anexos privados de identificação.'
        );
      }

      // Mandatory server-side permission verification (returns HTTP 403 when unauthorized)
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');
      const resp = await fetch('/api/parties/attachments/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          partyId,
          attachmentId,
          roleId: userProfile?.role || 'employee',
          customRoles,
          active: userProfile?.active ?? true,
        }),
      });
      const authData = (await resp.json().catch(() => ({}))) as { allowed?: boolean; reason?: string };
      if (!resp.ok || !authData.allowed) {
        throw new Error(
          authData.reason ||
            'Acesso negado pelo servidor (HTTP 403): permissão view_attachments necessária.'
        );
      }

      const cached = partyAttachments.find((a) => a.id === attachmentId);
      if (cached) {
        await writeAuditLog({
          module: 'parties',
          recordId: partyId,
          recordLabel: `Consulta de anexo privado (${cached.fileName})`,
          action: 'export',
          details: `Anexo ${attachmentId} visualizado após validação RBAC no servidor.`,
        });
        return cached;
      }

      const snap = await getDoc(doc(db, 'party_attachments', attachmentId));
      if (!snap.exists()) {
        throw new Error('Anexo privado não encontrado.');
      }
      const att = { id: snap.id, ...(snap.data() as Omit<PartyPrivateAttachment, 'id'>) };
      await writeAuditLog({
        module: 'parties',
        recordId: partyId,
        recordLabel: `Consulta de anexo privado (${att.fileName})`,
        action: 'export',
        details: `Anexo ${attachmentId} visualizado após validação RBAC no servidor.`,
      });
      return att;
    },
    [uid, hasPermission, getIdToken, userProfile, customRoles, partyAttachments, writeAuditLog]
  );

  const validatePartyDocument = useCallback(
    async (
      partyId: string,
      documentKind: 'id_document' | 'driving_license',
      validated: boolean,
      notes?: string
    ): Promise<void> => {
      if (!uid) throw new Error('Utilizador não autenticado.');
      if (!hasPermission('parties', 'validate_documents')) {
        throw new Error(
          'Acesso negado: o seu perfil não tem permissão para validar documentos de identificação ou cartas de condução.'
        );
      }

      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');

      // Server-side validation authorization & timestamping (HTTP 403 if unauthorized)
      const resp = await fetch('/api/parties/validate-document', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          partyId,
          documentKind,
          validated,
          validationNotes: notes,
          roleId: userProfile?.role || 'employee',
          customRoles,
          active: userProfile?.active ?? true,
        }),
      });
      const result = (await resp.json().catch(() => ({}))) as {
        allowed?: boolean;
        reason?: string;
        validation?: {
          validated: boolean;
          validatedBy?: string;
          validatedByUid?: string;
          validatedAt?: string;
          validationNotes?: string;
        };
      };
      if (!resp.ok || !result.allowed || !result.validation) {
        throw new Error(
          result.reason ||
            'Acesso negado pelo servidor (HTTP 403): permissão validate_documents necessária.'
        );
      }

      // Ensure party exists as a persisted document in Firestore
      let targetPartyId = partyId;
      let targetParty = rawParties.find((p) => p.id === targetPartyId);
      if (!targetParty) {
        const virtual = parties.find((p) => p.id === targetPartyId);
        if (!virtual) throw new Error('Ficha não encontrada.');
        const { id: _id, ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = virtual;
        targetPartyId = await saveParty(rest, virtual.id);
        targetParty = { ...virtual, id: targetPartyId };
      }

      const stamp = actorStamp();
      const validationPayload = cleanUndefined({
        validated: result.validation.validated,
        validatedBy: result.validation.validatedBy || stamp.updatedByName,
        validatedByUid: result.validation.validatedByUid || uid,
        validatedAt: result.validation.validatedAt || new Date().toISOString(),
        validationNotes: notes?.trim().slice(0, 300),
      });

      if (documentKind === 'id_document') {
        const nextIdDoc = {
          ...(targetParty.idDocument || { docType: 'CC' as const, number: '' }),
          validation: validationPayload,
          updatedBy: stamp.updatedByName,
          updatedByUid: uid,
          updatedAt: validationPayload.validatedAt,
        };
        await updateDoc(doc(db, 'parties', targetPartyId), {
          idDocument: nextIdDoc,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
      } else {
        const nextLic = {
          ...(targetParty.drivingLicense || { number: '', categories: [{ category: 'B' }] }),
          validation: validationPayload,
          updatedBy: stamp.updatedByName,
          updatedByUid: uid,
          updatedAt: validationPayload.validatedAt,
        };
        await updateDoc(doc(db, 'parties', targetPartyId), {
          drivingLicense: nextLic,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
      }

      await writeAuditLog({
        module: 'parties',
        recordId: targetPartyId,
        recordLabel: `${targetParty.name} — ${documentKind === 'id_document' ? 'Documento ID' : 'Carta de Condução'} ${validated ? 'VALIDADO' : 'REJEITADO/REVOGADO'}`,
        action: 'approve',
        details: `Validado por ${validationPayload.validatedBy} (${validationPayload.validatedAt})${notes ? ` · ${notes}` : ''}`,
      });
    },
    [
      uid,
      hasPermission,
      getIdToken,
      userProfile,
      customRoles,
      rawParties,
      parties,
      saveParty,
      actorStamp,
      writeAuditLog,
    ]
  );

  const saveClient = useCallback(
    async (data: Omit<Client, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      if (!uid) return;
      const id = existingId || generateId('cli');
      const prev = existingId ? rawClients.find((c) => c.id === existingId) : undefined;
      const ref = doc(db, 'clients', id);
      try {
        const autoCode =
          data.clientCode?.trim() ||
          prev?.clientCode ||
          getNextClientCode(data.type === 'driver');
        const syncedLicenseNumber = (data.drivingLicense?.number || data.licenseNumber || '').trim().slice(0, 60);
        const syncedLicenseExpiry = (data.drivingLicense?.expiryDate || data.licenseExpiry || '').trim().slice(0, 32);

        const payload = cleanUndefined({
          ...data,
          clientCode: autoCode.slice(0, 40),
          entityKind: data.entityKind || 'individual',
          name: data.name.trim().slice(0, 160),
          nif: data.nif?.trim().slice(0, 30),
          cpfCnpj: data.cpfCnpj?.trim().slice(0, 30),
          nationality: data.nationality?.trim().slice(0, 80),
          birthDate: data.birthDate?.trim().slice(0, 32),
          email: data.email?.trim().slice(0, 160),
          phone: data.phone?.trim().slice(0, 40),
          whatsapp: data.whatsapp?.trim().slice(0, 40),
          address: data.address?.trim().slice(0, 260),
          postalCode: data.postalCode?.trim().slice(0, 24),
          profession: data.profession?.trim().slice(0, 100),
          companyLabel: data.companyLabel?.trim().slice(0, 140),
          iban: data.iban?.trim().toUpperCase().slice(0, 64),
          emergencyContactName: data.emergencyContactName?.trim().slice(0, 120),
          emergencyContactPhone: data.emergencyContactPhone?.trim().slice(0, 40),
          photoUrl: data.photoUrl ? data.photoUrl.slice(0, 180000) : undefined,
          creditLimit: data.creditLimit !== undefined ? Number(data.creditLimit) || 0 : undefined,
          licenseNumber: syncedLicenseNumber || undefined,
          licenseExpiry: syncedLicenseExpiry || undefined,
          idDocument: data.idDocument,
          drivingLicense: data.drivingLicense,
          attachments: data.attachments ? data.attachments.slice(0, 12) : undefined,
          tvdeProfile: data.tvdeProfile,
          notes: data.notes?.trim().slice(0, 1500),
          ...actorStamp(),
        });
        if (existingId) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Two-way sync: mirror NIF, Carta, BI/CC, Morada, Telefone, E-mail, IBAN to linked Party automatically
        const linkedPartyId =
          data.partyId ||
          prev?.partyId ||
          rawParties.find((p) => p.linkedClientId === id || p.id === id)?.id;
        if (linkedPartyId) {
          const existingParty = rawParties.find((p) => p.id === linkedPartyId);
          if (existingParty) {
            const normalizedTax = (data.nif || data.cpfCnpj || '').trim().slice(0, 30);
            const partyPatch = cleanUndefined({
              name: data.name.trim().slice(0, 160),
              taxId: normalizedTax || existingParty.taxId || undefined,
              email: data.email?.trim().slice(0, 160) || existingParty.email || undefined,
              phone: data.phone?.trim().slice(0, 40) || existingParty.phone || undefined,
              whatsapp: data.whatsapp?.trim().slice(0, 40) || existingParty.whatsapp || undefined,
              iban: data.iban?.trim().toUpperCase().slice(0, 64) || existingParty.iban || undefined,
              nationality: data.nationality?.trim().slice(0, 80) || existingParty.nationality || undefined,
              birthDate: data.birthDate?.trim().slice(0, 32) || existingParty.birthDate || undefined,
              address:
                data.address?.trim() || data.postalCode?.trim() || data.city?.trim()
                  ? cleanUndefined({
                      ...(existingParty.address || {}),
                      street: data.address?.trim().slice(0, 200) || existingParty.address?.street,
                      number: data.streetNumber?.trim().slice(0, 30) || existingParty.address?.number,
                      complement: data.addressComplement?.trim().slice(0, 100) || existingParty.address?.complement,
                      postalCode: data.postalCode?.trim().slice(0, 24) || existingParty.address?.postalCode,
                      city: data.city?.trim().slice(0, 100) || existingParty.address?.city,
                      country: data.country?.trim().slice(0, 60) || existingParty.address?.country,
                    })
                  : existingParty.address,
              idDocument:
                data.idDocument?.number?.trim()
                  ? cleanUndefined({
                      ...(existingParty.idDocument || {}),
                      docType:
                        existingParty.idDocument?.docType ||
                        (['CC', 'Passaporte', 'Título de Residência', 'BI', 'Outro'].includes(
                          data.idDocument.docType || ''
                        )
                          ? (data.idDocument.docType as Party['idDocument'] extends { docType: infer T } ? T : 'CC')
                          : 'CC'),
                      number: data.idDocument.number.trim().slice(0, 60),
                      issuingCountry:
                        data.idDocument.issuingCountry?.trim().slice(0, 40) ||
                        existingParty.idDocument?.issuingCountry ||
                        existingParty.taxCountry ||
                        'PT',
                      issueDate: data.idDocument.issueDate?.trim().slice(0, 32) || existingParty.idDocument?.issueDate,
                      expiryDate: data.idDocument.expiryDate?.trim().slice(0, 32) || existingParty.idDocument?.expiryDate,
                    })
                  : existingParty.idDocument,
              drivingLicense:
                syncedLicenseNumber || data.drivingLicense?.number?.trim()
                  ? cleanUndefined({
                      ...(existingParty.drivingLicense || {}),
                      number: syncedLicenseNumber || data.drivingLicense?.number?.trim(),
                      issuingCountry:
                        data.drivingLicense?.issuingCountry?.trim().slice(0, 40) ||
                        existingParty.drivingLicense?.issuingCountry ||
                        existingParty.taxCountry ||
                        'PT',
                      issueDate:
                        data.drivingLicense?.issueDate?.trim().slice(0, 32) ||
                        existingParty.drivingLicense?.issueDate,
                      expiryDate:
                        syncedLicenseExpiry ||
                        data.drivingLicense?.expiryDate?.trim().slice(0, 32) ||
                        existingParty.drivingLicense?.expiryDate,
                      categories: (() => {
                        const fromClient = normalizeLicenseCategoriesArray(data.drivingLicense?.categories);
                        if (fromClient.length > 0) return fromClient;
                        const fromExisting = normalizeLicenseCategoriesArray(existingParty.drivingLicense?.categories);
                        return fromExisting.length > 0 ? fromExisting : ['B'];
                      })(),
                      categoriesLegacy:
                        typeof data.drivingLicense?.categories === 'string' && data.drivingLicense.categories.trim()
                          ? data.drivingLicense.categories.trim().slice(0, 60)
                          : existingParty.drivingLicense?.categoriesLegacy,
                      restrictions:
                        data.drivingLicense?.restrictions?.trim().slice(0, 200) ||
                        existingParty.drivingLicense?.restrictions,
                    })
                  : existingParty.drivingLicense,
              ...actorStamp(),
            });
            try {
              await updateDoc(doc(db, 'parties', linkedPartyId), partyPatch);
            } catch {
              // Non-fatal if linked party belongs to another scope or rules reject optional patch
            }
          }
        }

        await writeAuditLog({
          module: 'clients',
          recordId: id,
          recordLabel: `${autoCode} — ${data.name.trim()}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `clients/${id}`);
      }
    },
    [uid, rawClients, rawParties, getNextClientCode, actorStamp, writeAuditLog]
  );

  const deleteClient = useCallback(
    async (id: string) => {
      const prev = rawClients.find((c) => c.id === id);
      await softDeleteHelper(
        'clients',
        id,
        prev?.name || id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawClients, softDeleteHelper]
  );

  const findContractOverlap = useCallback(
    (
      vehicleId: string,
      startDate: string,
      endDate: string,
      ignoreContractId?: string,
      startTime?: string,
      endTime?: string
    ): Contract | undefined => {
      if (!vehicleId || !startDate || !endDate) return undefined;
      return findDateTimeContractOverlap({
        contracts,
        vehicleId,
        startDate,
        startTime,
        endDate,
        endTime,
        excludeContractId: ignoreContractId,
      });
    },
    [contracts]
  );

  const authorizeContractServerAction = useCallback(
    async (
      action: ContractServerAction,
      targetId?: string
    ): Promise<{ allowed: boolean; reason?: string }> => {
      if (!auth.currentUser) {
        return { allowed: false, reason: 'Sessão não autenticada.' };
      }
      try {
        const idToken = await auth.currentUser.getIdToken();
        const endpoint =
          action === 'manage_templates'
            ? '/api/contracts/templates/authorize'
            : '/api/contracts/authorize';
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action,
            contractId: targetId,
            templateId: targetId,
            roleId: userProfile?.role || 'employee',
            customRoles,
            active: userProfile?.active ?? true,
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as {
          allowed?: boolean;
          reason?: string;
          error?: string;
        };
        if (resp.status === 403 || body.allowed === false) {
          return {
            allowed: false,
            reason: body.reason || body.error || 'Acesso negado pelo servidor para esta ação.',
          };
        }
        return { allowed: true };
      } catch {
        // Fallback strictly to local RBAC only when network call cannot reach Express
        const permMap: Record<ContractServerAction, { mod: ModuleId; perm: PermissionKey }> = {
          create: { mod: 'contracts', perm: 'create' },
          edit_prices: { mod: 'contracts', perm: 'edit_prices' },
          approve_discounts: { mod: 'contracts', perm: 'apply_discounts' },
          manage_templates: { mod: 'contracts', perm: 'manage_templates' },
          sign: { mod: 'contracts', perm: 'sign' },
          cancel: { mod: 'contracts', perm: 'cancel' },
        };
        const m = permMap[action];
        const ok =
          action === 'manage_templates'
            ? hasPermission('contracts', 'manage_templates') || hasPermission('settings', 'manage_templates')
            : hasPermission(m.mod, m.perm);
        return ok
          ? { allowed: true }
          : { allowed: false, reason: 'Acesso negado: permissão insuficiente para esta operação.' };
      }
    },
    [userProfile, customRoles, hasPermission]
  );

  // ==================== SECTION 20: INSURANCE COVERAGE VALIDATOR (DELIVERY BLOCKING) ====================
  const checkVehicleInsuranceCoverage = useCallback(
    (
      vehicleId: string,
      intendedUsage: InsuranceUsageType,
      refDate?: string
    ): InsuranceCoverageCheck => {
      const today = (refDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const usageLabels: Record<InsuranceUsageType, string> = {
        particular: 'Particular',
        rent_a_car: 'Rent-a-Car',
        tvde: 'TVDE',
        uber_eats: 'Uber Eats',
      };
      const vehPolicies = insurancePolicies.filter((p) => p.vehicleId === vehicleId);
      if (vehPolicies.length === 0) {
        return {
          valid: false,
          requiredUsage: intendedUsage,
          reason: `Entrega bloqueada: esta viatura não possui nenhuma apólice de seguro registada para utilização ${usageLabels[intendedUsage]}. Registe uma apólice válida em Seguros & Sinistros.`,
        };
      }
      const activePolicies = vehPolicies.filter(
        (p) => p.status !== 'cancelled' && p.status !== 'suspended'
      );
      if (activePolicies.length === 0) {
        return {
          valid: false,
          requiredUsage: intendedUsage,
          policy: vehPolicies[0],
          reason: `Entrega bloqueada: as apólices desta viatura encontram-se suspensas ou canceladas.`,
        };
      }
      // Look for any policy covering intendedUsage with valid policy expiry AND valid green card
      const validMatch = activePolicies.find((p) => {
        const usages = Array.isArray(p.authorizedUsages) && p.authorizedUsages.length > 0
          ? p.authorizedUsages
          : [p.primaryUsage];
        const coversUsage = usages.includes(intendedUsage) || p.primaryUsage === intendedUsage;
        const policyValid = p.status !== 'expired' && p.expiryDate >= today && p.startDate <= today;
        const greenCardValid = p.greenCardExpiryDate >= today;
        return coversUsage && policyValid && greenCardValid;
      });

      if (validMatch) {
        return { valid: true, requiredUsage: intendedUsage, policy: validMatch };
      }

      // Diagnose specific reason
      const coveringUsage = activePolicies.find((p) => {
        const usages = Array.isArray(p.authorizedUsages) ? p.authorizedUsages : [p.primaryUsage];
        return usages.includes(intendedUsage) || p.primaryUsage === intendedUsage;
      });
      if (!coveringUsage) {
        const currentUsages = Array.from(
          new Set(activePolicies.flatMap((p) => p.authorizedUsages || [p.primaryUsage]))
        )
          .map((u) => usageLabels[u] || u)
          .join(', ');
        return {
          valid: false,
          requiredUsage: intendedUsage,
          policy: activePolicies[0],
          reason: `Entrega bloqueada: cobertura incompatível. A apólice ativa cobre apenas [${currentUsages}], mas a operação exige seguro ${usageLabels[intendedUsage]}.`,
        };
      }
      if (coveringUsage.expiryDate < today || coveringUsage.status === 'expired') {
        return {
          valid: false,
          requiredUsage: intendedUsage,
          policy: coveringUsage,
          policyExpired: true,
          reason: `Entrega bloqueada: apólice ${coveringUsage.policyNumber} (${coveringUsage.insurerName}) expirada em ${coveringUsage.expiryDate}.`,
        };
      }
      if (coveringUsage.startDate > today) {
        return {
          valid: false,
          requiredUsage: intendedUsage,
          policy: coveringUsage,
          reason: `Entrega bloqueada: a apólice ${coveringUsage.policyNumber} só inicia vigência em ${coveringUsage.startDate}.`,
        };
      }
      return {
        valid: false,
        requiredUsage: intendedUsage,
        policy: coveringUsage,
        greenCardExpired: true,
        reason: `Entrega bloqueada: Carta Verde nº ${coveringUsage.greenCardNumber} expirada em ${coveringUsage.greenCardExpiryDate}.`,
      };
    },
    [insurancePolicies]
  );

  const saveContract = useCallback(
    async (
      data: Omit<Contract, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      autoCreateTransaction = false
    ): Promise<string | undefined> => {
      if (!uid) return undefined;

      const prev = existingId ? rawContracts.find((c) => c.id === existingId) : undefined;

      // Server-side RBAC enforcement for distinct contract permissions
      if (!existingId) {
        const createGate = await authorizeContractServerAction('create');
        if (!createGate.allowed) {
          throw new Error(createGate.reason || 'Sem permissão para criar locações.');
        }
      }
      if (prev && Number(data.rateAmount) !== Number(prev.rateAmount)) {
        const priceGate = await authorizeContractServerAction('edit_prices', existingId);
        if (!priceGate.allowed) {
          throw new Error(priceGate.reason || 'Sem permissão para editar valores/tarifas.');
        }
      }
      const nextDiscount = Number(data.discountAmount) || 0;
      const prevDiscount = Number(prev?.discountAmount) || 0;
      if (nextDiscount > 0 && nextDiscount !== prevDiscount) {
        const discGate = await authorizeContractServerAction('approve_discounts', existingId);
        if (!discGate.allowed) {
          throw new Error(discGate.reason || 'Sem permissão para aprovar ou aplicar descontos.');
        }
      }
      if (data.signedAt && !prev?.signedAt) {
        const signGate = await authorizeContractServerAction('sign', existingId);
        if (!signGate.allowed) {
          throw new Error(signGate.reason || 'Sem permissão para assinar contratos.');
        }
      }
      if (data.status === 'cancelled' && prev?.status !== 'cancelled') {
        const cancelGate = await authorizeContractServerAction('cancel', existingId);
        if (!cancelGate.allowed) {
          throw new Error(cancelGate.reason || 'Sem permissão para cancelar contratos.');
        }
      }

      // Strict double-booking prevention (date + time) for active or reserved periods (drafts do not block)
      const operationalRentalTypes: Contract['type'][] = [
        'rental',
        'tvde',
        'tvde_work',
        'uber_eats',
        'slot',
        'leasing',
        'rent_to_own',
        'comodato',
      ];
      if ((data.status === 'reserved' || data.status === 'active') && operationalRentalTypes.includes(data.type)) {
        const targetVeh = rawVehicles.find((v) => v.id === data.vehicleId);
        if (targetVeh) {
          const blockCheck = isVehicleBlockedForRental({
            vehicle: targetVeh,
            deals: rawVehicleSales,
            maintenances: rawMaintenances,
            startDate: data.startDate,
            endDate: data.endDate,
          });
          if (blockCheck.blocked) {
            throw new Error(blockCheck.reason || `Viatura ${targetVeh.plate} indisponível para locação.`);
          }
        }
        const overlap = findContractOverlap(
          data.vehicleId,
          data.startDate,
          data.endDate,
          existingId,
          data.startTime,
          data.endTime
        );
        if (overlap) {
          throw new Error(
            `Sobreposição detetada: a viatura ${data.vehiclePlate} já tem o contrato ${overlap.contractNumber} (${overlap.clientName}) de ${overlap.startDate}${overlap.startTime ? ` ${overlap.startTime}` : ''} até ${overlap.endDate}${overlap.endTime ? ` ${overlap.endTime}` : ''}.`
          );
        }
      }

      // Section 20 HARD RULE: Block vehicle delivery without valid insurance coverage for the intended usage
      if (data.status === 'active' && operationalRentalTypes.includes(data.type)) {
        const requiredUsage: InsuranceUsageType =
          data.type === 'tvde' || data.type === 'tvde_work'
            ? 'tvde'
            : data.type === 'uber_eats'
              ? 'uber_eats'
              : 'rent_a_car';
        const coverage = checkVehicleInsuranceCoverage(data.vehicleId, requiredUsage);
        if (!coverage.valid) {
          throw new Error(coverage.reason || 'Entrega bloqueada: seguro inválido para a utilização pretendida.');
        }

        // Pessoas e Empresas HARD RULE: Verify driver documents for delivery (responsible driver for TVDE/SLOT, or primary driver/client)
        const targetDriverLookupId =
          data.type === 'tvde' || data.type === 'slot'
            ? data.responsibleDriverPartyId || data.primaryDriverPartyId || data.partyId || data.clientId
            : data.primaryDriverPartyId || data.partyId || data.clientId;
        if (data.driverWillDrive !== false && targetDriverLookupId) {
          const docCheck = checkDriverDocumentsForHandover(targetDriverLookupId, {
            operation: 'delivery',
            operationDate: data.startDate || new Date().toISOString().slice(0, 10),
            rentalEndDate: data.endDate,
            driverWillDrive: true,
            requiredCategory: data.requiredLicenseCategory || 'B',
          });
          if (!docCheck.allowed) {
            throw new Error(
              docCheck.blockingReasons.join(' ') ||
                'Entrega bloqueada: atualize a Carta de Condução do condutor antes de entregar a viatura.'
            );
          }
        }
      }

      const id = existingId || generateId('ct');
      const batch = writeBatch(db);
      const contractRef = doc(db, 'contracts', id);
      const stamp = actorStamp(prev?.companyId || data.companyId, prev?.branchId || data.branchId);
      try {
        const contractNumber = (
          data.contractNumber.trim() ||
          (activeCompany.autoNumbering.enabled ? getNextAutoNumber('contract') : `CT-${Date.now().toString().slice(-5)}`)
        ).slice(0, 40);

        // Preserve immutable party/address snapshot on already signed contracts;
        // capture fresh snapshot from unified Party for new contracts or upon signing!
        const linkedParty = parties.find(
          (p) => p.id === data.partyId || p.linkedClientId === data.clientId || p.id === data.clientId
        );
        const linkedCli = clients.find((c) => c.id === data.clientId);
        let frozenSnapshot: PartyDocumentSnapshot | undefined = prev?.signedPartySnapshot;
        let clientAddressSnap = prev?.signedAt ? prev.clientAddressSnapshot : data.clientAddressSnapshot;
        let clientTaxIdSnap = prev?.signedAt ? prev.clientTaxIdSnapshot : data.clientTaxIdSnapshot;

        if (!prev?.signedAt) {
          const currentSnap = linkedParty
            ? buildPartySnapshot(linkedParty, data.signedAt || new Date().toISOString())
            : linkedCli
              ? buildPartySnapshotFromClient(linkedCli, data.signedAt || new Date().toISOString())
              : undefined;
          if (!clientAddressSnap && currentSnap?.fullAddress) {
            clientAddressSnap = currentSnap.fullAddress;
          }
          if (!clientTaxIdSnap && currentSnap?.taxId) {
            clientTaxIdSnap = currentSnap.taxId;
          }
          if (data.signedAt) {
            frozenSnapshot = data.signedPartySnapshot || currentSnap;
          }
        }

        // Preserve immutable vehicle snapshot on already signed contracts
        const linkedVehicleForSnap = rawVehicles.find((v) => v.id === data.vehicleId);
        let frozenVehicleSnapshot: VehicleDocumentSnapshot | undefined = prev?.signedVehicleSnapshot;
        const currentVehicleSnapshot: VehicleDocumentSnapshot | undefined = prev?.signedAt
          ? prev.vehicleSnapshot || prev.signedVehicleSnapshot
          : data.vehicleSnapshot ||
            (linkedVehicleForSnap
              ? buildVehicleSnapshot(linkedVehicleForSnap, data.signedAt || new Date().toISOString())
              : undefined);
        if (!prev?.signedAt && data.signedAt) {
          frozenVehicleSnapshot = data.signedVehicleSnapshot || currentVehicleSnapshot;
        }

        // Resolve template metadata & freeze immutable signed template/body snapshot upon signature!
        const managedTemplates = getManagedContractTemplates(activeCompany.contractTemplates || []);
        const chosenTemplate =
          managedTemplates.find((t) => t.id === data.templateId) ||
          managedTemplates.find((t) => t.id === (data.templateId || '').replace(/^custom_/, ''));

        let signedTemplateId = prev?.signedTemplateId;
        let signedTemplateName = prev?.signedTemplateName;
        let signedTemplateVersion = prev?.signedTemplateVersion;
        let signedClauseBody = prev?.signedClauseBody;
        let signedDocumentHash = prev?.signedDocumentHash;

        if (!prev?.signedAt && data.signedAt) {
          if (data.signedClauseBody && data.signedTemplateName) {
            signedTemplateId = data.signedTemplateId || data.templateId;
            signedTemplateName = data.signedTemplateName;
            signedTemplateVersion = data.signedTemplateVersion || data.templateVersion || chosenTemplate?.version || 1;
            signedClauseBody = data.signedClauseBody;
            signedDocumentHash = data.signedDocumentHash;
          } else if (chosenTemplate) {
            const frozen = buildSignedContractSnapshot({
              company: activeCompany,
              contract: { ...data, contractNumber },
              template: chosenTemplate,
              vehicle: linkedVehicleForSnap,
              client: linkedCli,
              formatMoney: (val) => `${val.toFixed(2)} ${activeCompany.currency || 'EUR'}`,
              customClauseBody: data.clauseBody,
            });
            signedTemplateId = frozen.signedTemplateId;
            signedTemplateName = frozen.signedTemplateName;
            signedTemplateVersion = frozen.signedTemplateVersion;
            signedClauseBody = frozen.signedClauseBody;
            signedDocumentHash = frozen.signedDocumentHash;
          } else {
            signedTemplateId = data.templateId;
            signedTemplateName = data.templateName || 'Contrato SAF';
            signedTemplateVersion = data.templateVersion || 1;
            signedClauseBody = data.clauseBody;
          }
        }

        const computedKmDriven =
          data.startKm !== undefined && data.endKm !== undefined && data.endKm >= data.startKm
            ? data.endKm - data.startKm
            : data.kmDriven;

        // Idempotent financial posting on confirmed rental (reserved / active) — NEVER duplicates on repeat!
        const shouldPostFinance =
          autoCreateTransaction &&
          (data.status === 'reserved' || data.status === 'active') &&
          data.totalValue > 0;
        const nextReceivableIds = new Set<string>(prev?.generatedReceivableIds || data.generatedReceivableIds || []);
        let nextDepositId = prev?.generatedDepositId || data.generatedDepositId;
        let confirmedAt = prev?.confirmedAt || data.confirmedAt;
        let financeConfirmationKey = prev?.financeConfirmationKey || data.financeConfirmationKey;
        const updatedSchedule = data.paymentSchedule ? [...data.paymentSchedule] : undefined;

        if (shouldPostFinance) {
          const plan = buildIdempotentFinancePlan({
            contractId: id,
            contract: { ...data, contractNumber },
            company: activeCompany,
            existingTransactions: rawTransactions,
            existingDeposits: rawDeposits,
          });
          confirmedAt = confirmedAt || new Date().toISOString();
          financeConfirmationKey = financeConfirmationKey || `conf_${id}`;

          for (const rec of plan.receivablesToCreate) {
            batch.set(doc(db, 'transactions', rec.id), {
              reference: rec.reference,
              type: 'income',
              category: rec.category,
              description: rec.description,
              amount: rec.amount,
              ...(rec.paidAmount > 0 ? { amountPaid: rec.paidAmount } : {}),
              date: rec.date,
              dueDate: rec.dueDate,
              ...(rec.status === 'paid' ? { paidDate: rec.date } : {}),
              status: rec.status,
              paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
              vehicleId: data.vehicleId,
              vehiclePlate: data.vehiclePlate,
              clientId: data.clientId,
              clientName: data.clientName,
              contractId: id,
              companyId: activeCompany.id,
              ownerId: uid,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            nextReceivableIds.add(rec.id);
            if (updatedSchedule) {
              const targetInst = updatedSchedule.find((i) => i.number === rec.installmentNumber);
              if (targetInst) targetInst.transactionId = rec.id;
            }
          }

          if (plan.depositToCreate) {
            const dep = plan.depositToCreate;
            batch.set(doc(db, 'deposits', dep.id), {
              depositNumber: dep.depositNumber,
              contractId: id,
              contractNumber,
              vehicleId: data.vehicleId,
              vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
              clientId: data.clientId,
              clientName: data.clientName.trim().slice(0, 140),
              mode: 'receipt',
              status: dep.status,
              amount: dep.amount,
              deductedAmount: 0,
              refundedAmount: 0,
              remainingAmount: dep.amount,
              receivedDate: data.startDate,
              returnAfterDays: dep.returnAfterDays,
              expectedRefundDate: dep.expectedRefundDate,
              paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
              adminApprovalStatus: 'pending',
              isRefundable: true,
              history: [
                {
                  id: generateId('dh'),
                  date: new Date().toISOString().slice(0, 16),
                  actor: stamp.updatedByName,
                  action: 'Registo automático via Contrato',
                  details: `Caução reembolsável de ${dep.amount} associada ao contrato ${contractNumber} (prazo ${dep.returnAfterDays} dias).`,
                },
              ],
              notes: `Caução gerada automaticamente pelo contrato ${contractNumber}. Não contabilizada como faturação.`,
              companyId: activeCompany.id,
              ownerId: uid,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            nextDepositId = dep.id;
          } else if (plan.skippedDepositId) {
            nextDepositId = plan.skippedDepositId;
          }
        }

        const safeStartDate =
          (data.startDate || '').trim().length >= 8
            ? data.startDate.trim().slice(0, 32)
            : new Date().toISOString().slice(0, 10);
        const safeEndDate =
          (data.endDate || '').trim().length >= 8
            ? data.endDate.trim().slice(0, 32)
            : (data.nextClosingDate || '').trim().length >= 8
              ? data.nextClosingDate!.trim().slice(0, 32)
              : safeStartDate;

        const payload = cleanUndefined({
          ...data,
          contractNumber,
          vehiclePlate: (prev?.signedAt ? prev.vehiclePlate : data.vehiclePlate).trim().toUpperCase().slice(0, 24),
          clientName: (data.clientName || 'Cliente').trim().slice(0, 160),
          startDate: safeStartDate,
          endDate: safeEndDate,
          rateAmount: Math.max(0, Number(data.rateAmount) || 0),
          totalValue: Math.max(0, Number(data.totalValue) || 0),
          depositAmount: Math.max(0, Number(data.depositAmount) || 0),
          kmPolicy: data.kmPolicy === 'limited' || data.kmPolicy === 'unlimited' ? data.kmPolicy : undefined,
          signatureType:
            data.signatureType === 'drawn_simple' || data.signatureType === 'qualified_electronic'
              ? data.signatureType
              : undefined,
          relationKind:
            data.relationKind === 'addendum' || data.relationKind === 'renewal' ? data.relationKind : undefined,
          fuelCardProvider:
            data.fuelCardProvider === 'prio' || data.fuelCardProvider === 'galp' ? data.fuelCardProvider : undefined,
          fuelCardNumber: data.fuelCardNumber?.trim().slice(0, 80) || undefined,
          electricCardNumber: data.electricCardNumber?.trim().slice(0, 80) || undefined,
          kmDriven: computedKmDriven,
          vehicleSnapshot: currentVehicleSnapshot,
          signedPartySnapshot: frozenSnapshot,
          signedVehicleSnapshot: frozenVehicleSnapshot,
          clientAddressSnapshot: clientAddressSnap?.slice(0, 280),
          clientTaxIdSnapshot: clientTaxIdSnap?.slice(0, 40),
          templateId: (prev?.signedAt && prev.templateId ? prev.templateId : data.templateId)?.slice(0, 80),
          templateName: (prev?.signedAt && prev.templateName ? prev.templateName : data.templateName || chosenTemplate?.name)?.slice(0, 140),
          templateVersion: prev?.signedAt && prev.templateVersion ? prev.templateVersion : data.templateVersion || chosenTemplate?.version || 1,
          signedTemplateId: prev?.signedTemplateId !== undefined ? prev.signedTemplateId : signedTemplateId?.slice(0, 80),
          signedTemplateName: prev?.signedTemplateName !== undefined ? prev.signedTemplateName : signedTemplateName?.slice(0, 140),
          signedTemplateVersion: prev?.signedTemplateVersion !== undefined ? prev.signedTemplateVersion : signedTemplateVersion,
          signedClauseBody: prev?.signedClauseBody !== undefined ? prev.signedClauseBody : signedClauseBody?.slice(0, 25000),
          signedDocumentHash: prev?.signedDocumentHash !== undefined ? prev.signedDocumentHash : signedDocumentHash?.slice(0, 64),
          paymentTerms: data.paymentTerms?.trim().slice(0, 160),
          paymentSchedule: updatedSchedule ? updatedSchedule.slice(0, 24) : undefined,
          additionalDrivers: data.additionalDrivers ? data.additionalDrivers.slice(0, 8) : undefined,
          confirmedAt,
          financeConfirmationKey: financeConfirmationKey?.slice(0, 80),
          generatedReceivableIds: nextReceivableIds.size > 0 ? Array.from(nextReceivableIds).slice(0, 30) : undefined,
          generatedDepositId: nextDepositId?.slice(0, 80),
          fuelPolicy: data.fuelPolicy?.trim().slice(0, 80),
          pickupLocation: data.pickupLocation?.trim().slice(0, 160),
          returnLocation: data.returnLocation?.trim().slice(0, 160),
          clauseBody: (prev?.signedAt && prev.clauseBody ? prev.clauseBody : data.clauseBody)?.slice(0, 25000),
          clientSignatureUrl: data.clientSignatureUrl ? data.clientSignatureUrl.slice(0, 180000) : undefined,
          companySignatureUrl: data.companySignatureUrl ? data.companySignatureUrl.slice(0, 180000) : undefined,
          signedByClientName: data.signedByClientName?.trim().slice(0, 160),
          versionHistory: data.versionHistory ? data.versionHistory.slice(-25) : undefined,
          addenda: data.addenda ? data.addenda.slice(-25) : undefined,
          substitutions: data.substitutions ? data.substitutions.slice(-20) : undefined,
          additionalItems: data.additionalItems ? data.additionalItems.slice(0, 25) : undefined,
          cancellationReason: data.cancellationReason?.trim().slice(0, 600),
          cancelledBy: data.cancelledBy?.trim().slice(0, 120),
          indefiniteDuration: data.indefiniteDuration !== undefined ? Boolean(data.indefiniteDuration) : undefined,
          nextClosingDate: data.nextClosingDate?.trim().slice(0, 32) || undefined,
          nextDueDate: data.nextDueDate?.trim().slice(0, 32) || undefined,
          nextCycleStart: data.nextCycleStart?.trim().slice(0, 32) || undefined,
          nextCycleEnd: data.nextCycleEnd?.trim().slice(0, 32) || undefined,
          closingWeekday: data.closingWeekday !== undefined ? Number(data.closingWeekday) : undefined,
          notes: data.notes?.trim().slice(0, 1500),
          ...stamp,
        });

        if (existingId) {
          batch.update(contractRef, payload);
        } else {
          batch.set(contractRef, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Sync vehicle status cleanly across all operational statuses (draft does not change vehicle status)
        const linkedVehicle = rawVehicles.find((v) => v.id === data.vehicleId);
        const isSaleContract = [
          'sale_warranty',
          'sale_b2b',
          'sale_commercial_warranty',
          'pro_resale',
          'sale_damaged',
          'installment_sale',
        ].includes(data.type);

        if (linkedVehicle && data.status !== 'draft') {
          const vehicleRef = doc(db, 'vehicles', linkedVehicle.id);
          let nextStatus = linkedVehicle.status;
          if (data.status === 'active') {
            if (data.type === 'tvde' || data.type === 'tvde_work') nextStatus = 'tvde';
            else if (data.type === 'uber_eats') nextStatus = 'uber_eats';
            else if (data.type === 'slot') nextStatus = 'slot';
            else nextStatus = 'rented';
          } else if (data.status === 'reserved') {
            nextStatus = 'reserved';
          } else if (data.status === 'completed') {
            if (isSaleContract) {
              nextStatus = 'sold';
            } else if (['rented', 'reserved', 'tvde', 'uber_eats', 'slot'].includes(linkedVehicle.status)) {
              nextStatus = 'available';
            }
          } else if (data.status === 'cancelled') {
            if (['rented', 'reserved', 'tvde', 'uber_eats', 'slot'].includes(linkedVehicle.status)) {
              nextStatus = 'available';
            }
          }
          const nextKm = Math.max(linkedVehicle.currentKm, data.endKm || 0, data.startKm || 0);
          if (nextStatus !== linkedVehicle.status || nextKm !== linkedVehicle.currentKm) {
            batch.update(vehicleRef, {
              status: nextStatus,
              currentKm: nextKm,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // If vehicle was substituted inside this edit, release previous vehicle to available
        if (prev && prev.vehicleId !== data.vehicleId && data.status !== 'draft') {
          const oldVeh = rawVehicles.find((v) => v.id === prev.vehicleId);
          if (oldVeh && ['rented', 'reserved', 'tvde', 'uber_eats', 'slot'].includes(oldVeh.status)) {
            batch.update(doc(db, 'vehicles', oldVeh.id), {
              status: 'available',
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
          const subMovId = generateId('mov');
          batch.set(doc(db, 'vehicle_movements', subMovId), {
            vehicleId: data.vehicleId,
            vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
            movementType: 'substitution',
            dateTime: new Date().toISOString().slice(0, 16),
            contractId: id,
            contractNumber,
            clientId: data.clientId,
            clientName: data.clientName.trim().slice(0, 160),
            km: data.startKm ?? linkedVehicle?.currentKm ?? 0,
            location: (data.pickupLocation || activeCompany.city || 'Braga').slice(0, 180),
            notes: `Substituição de viatura: ${prev.vehiclePlate} → ${data.vehiclePlate}`.slice(0, 600),
            companyId: activeCompany.id,
            ownerId: uid,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Automatic vehicle movement on rental confirmation/activation or completion
        const becameActive =
          (!prev && (data.status === 'active' || data.status === 'reserved')) ||
          (prev && prev.status !== 'active' && data.status === 'active');
        const becameCompleted = prev && prev.status !== 'completed' && data.status === 'completed';

        if (becameActive || becameCompleted) {
          const movId = generateId('mov');
          batch.set(doc(db, 'vehicle_movements', movId), {
            vehicleId: data.vehicleId,
            vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
            movementType: becameCompleted ? 'return' : 'delivery',
            dateTime: new Date().toISOString().slice(0, 16),
            contractId: id,
            contractNumber,
            clientId: data.clientId,
            clientName: data.clientName.trim().slice(0, 160),
            km: becameCompleted ? (data.endKm ?? linkedVehicle?.currentKm ?? 0) : (data.startKm ?? linkedVehicle?.currentKm ?? 0),
            location: ((becameCompleted ? data.returnLocation : data.pickupLocation) || activeCompany.city || 'Braga').slice(0, 180),
            notes: becameCompleted
              ? `Fecho/devolução do contrato ${contractNumber}`
              : `Confirmação de ${data.status === 'reserved' ? 'reserva' : 'aluguer'} (${contractNumber})`,
            companyId: activeCompany.id,
            ownerId: uid,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'contracts',
          recordId: id,
          recordLabel: `${contractNumber} — ${data.clientName}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.startsWith('Sobreposição detetada') ||
            err.message.startsWith('Entrega bloqueada') ||
            err.message.startsWith('Acesso negado') ||
            err.message.startsWith('Sem permissão'))
        ) {
          throw err;
        }
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `contracts/${id}`);
        return undefined;
      }
    },
    [
      uid,
      rawContracts,
      rawVehicles,
      rawTransactions,
      rawDeposits,
      parties,
      clients,
      authorizeContractServerAction,
      findContractOverlap,
      checkVehicleInsuranceCoverage,
      checkDriverDocumentsForHandover,
      actorStamp,
      activeCompany,
      getNextAutoNumber,
      writeAuditLog,
    ]
  );

  const toggleArchiveContract = useCallback(
    async (contractId: string, archived: boolean) => {
      if (!uid || !contractId) return;
      const prev = rawContracts.find((c) => c.id === contractId);
      const actorName = (userProfile?.displayName || user?.displayName || user?.email || 'Utilizador').slice(0, 120);
      try {
        await updateDoc(doc(db, 'contracts', contractId), {
          archived: Boolean(archived),
          updatedBy: uid,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: 'contracts',
          recordId: contractId,
          recordLabel: prev ? `${prev.contractNumber} — ${prev.clientName}` : contractId,
          action: 'archive',
          before: { archived: Boolean(prev?.archived) },
          after: { archived: Boolean(archived) },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `contracts/${contractId}`);
      }
    },
    [uid, rawContracts, userProfile, user, writeAuditLog]
  );

  const confirmRentalContract = useCallback(
    async (contractId: string) => {
      const target = rawContracts.find((c) => c.id === contractId);
      if (!target) {
        throw new Error('Contrato não encontrado para confirmação.');
      }
      const planBefore = buildIdempotentFinancePlan({
        contractId: target.id,
        contract: target,
        company: activeCompany,
        existingTransactions: rawTransactions,
        existingDeposits: rawDeposits,
      });
      const { id: _ignoreId, ownerId: _ignoreOwner, createdAt: _c, updatedAt: _u, ...rest } = target;
      const nextStatus: Contract['status'] = target.status === 'draft' ? 'reserved' : target.status;
      await saveContract(
        {
          ...rest,
          status: nextStatus,
        },
        target.id,
        true
      );
      return {
        createdReceivables: planBefore.receivablesToCreate.length,
        skippedReceivables: planBefore.skippedReceivableIds.length,
        depositCreated: Boolean(planBefore.depositToCreate),
      };
    },
    [rawContracts, rawTransactions, rawDeposits, activeCompany, saveContract]
  );

  const deleteContract = useCallback(
    async (id: string) => {
      const prev = rawContracts.find((c) => c.id === id);
      await softDeleteHelper(
        'contracts',
        id,
        prev ? `${prev.contractNumber} — ${prev.clientName}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawContracts, softDeleteHelper]
  );

  const saveBankAccount = useCallback(
    async (data: Omit<BankAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      if (!uid) return;
      const id = existingId || generateId('bank');
      const prev = existingId ? rawBankAccounts.find((b) => b.id === existingId) : undefined;
      const ref = doc(db, 'bank_accounts', id);
      try {
        const payload = cleanUndefined({
          ...data,
          name: data.name.trim().slice(0, 100),
          bankName: data.bankName.trim().slice(0, 100),
          iban: data.iban?.trim().slice(0, 48),
          bicSwift: data.bicSwift?.trim().slice(0, 20),
          currency: (data.currency || activeCompany.currency || 'EUR').slice(0, 10),
          ...actorStamp(),
        });
        if (existingId) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'treasury',
          recordId: id,
          recordLabel: `${data.name.trim()} (${data.bankName.trim()})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `bank_accounts/${id}`);
      }
    },
    [uid, rawBankAccounts, activeCompany.currency, actorStamp, writeAuditLog]
  );

  const deleteBankAccount = useCallback(
    async (id: string) => {
      const prev = rawBankAccounts.find((b) => b.id === id);
      await softDeleteHelper(
        'bank_accounts',
        id,
        prev ? `${prev.name} (${prev.bankName})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawBankAccounts, softDeleteHelper]
  );

  const authorizeFinanceServerAction = useCallback(
    async (
      action: FinanceServerAction,
      transactionId?: string
    ): Promise<{ allowed: boolean; reason?: string }> => {
      if (!auth.currentUser) {
        return { allowed: false, reason: 'Sessão não autenticada.' };
      }
      try {
        const idToken = await auth.currentUser.getIdToken();
        const resp = await fetch('/api/finance/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action,
            transactionId,
            roleId: userProfile?.role || 'employee',
            customRoles,
            scopedPermissions: userProfile?.scopedPermissions,
            companyId: activeCompanyId,
            branchId: activeBranchId,
            active: userProfile?.active ?? true,
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as { allowed?: boolean; reason?: string; error?: string };
        return {
          allowed: resp.ok && Boolean(body.allowed),
          reason: body.reason || body.error,
        };
      } catch {
        // Fallback to local RBAC check only on network glitch
        const ok = hasPermission('finance', action);
        return { allowed: ok, reason: ok ? undefined : 'Sem permissão no módulo Financeiro.' };
      }
    },
    [userProfile, customRoles, activeCompanyId, activeBranchId, hasPermission]
  );

  const saveTransaction = useCallback(
    async (data: Omit<Transaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      if (!uid) return;
      const previousTx = existingId ? rawTransactions.find((t) => t.id === existingId) : undefined;
      const wasSettled = Boolean(
        previousTx && (previousTx.status === 'paid' || (previousTx.paidAmount || 0) > 0.001)
      );
      const isRevertingPaidStatus = Boolean(previousTx?.status === 'paid' && data.status !== 'paid');

      let allowSettledOverride = false;
      let allowStatusRevert = false;

      if (wasSettled) {
        if (isRevertingPaidStatus) {
          const revertDecision = await authorizeFinanceServerAction('reopen_settled', existingId);
          allowStatusRevert = revertDecision.allowed;
          if (!allowStatusRevert) {
            throw new Error(
              revertDecision.reason ||
                'Sem permissão para voltar/reabrir pagamento já liquidado.'
            );
          }
        }
        const editDecision = await authorizeFinanceServerAction('edit_settled', existingId);
        allowSettledOverride = editDecision.allowed || allowStatusRevert;
      }

      // 1. Protect already-settled transactions unless authorized by Superadmin / Perfis e Permissões
      const editCheck = validateSettledTransactionEdit(previousTx, data, {
        allowSettledOverride,
        allowStatusRevert,
      });
      if (!editCheck.allowed) {
        throw new Error(editCheck.error);
      }

      // 2. Validate cost allocations sum === posted amount
      const allocCheck = validateCostAllocations(Number(data.amount) || 0, data.costAllocations);
      if (!allocCheck.valid) {
        throw new Error(allocCheck.error);
      }

      // 3. Anti-duplication by sourceEventKey on new creations
      if (!existingId && data.sourceEventKey) {
        const duplicateByEvent = rawTransactions.find(
          (t) => t.status !== 'cancelled' && t.sourceEventKey === data.sourceEventKey
        );
        if (duplicateByEvent) {
          return;
        }
      }

      const id = existingId || generateId('tx');
      const batch = writeBatch(db);
      const txRef = doc(db, 'transactions', id);
      const stamp = actorStamp();
      try {
        const reference = (
          data.reference.trim() ||
          (activeCompany.autoNumbering.enabled ? getNextAutoNumber('transaction') : `TX-${Date.now().toString().slice(-5)}`)
        ).slice(0, 50);

        const netTotal = Math.max(
          0,
          (Number(data.amount) || 0) + (Number(data.interestAmount) || 0) - (Number(data.discountAmount) || 0)
        );
        const computedPaidAmount =
          data.status === 'paid'
            ? netTotal
            : data.status === 'cancelled' || isRevertingPaidStatus
              ? 0
              : Math.min(netTotal, Math.max(0, Number(data.paidAmount) || 0));

        const actorLabel = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
        const auditEntry = {
          id: `aud_${Date.now().toString(36)}`,
          date: new Date().toISOString(),
          actorId: uid,
          actorName: actorLabel,
          action: existingId ? ('edit' as const) : ('create' as const),
          summary: isRevertingPaidStatus
            ? `Pagamento ${reference} voltado para ${data.status} por ${actorLabel} (${(Number(data.amount) || 0).toFixed(2)} €).`
            : wasSettled && existingId
              ? `Pagamento já liquidado ${reference} alterado/editado por ${actorLabel} (${(Number(data.amount) || 0).toFixed(2)} €).`
              : existingId
                ? `Lançamento ${reference} atualizado (${(Number(data.amount) || 0).toFixed(2)} €).`
                : `Lançamento ${reference} criado (${(Number(data.amount) || 0).toFixed(2)} €).`,
        };
        const mergedHistory = [
          ...(data.changeHistory || previousTx?.changeHistory || []),
          auditEntry,
        ].slice(-40);

        const payload = cleanUndefined({
          ...data,
          reference,
          description: data.description.trim().slice(0, 240),
          paidAmount: computedPaidAmount,
          vehiclePlate: data.vehiclePlate?.trim().toUpperCase().slice(0, 24),
          clientName: data.clientName?.trim().slice(0, 140),
          supplierName: data.supplierName?.trim().slice(0, 140),
          driverName: data.driverName?.trim().slice(0, 140),
          contractNumber: data.contractNumber?.trim().slice(0, 60),
          invoiceNumber: data.invoiceNumber?.trim().slice(0, 60),
          receiptNumber: data.receiptNumber?.trim().slice(0, 60),
          approvedBy: data.approvedBy?.trim().slice(0, 120),
          proofUrl: data.proofUrl ? data.proofUrl.slice(0, 380000) : undefined,
          proofName: data.proofName?.trim().slice(0, 140),
          attachments: data.attachments ? data.attachments.slice(-10) : undefined,
          partialPayments: isRevertingPaidStatus
            ? []
            : data.partialPayments
              ? data.partialPayments.slice(-50)
              : undefined,
          renegotiations: data.renegotiations ? data.renegotiations.slice(-30) : undefined,
          costAllocations: data.costAllocations ? data.costAllocations.slice(0, 40) : undefined,
          coveredIntegrationRecordIds: data.coveredIntegrationRecordIds
            ? data.coveredIntegrationRecordIds.slice(0, 200)
            : undefined,
          reconciledLineIds: data.reconciledLineIds ? data.reconciledLineIds.slice(0, 30) : undefined,
          changeHistory: mergedHistory,
          sourceEventKey: data.sourceEventKey?.trim().slice(0, 120),
          reversalReason: data.reversalReason?.trim().slice(0, 300),
          notes: data.notes?.trim().slice(0, 1000),
          ...stamp,
        });

        if (existingId) {
          const updatePayload: Record<string, unknown> = { ...payload };
          if (isRevertingPaidStatus) {
            updatePayload.paidDate = deleteField();
          }
          batch.update(txRef, updatePayload);
        } else {
          batch.set(txRef, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        const prevSettled = previousTx
          ? previousTx.status === 'paid'
            ? Math.max(0, previousTx.amount + (previousTx.interestAmount || 0) - (previousTx.discountAmount || 0))
            : previousTx.status === 'cancelled'
              ? 0
              : previousTx.paidAmount || 0
          : 0;
        const prevImpact =
          previousTx && previousTx.bankAccountId && prevSettled > 0
            ? previousTx.type === 'income'
              ? prevSettled
              : -prevSettled
            : 0;
        const nextImpact =
          data.bankAccountId && computedPaidAmount > 0
            ? data.type === 'income'
              ? computedPaidAmount
              : -computedPaidAmount
            : 0;

        if (previousTx?.bankAccountId && previousTx.bankAccountId === data.bankAccountId) {
          const delta = nextImpact - prevImpact;
          const acc = rawBankAccounts.find((b) => b.id === data.bankAccountId);
          if (acc && Math.abs(delta) > 0.001) {
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance + delta) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          if (previousTx?.bankAccountId && Math.abs(prevImpact) > 0.001) {
            const oldAcc = rawBankAccounts.find((b) => b.id === previousTx.bankAccountId);
            if (oldAcc) {
              batch.update(doc(db, 'bank_accounts', oldAcc.id), {
                currentBalance: Math.round((oldAcc.currentBalance - prevImpact) * 100) / 100,
                updatedAt: serverTimestamp(),
              });
            }
          }
          if (data.bankAccountId && Math.abs(nextImpact) > 0.001) {
            const newAcc = rawBankAccounts.find((b) => b.id === data.bankAccountId);
            if (newAcc) {
              batch.update(doc(db, 'bank_accounts', newAcc.id), {
                currentBalance: Math.round((newAcc.currentBalance + nextImpact) * 100) / 100,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        if (data.vehicleId && data.kmAtTransaction && data.kmAtTransaction > 0) {
          const v = rawVehicles.find((veh) => veh.id === data.vehicleId);
          if (v && data.kmAtTransaction > v.currentKm) {
            batch.update(doc(db, 'vehicles', v.id), {
              currentKm: data.kmAtTransaction,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'finance',
          recordId: id,
          recordLabel: `${reference} — ${data.description.trim()}`,
          action: existingId ? 'update' : 'create',
          before: previousTx as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `transactions/${id}`);
      }
    },
    [uid, rawTransactions, rawBankAccounts, rawVehicles, actorStamp, activeCompany, getNextAutoNumber, writeAuditLog, userProfile, authorizeFinanceServerAction]
  );

  const recordTransactionSettlement = useCallback(
    async (
      transactionId: string,
      input: Omit<SettlementInput, 'actorId' | 'actorName'>
    ): Promise<{
      ok: boolean;
      remainingBalance: number;
      newPaidAmount: number;
      newStatus: Transaction['status'];
      error?: string;
    }> => {
      if (!uid) {
        return { ok: false, remainingBalance: 0, newPaidAmount: 0, newStatus: 'pending', error: 'Sessão inválida.' };
      }
      const authDecision = await authorizeFinanceServerAction('settle', transactionId);
      if (!authDecision.allowed) {
        return {
          ok: false,
          remainingBalance: 0,
          newPaidAmount: 0,
          newStatus: 'pending',
          error: authDecision.reason || 'Sem permissão para liquidar lançamentos.',
        };
      }
      const tx = rawTransactions.find((t) => t.id === transactionId);
      if (!tx) {
        return { ok: false, remainingBalance: 0, newPaidAmount: 0, newStatus: 'pending', error: 'Lançamento não encontrado.' };
      }
      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const result = applyTransactionSettlement(tx, {
        ...input,
        actorId: uid,
        actorName,
      });
      if (!result.valid) {
        return {
          ok: false,
          remainingBalance: result.remainingBalance,
          newPaidAmount: result.newPaidAmount,
          newStatus: result.newStatus,
          error: result.error,
        };
      }

      const batch = writeBatch(db);
      const stamp = actorStamp();
      const targetAccountId = input.bankAccountId || tx.bankAccountId;
      try {
        batch.update(
          doc(db, 'transactions', tx.id),
          cleanUndefined({
            status: result.newStatus,
            paidAmount: result.newPaidAmount,
            paidDate: input.effectiveDate,
            bankAccountId: targetAccountId,
            partialPayments: result.updatedPartialPayments.slice(-50),
            changeHistory: result.updatedChangeHistory.slice(-40),
            proofUrl: input.proofUrl ? input.proofUrl.slice(0, 380000) : tx.proofUrl,
            proofName: input.proofName?.trim().slice(0, 140) || tx.proofName,
            ...stamp,
          })
        );

        if (targetAccountId && Math.abs(result.bankBalanceDelta) > 0.001) {
          const acc = rawBankAccounts.find((b) => b.id === targetAccountId);
          if (acc) {
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance + result.bankBalanceDelta) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'finance',
          recordId: tx.id,
          recordLabel: `${tx.reference} — Liquidação ${result.appliedAmount.toFixed(2)} € (Restante: ${result.remainingBalance.toFixed(2)} €)`,
          action: 'update',
        });

        return {
          ok: true,
          remainingBalance: result.remainingBalance,
          newPaidAmount: result.newPaidAmount,
          newStatus: result.newStatus,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
        return {
          ok: false,
          remainingBalance: result.remainingBalance,
          newPaidAmount: result.newPaidAmount,
          newStatus: result.newStatus,
          error: 'Erro ao gravar liquidação.',
        };
      }
    },
    [uid, rawTransactions, rawBankAccounts, userProfile, actorStamp, authorizeFinanceServerAction, writeAuditLog]
  );

  const reverseOrAdjustTransaction = useCallback(
    async (params: {
      transactionId: string;
      mode: 'reversal' | 'adjustment';
      reason: string;
      adjustmentAmount?: number;
      adjustmentType?: 'income' | 'expense';
      effectiveDate: string;
    }): Promise<{ ok: boolean; counterTransactionId?: string; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const authDecision = await authorizeFinanceServerAction('reverse', params.transactionId);
      if (!authDecision.allowed) {
        return { ok: false, error: authDecision.reason || 'Sem permissão para estornar lançamentos.' };
      }

      const originalTx = rawTransactions.find((t) => t.id === params.transactionId);
      if (!originalTx) return { ok: false, error: 'Lançamento original não encontrado.' };

      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const built = buildAuditableReversalOrAdjustment({
        originalTx,
        mode: params.mode,
        reason: params.reason,
        adjustmentAmount: params.adjustmentAmount,
        adjustmentType: params.adjustmentType,
        effectiveDate: params.effectiveDate,
        actorId: uid,
        actorName,
      });

      if (!built.valid || !built.counterEntry || !built.originalAuditEntry) {
        return { ok: false, error: built.error };
      }

      const counterId = generateId('tx');
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        batch.set(doc(db, 'transactions', counterId), {
          ...cleanUndefined(built.counterEntry),
          ...stamp,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        batch.update(
          doc(db, 'transactions', originalTx.id),
          cleanUndefined({
            reversedByTransactionId: params.mode === 'reversal' ? counterId : originalTx.reversedByTransactionId,
            reversalReason: params.mode === 'reversal' ? params.reason.trim().slice(0, 300) : originalTx.reversalReason,
            changeHistory: [...(originalTx.changeHistory || []), built.originalAuditEntry].slice(-40),
            ...stamp,
          })
        );

        if (originalTx.bankAccountId && Math.abs(built.bankBalanceDelta) > 0.001) {
          const acc = rawBankAccounts.find((b) => b.id === originalTx.bankAccountId);
          if (acc) {
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance + built.bankBalanceDelta) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'finance',
          recordId: originalTx.id,
          recordLabel: `${params.mode === 'reversal' ? 'Estorno' : 'Ajuste'} ${originalTx.reference} → ${built.counterEntry.reference}`,
          action: 'update',
        });

        return { ok: true, counterTransactionId: counterId };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `transactions/${counterId}`);
        return { ok: false, error: 'Erro ao gravar estorno/ajuste auditável.' };
      }
    },
    [uid, rawTransactions, rawBankAccounts, userProfile, actorStamp, authorizeFinanceServerAction, writeAuditLog]
  );

  const reopenSettledTransaction = useCallback(
    async (params: {
      transactionId: string;
      reason: string;
    }): Promise<{ ok: boolean; newStatus?: Transaction['status']; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const cleanReason = params.reason.trim();
      if (cleanReason.length < 3) {
        return { ok: false, error: 'Indique o motivo (mínimo 3 caracteres) para voltar o pagamento.' };
      }

      const authDecision = await authorizeFinanceServerAction('reopen_settled', params.transactionId);
      if (!authDecision.allowed) {
        return {
          ok: false,
          error:
            authDecision.reason ||
            'Sem permissão para voltar/reabrir pagamento já liquidado. Solicite acesso ao Superadministrador em Perfis e Permissões.',
        };
      }

      const originalTx = rawTransactions.find((t) => t.id === params.transactionId);
      if (!originalTx) return { ok: false, error: 'Lançamento financeiro não encontrado.' };

      const prevSettled =
        originalTx.status === 'paid'
          ? Math.max(
              0,
              originalTx.amount + (originalTx.interestAmount || 0) - (originalTx.discountAmount || 0)
            )
          : Math.max(0, Number(originalTx.paidAmount) || 0);

      const todayIso = new Date().toISOString().slice(0, 10);
      const nextStatus: Transaction['status'] =
        originalTx.dueDate && originalTx.dueDate < todayIso ? 'overdue' : 'pending';

      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const auditEntry = {
        id: `aud_${Date.now().toString(36)}_reopen`,
        date: new Date().toISOString(),
        actorId: uid,
        actorName,
        action: 'reverse' as const,
        reason: cleanReason,
        summary: `Pagamento voltado para ${nextStatus === 'overdue' ? 'Em Atraso' : 'Pendente'} (${prevSettled.toFixed(2)} € devolvidos ao saldo em aberto). Motivo: ${cleanReason}`,
      };

      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        batch.update(doc(db, 'transactions', originalTx.id), {
          status: nextStatus,
          paidAmount: 0,
          paidDate: deleteField(),
          partialPayments: [],
          reversedByTransactionId: deleteField(),
          reversalReason: cleanReason.slice(0, 300),
          changeHistory: [...(originalTx.changeHistory || []), auditEntry].slice(-40),
          ...stamp,
        });

        if (originalTx.bankAccountId && prevSettled > 0.001) {
          const acc = rawBankAccounts.find((b) => b.id === originalTx.bankAccountId);
          if (acc) {
            const bankDelta = originalTx.type === 'income' ? -prevSettled : prevSettled;
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance + bankDelta) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'finance',
          recordId: originalTx.id,
          recordLabel: `Voltar Pagamento · ${originalTx.reference} (${prevSettled.toFixed(2)} € → ${nextStatus})`,
          action: 'update',
          before: originalTx as unknown as Record<string, unknown>,
          after: { status: nextStatus, paidAmount: 0, reason: cleanReason },
        });
        return { ok: true, newStatus: nextStatus };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `transactions/${originalTx.id}`);
        return { ok: false, error: 'Erro ao voltar pagamento para pendente na base de dados.' };
      }
    },
    [uid, rawTransactions, rawBankAccounts, userProfile, actorStamp, authorizeFinanceServerAction, writeAuditLog]
  );

  const consolidateSupplierFuelInvoice = useCallback(
    async (params: {
      supplierName: string;
      supplierId?: string;
      invoiceNumber: string;
      invoiceDate: string;
      dueDate: string;
      competenceDate?: string;
      invoiceTotalAmount?: number;
      vatRate?: number;
      bankAccountId?: string;
      category?: 'fuel' | 'tolls';
      movements: FuelMovementItem[];
    }): Promise<{ ok: boolean; payableId?: string; coveredCount: number; error?: string }> => {
      if (!uid) return { ok: false, coveredCount: 0, error: 'Sessão inválida.' };
      const authDecision = await authorizeFinanceServerAction('create');
      if (!authDecision.allowed) {
        return { ok: false, coveredCount: 0, error: authDecision.reason || 'Sem permissão para criar lançamentos.' };
      }

      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const consolidated = consolidateFuelInvoiceWithMovements({
        ...params,
        existingTransactions: rawTransactions,
        actorName,
      });

      if (!consolidated.valid || !consolidated.payable) {
        return { ok: false, coveredCount: 0, error: consolidated.error };
      }

      const payableId = generateId('tx');
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        batch.set(doc(db, 'transactions', payableId), {
          ...cleanUndefined(consolidated.payable),
          ...stamp,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        // Mark covered imported PRIO/GALP/Via Verde movements as matched so they are NOT posted separately as duplicate payables/costs!
        for (const movId of consolidated.coveredMovementIds) {
          const existsInInt = rawIntegrationRecords.some((r) => r.id === movId);
          if (existsInInt) {
            batch.update(doc(db, 'integration_records', movId), {
              matchStatus: 'matched',
              linkedTransactionId: payableId,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'finance',
          recordId: payableId,
          recordLabel: `Consolidação ${params.supplierName} ${params.invoiceNumber} (${consolidated.coveredMovementIds.length} abastecimentos)`,
          action: 'create',
        });

        return { ok: true, payableId, coveredCount: consolidated.coveredMovementIds.length };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `transactions/${payableId}`);
        return { ok: false, coveredCount: 0, error: 'Erro ao consolidar fatura de combustível.' };
      }
    },
    [uid, rawTransactions, rawIntegrationRecords, userProfile, actorStamp, authorizeFinanceServerAction, writeAuditLog]
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      const prev = rawTransactions.find((t) => t.id === id);
      await softDeleteHelper(
        'transactions',
        id,
        prev ? `${prev.reference} — ${prev.description}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawTransactions, softDeleteHelper]
  );

  const saveTvdeEarning = useCallback(
    async (
      data: Omit<TvdeEarning, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      autoPostIncome = false
    ) => {
      if (!uid) return;
      const id = existingId || generateId('tvde');
      const prev = existingId ? rawTvdeEarnings.find((e) => e.id === existingId) : undefined;
      const batch = writeBatch(db);
      const ref = doc(db, 'tvde_earnings', id);
      const stamp = actorStamp();
      try {
        const payload = cleanUndefined({
          ...data,
          driverName: data.driverName.trim().slice(0, 140),
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          notes: data.notes?.trim().slice(0, 500),
          ...stamp,
        });

        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        if (!existingId && autoPostIncome && data.netAmount > 0) {
          const txId = generateId('tx');
          batch.set(doc(db, 'transactions', txId), {
            reference: `TVDE-${data.platform.toUpperCase()}-${data.periodEnd}`.slice(0, 50),
            type: 'income',
            category: data.platform === 'bolt' ? 'tvde_bolt' : 'tvde_uber',
            description: `Fecho ${data.platform.toUpperCase()} — ${data.driverName} (${data.vehiclePlate})`.slice(0, 240),
            amount: data.netAmount,
            date: data.periodEnd,
            dueDate: data.periodEnd,
            paidDate: data.status === 'settled' ? data.periodEnd : undefined,
            status: data.status === 'settled' ? 'paid' : 'pending',
            paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
            vehicleId: data.vehicleId,
            vehiclePlate: data.vehiclePlate,
            clientId: data.driverId,
            clientName: data.driverName,
            companyId: activeCompany.id,
            ownerId: uid,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `${data.platform.toUpperCase()} — ${data.driverName} (${data.vehiclePlate})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `tvde_earnings/${id}`);
      }
    },
    [uid, rawTvdeEarnings, actorStamp, activeCompany, writeAuditLog]
  );

  const deleteTvdeEarning = useCallback(
    async (id: string) => {
      const prev = rawTvdeEarnings.find((e) => e.id === id);
      await softDeleteHelper(
        'tvde_earnings',
        id,
        prev ? `${prev.platform.toUpperCase()} — ${prev.driverName}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawTvdeEarnings, softDeleteHelper]
  );

  const saveDocument = useCallback(
    async (data: Omit<FleetDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => {
      if (!uid) return;
      const id = existingId || generateId('doc');
      const prev = existingId ? rawDocuments.find((d) => d.id === existingId) : undefined;
      const ref = doc(db, 'documents', id);
      try {
        const payload = cleanUndefined({
          ...data,
          title: data.title.trim().slice(0, 140),
          entityLabel: data.entityLabel.trim().slice(0, 140),
          documentNumber: data.documentNumber?.trim().slice(0, 80),
          provider: data.provider?.trim().slice(0, 120),
          notes: data.notes?.trim().slice(0, 600),
          ...actorStamp(),
        });
        if (existingId) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'documents',
          recordId: id,
          recordLabel: `${data.title.trim()} (${data.entityLabel.trim()})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `documents/${id}`);
      }
    },
    [uid, rawDocuments, actorStamp, writeAuditLog]
  );

  const deleteDocument = useCallback(
    async (id: string) => {
      const prev = rawDocuments.find((d) => d.id === id);
      await softDeleteHelper(
        'documents',
        id,
        prev?.title || id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawDocuments, softDeleteHelper]
  );

  const saveMaintenance = useCallback(
    async (
      data: Omit<MaintenanceOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      autoPostExpense = false
    ) => {
      if (!uid) return;
      const id = existingId || generateId('mnt');
      const prev = existingId ? rawMaintenances.find((m) => m.id === existingId) : undefined;
      const batch = writeBatch(db);
      const ref = doc(db, 'maintenances', id);
      const stamp = actorStamp();
      const orderNum =
        data.orderNumber?.trim() ||
        prev?.orderNumber ||
        `OS-${new Date().getFullYear()}-${String(rawMaintenances.length + 1).padStart(4, '0')}`;

      try {
        // Handle stock parts: apply once (out) and return unused back to stock (in)
        const updatedPartsUsed = (data.partsUsed || []).map((line) => {
          const prevLine = prev?.partsUsed?.find((pl) => pl.id === line.id);
          const stockItem = line.partId ? rawStockParts.find((p) => p.id === line.partId) : undefined;
          const isOperational =
            data.status !== 'quote' &&
            data.status !== 'cancelled' &&
            data.status !== 'open' &&
            data.status !== 'waiting_approval';

          // Return previously deducted quantity back to stock
          const prevReturned = Number(prevLine?.returnedQty) || 0;
          const nextReturned =
            line.stockStatus === 'returned' ? line.quantity : Math.min(line.quantity, Number(line.returnedQty) || 0);
          const deltaReturn = Math.max(0, nextReturned - prevReturned);

          if (stockItem && prevLine?.deductedFromStock && deltaReturn > 0) {
            const prevQty = stockItem.currentQty;
            const newQty = Math.round((prevQty + deltaReturn) * 1000) / 1000;
            const unitCost = line.unitCost || stockItem.avgUnitCost;
            batch.update(doc(db, 'stock_parts', stockItem.id), {
              currentQty: newQty,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
            const mvId = generateId('smv');
            batch.set(doc(db, 'stock_movements', mvId), {
              ...cleanUndefined({
                partId: stockItem.id,
                partSku: stockItem.sku,
                partName: stockItem.name,
                movementType: 'in',
                date: data.exitDate || data.entryDate,
                quantity: deltaReturn,
                unitCost,
                totalCost: Math.round(deltaReturn * unitCost * 100) / 100,
                previousQty: prevQty,
                newQty,
                newAvgCost: stockItem.avgUnitCost,
                referenceType: 'work_order',
                referenceId: id,
                referenceLabel: orderNum,
                vehicleId: data.vehicleId,
                vehiclePlate: data.vehiclePlate.trim().toUpperCase(),
                notes: `Devolução de peça não utilizada da Ordem ${orderNum}`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            return {
              ...line,
              returnedQty: nextReturned,
              stockStatus: nextReturned >= line.quantity ? ('returned' as const) : ('applied' as const),
              deductedFromStock: true,
            };
          }

          // Deduct newly applied part from stock ONCE
          if (
            stockItem &&
            !line.deductedFromStock &&
            line.quantity > 0 &&
            line.stockStatus !== 'returned' &&
            (line.stockStatus === 'applied' || isOperational)
          ) {
            const prevQty = stockItem.currentQty;
            const newQty = Math.max(0, Math.round((prevQty - line.quantity) * 1000) / 1000);
            const unitCost = line.unitCost || stockItem.avgUnitCost;
            batch.update(doc(db, 'stock_parts', stockItem.id), {
              currentQty: newQty,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
            const mvId = generateId('smv');
            batch.set(doc(db, 'stock_movements', mvId), {
              ...cleanUndefined({
                partId: stockItem.id,
                partSku: stockItem.sku,
                partName: stockItem.name,
                movementType: 'out',
                date: data.entryDate,
                quantity: line.quantity,
                unitCost,
                totalCost: Math.round(line.quantity * unitCost * 100) / 100,
                previousQty: prevQty,
                newQty,
                newAvgCost: stockItem.avgUnitCost,
                referenceType: 'work_order',
                referenceId: id,
                referenceLabel: orderNum,
                vehicleId: data.vehicleId,
                vehiclePlate: data.vehiclePlate.trim().toUpperCase(),
                notes: `Consumo em Ordem de Oficina ${orderNum}`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            return { ...line, deductedFromStock: true, stockStatus: 'applied' as const };
          }
          return line;
        });

        const totals = computeWorkshopOrderTotals({
          partsUsed: updatedPartsUsed,
          serviceLines: data.serviceLines,
          laborHours: data.laborHours,
          laborRate: data.laborRate,
          quoteAmount: data.quoteAmount,
        });
        const effectiveCost = totals.totalGross > 0 ? totals.totalGross : data.cost;

        const v = rawVehicles.find((veh) => veh.id === data.vehicleId);
        const accountingRouting = resolveWorkshopAccountingAndSeminovosRouting({
          order: {
            ...(data as MaintenanceOrder),
            id,
            orderNumber: orderNum,
            partsUsed: updatedPartsUsed,
            cost: effectiveCost,
          },
          vehicle: v,
          existingTransactions: rawTransactions,
          existingSupplierInvoices: rawSupplierInvoices,
          existingSeminovosDeals: rawVehicleSales,
        });

        let linkedTxId =
          accountingRouting.existingPayableTransactionId ||
          data.linkedTransactionId ||
          prev?.linkedTransactionId;

        // Single AP guard: never create a duplicate AP when already linked to a Compras invoice or internal stock
        if (
          autoPostExpense &&
          accountingRouting.shouldCreatePayable &&
          !linkedTxId &&
          effectiveCost > 0 &&
          data.status !== 'quote' &&
          data.status !== 'cancelled'
        ) {
          const txId = generateId('tx');
          linkedTxId = txId;
          const vatRate = activeCompany.taxRate ?? 23;
          const netAmount = Math.round((effectiveCost / (1 + vatRate / 100)) * 100) / 100;
          const vatAmount = Math.round((effectiveCost - netAmount) * 100) / 100;
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `${orderNum}-${data.vehiclePlate}`.slice(0, 50),
              type: 'expense',
              category: data.type === 'tires' ? 'tires' : 'maintenance',
              description: `Oficina ${orderNum}: ${data.description} (${data.vehiclePlate})`.slice(0, 240),
              amount: effectiveCost,
              netAmount,
              vatAmount,
              vatRate,
              date: data.entryDate,
              competenceDate: data.entryDate,
              dueDate: data.exitDate || data.entryDate,
              paidDate: data.status === 'completed' ? data.exitDate || data.entryDate : undefined,
              status: data.status === 'completed' ? 'paid' : 'pending',
              paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
              vehicleId: data.vehicleId,
              vehiclePlate: data.vehiclePlate.trim().toUpperCase(),
              supplierId: data.supplierId,
              supplierName: data.supplierName || data.workshop,
              costCenterId: data.costCenterId,
              costCenterName: data.costCenterName,
              operationType: 'workshop',
              linkedMaintenanceId: id,
              kmAtTransaction: data.exitKm || data.entryKm || data.kmAtService,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        // Route preparation cost to Seminovos card without generating a second AP
        const linkedSeminovosDealId = data.linkedSeminovosDealId || accountingRouting.seminovosDealId;
        if (linkedSeminovosDealId) {
          const deal = rawVehicleSales.find((d) => d.id === linkedSeminovosDealId);
          if (deal) {
            const nextLinkedIds = Array.from(new Set([...(deal.linkedMaintenanceIds || []), id]));
            batch.update(doc(db, 'vehicle_sales', deal.id), {
              linkedMaintenanceIds: nextLinkedIds,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const payload = cleanUndefined({
          ...data,
          orderNumber: orderNum,
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          description: data.description.trim().slice(0, 240),
          workshop: data.workshop?.trim().slice(0, 120),
          mechanicName: data.mechanicName?.trim().slice(0, 120),
          partsUsed: updatedPartsUsed.length > 0 ? updatedPartsUsed : undefined,
          partsCost: totals.partsGross || data.partsCost,
          laborCost: totals.internalLaborGross || data.laborCost,
          externalServicesCost: totals.externalServicesGross || data.externalServicesCost,
          vatTotal: totals.totalVat || data.vatTotal,
          cost: effectiveCost,
          linkedTransactionId: linkedTxId,
          linkedSeminovosDealId,
          notes: data.notes?.trim().slice(0, 1200),
          ...stamp,
        });

        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        if (v) {
          const isOpenImmobilizing =
            data.immobilizesVehicle !== false &&
            !['completed', 'cancelled', 'quote'].includes(data.status);
          const isClosing = data.status === 'completed' || data.status === 'cancelled';

          let nextStatus = v.status;
          const vehiclePatch: Record<string, unknown> = {
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          };

          if (isOpenImmobilizing && v.status !== 'for_sale' && v.status !== 'sold') {
            nextStatus = 'maintenance';
            vehiclePatch.workshopBlockedByOrderId = id;
            vehiclePatch.workshopBlockedFrom = data.entryDate;
            vehiclePatch.workshopBlockedUntil = data.estimatedCompletionDate || data.entryDate;
          } else if (isClosing) {
            // Release ONLY the block created by this order; preserve other blocks or Seminovos status
            if (!v.workshopBlockedByOrderId || v.workshopBlockedByOrderId === id) {
              vehiclePatch.workshopBlockedByOrderId = deleteField();
              vehiclePatch.workshopBlockedFrom = deleteField();
              vehiclePatch.workshopBlockedUntil = deleteField();
              if (v.status === 'maintenance') {
                nextStatus = 'available';
              }
            }
          }
          vehiclePatch.status = nextStatus;

          const effectiveKm =
            data.status === 'completed'
              ? data.exitKm || data.entryKm || data.kmAtService
              : data.entryKm || data.kmAtService;
          if (effectiveKm && effectiveKm > 0 && !data.kmDiscrepancyFlag) {
            const kmRes = recordVehicleMileageReading({
              vehicle: v,
              km: effectiveKm,
              source: 'workshop',
              recordedBy: stamp.updatedByName,
              recordedByUid: uid,
              dateTime:
                data.status === 'completed' && data.exitDateTime
                  ? new Date(data.exitDateTime).toISOString()
                  : data.entryDateTime
                    ? new Date(data.entryDateTime).toISOString()
                    : data.entryDate
                      ? `${data.entryDate}T12:00:00.000Z`
                      : new Date().toISOString(),
              referenceId: id,
              referenceLabel: orderNum,
              notes: `Oficina ${orderNum}: ${data.description.trim()}`,
              idGenerator: () => generateId('km'),
            });
            vehiclePatch.currentKm = kmRes.nextCurrentKm;
            vehiclePatch.mileageHistory = kmRes.nextHistory;
          }

          // On completed order, automatically update matching smart preventive plans
          if (data.status === 'completed' && effectiveKm && effectiveKm > 0) {
            const updatedPlans = updatePreventivePlansOnOrderClose({
              vehicle: v,
              order: { ...(data as MaintenanceOrder), id, orderNumber: orderNum },
              closedDate: (data.exitDate || data.exitDateTime || data.entryDate).slice(0, 10),
              closedKm: effectiveKm,
            });
            if (updatedPlans.length > 0) {
              vehiclePatch.preventivePlans = updatedPlans;
            }
          }

          if (data.nextServiceKm && data.nextServiceKm > 0) {
            vehiclePatch.nextServiceKm = data.nextServiceKm;
          }
          if (data.nextServiceDate) {
            vehiclePatch.nextServiceDate = data.nextServiceDate;
          }
          batch.update(doc(db, 'vehicles', v.id), vehiclePatch);
        }

        await batch.commit();
        await writeAuditLog({
          module: 'maintenance',
          recordId: id,
          recordLabel: `${orderNum} · ${data.vehiclePlate} — ${data.description.trim()}`,
          action: existingId ? 'update' : 'create',
          vehiclePlate: data.vehiclePlate.trim().toUpperCase(),
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `maintenances/${id}`);
      }
    },
    [
      uid,
      rawMaintenances,
      rawVehicles,
      rawStockParts,
      rawTransactions,
      rawSupplierInvoices,
      rawVehicleSales,
      actorStamp,
      activeCompany,
      writeAuditLog,
    ]
  );

  const deleteMaintenance = useCallback(
    async (id: string) => {
      const prev = rawMaintenances.find((m) => m.id === id);
      await softDeleteHelper(
        'maintenances',
        id,
        prev ? `${prev.vehiclePlate} — ${prev.description}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawMaintenances, softDeleteHelper]
  );

  // ==================== CLIENT EVENTS (SINISTROS & MULTAS) ====================
  const saveClientEvent = useCallback(
    async (
      data: Omit<ClientEvent, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      autoPostFinance = false
    ) => {
      if (!uid) return;
      const id = existingId || generateId('cev');
      const prev = existingId ? rawClientEvents.find((e) => e.id === existingId) : undefined;
      const batch = writeBatch(db);
      const ref = doc(db, 'client_events', id);
      const stamp = actorStamp();
      try {
        const payload = cleanUndefined({
          ...data,
          clientName: data.clientName.trim().slice(0, 160),
          vehiclePlate: data.vehiclePlate?.trim().toUpperCase().slice(0, 24),
          title: data.title.trim().slice(0, 180),
          reference: data.reference?.trim().slice(0, 80),
          amount: Math.max(0, Number(data.amount) || 0),
          notes: data.notes?.trim().slice(0, 1000),
          ...stamp,
        });
        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        if (!existingId && autoPostFinance && data.amount > 0) {
          const txId = generateId('tx');
          batch.set(doc(db, 'transactions', txId), {
            reference: `${data.eventType === 'fine' ? 'MULTA' : 'SIN'}-${data.date}`.slice(0, 50),
            type: 'income',
            category: 'other',
            description: `${data.eventType === 'fine' ? 'Reembolso Multa' : 'Franquia / Sinistro'}: ${data.title} (${data.clientName})`.slice(0, 240),
            amount: Math.max(0, Number(data.amount) || 0),
            date: data.date,
            dueDate: data.date,
            paidDate: data.status === 'paid' ? data.date : undefined,
            status: data.status === 'paid' ? 'paid' : 'pending',
            paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
            vehicleId: data.vehicleId || undefined,
            vehiclePlate: data.vehiclePlate || undefined,
            clientId: data.clientId,
            clientName: data.clientName,
            companyId: activeCompany.id,
            ownerId: uid,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'clients',
          recordId: id,
          recordLabel: `${data.eventType === 'fine' ? 'Multa' : 'Sinistro'}: ${data.title} (${data.clientName})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `client_events/${id}`);
      }
    },
    [uid, rawClientEvents, actorStamp, activeCompany, writeAuditLog]
  );

  const deleteClientEvent = useCallback(
    async (id: string) => {
      const prev = rawClientEvents.find((e) => e.id === id);
      await softDeleteHelper(
        'client_events',
        id,
        prev ? `${prev.title} (${prev.clientName})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawClientEvents, softDeleteHelper]
  );

  // ==================== TVDE DRIVER VEHICLE ASSIGNMENTS (DATE & TIME HISTORY) ====================
  const assignDriverVehicle = useCallback(
    async (data: {
      driverId: string;
      driverName: string;
      vehicleId: string;
      vehiclePlate: string;
      startDateTime: string;
      startKm?: number;
      notes?: string;
    }) => {
      if (!uid) return;
      // Section 20 HARD RULE: Block TVDE vehicle handover without valid TVDE or Uber Eats coverage
      const tvdeCov = checkVehicleInsuranceCoverage(data.vehicleId, 'tvde');
      const eatsCov = checkVehicleInsuranceCoverage(data.vehicleId, 'uber_eats');
      if (!tvdeCov.valid && !eatsCov.valid) {
        throw new Error(
          tvdeCov.reason ||
            'Entrega bloqueada: a viatura não tem seguro TVDE ou Uber Eats válido para associação ao motorista.'
        );
      }
      // Pessoas e Empresas HARD RULE: Block driver vehicle assignment when driver's license is missing/expired or lacks category B
      const driverDocCheck = checkDriverDocumentsForHandover(data.driverId, {
        operation: 'driver_assignment',
        operationDate: data.startDateTime.slice(0, 10),
        driverWillDrive: true,
        requiredCategory: 'B',
      });
      if (!driverDocCheck.allowed) {
        throw new Error(
          driverDocCheck.blockingReasons.join(' ') ||
            'Atribuição bloqueada: Carta de Condução do motorista em falta ou vencida.'
        );
      }
      const id = generateId('dva');
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        // Close any currently active assignments for this driver
        const activePrev = rawDriverAssignments.filter(
          (a) => !a.deletedAt && a.driverId === data.driverId && a.active
        );
        for (const old of activePrev) {
          batch.update(doc(db, 'driver_vehicle_assignments', old.id), {
            active: false,
            endDateTime: data.startDateTime,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        const payload = cleanUndefined({
          driverId: data.driverId,
          driverName: data.driverName.trim().slice(0, 160),
          vehicleId: data.vehicleId,
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          startDateTime: data.startDateTime.slice(0, 40),
          startKm: data.startKm !== undefined ? Number(data.startKm) || 0 : undefined,
          active: true,
          notes: data.notes?.trim().slice(0, 600),
          ...stamp,
        });
        batch.set(doc(db, 'driver_vehicle_assignments', id), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        // Update driver's current vehicle reference
        const drv = rawClients.find((c) => c.id === data.driverId);
        if (drv) {
          batch.update(doc(db, 'clients', drv.id), {
            tvdeProfile: {
              ...(drv.tvdeProfile || {}),
              currentVehicleId: data.vehicleId,
              currentVehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
            },
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `Viatura ${data.vehiclePlate} → ${data.driverName} (${data.startDateTime})`,
          action: 'create',
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `driver_vehicle_assignments/${id}`);
      }
    },
    [uid, rawDriverAssignments, rawClients, actorStamp, writeAuditLog, checkVehicleInsuranceCoverage, checkDriverDocumentsForHandover]
  );

  const endDriverVehicleAssignment = useCallback(
    async (assignmentId: string, endDateTime: string, endKm?: number) => {
      if (!uid) return;
      const existing = rawDriverAssignments.find((a) => a.id === assignmentId);
      if (!existing) return;
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        const updatePayload = cleanUndefined({
          active: false,
          endDateTime: endDateTime.slice(0, 40),
          endKm: endKm !== undefined ? Number(endKm) || 0 : undefined,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'driver_vehicle_assignments', assignmentId), updatePayload);

        const drv = rawClients.find((c) => c.id === existing.driverId);
        if (drv && drv.tvdeProfile?.currentVehicleId === existing.vehicleId) {
          batch.update(doc(db, 'clients', drv.id), {
            tvdeProfile: {
              ...(drv.tvdeProfile || {}),
              currentVehicleId: '',
              currentVehiclePlate: '',
            },
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'tvde',
          recordId: assignmentId,
          recordLabel: `Fim associação ${existing.vehiclePlate} · ${existing.driverName}`,
          action: 'update',
          before: existing as unknown as Record<string, unknown>,
          after: { active: false, endDateTime, endKm },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `driver_vehicle_assignments/${assignmentId}`);
      }
    },
    [uid, rawDriverAssignments, rawClients, actorStamp, writeAuditLog]
  );

  const deleteDriverVehicleAssignment = useCallback(
    async (id: string) => {
      const prev = rawDriverAssignments.find((a) => a.id === id);
      await softDeleteHelper(
        'driver_vehicle_assignments',
        id,
        prev ? `${prev.driverName} → ${prev.vehiclePlate}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawDriverAssignments, softDeleteHelper]
  );

  // ==================== SECTION 18B: LIVRETE DIGITAL TVDE (CONTROLO DE HORAS) ====================
  const startDriverWorkActivity = useCallback(
    async (params: {
      driverId: string;
      driverName: string;
      driverUserId?: string;
      driverNif?: string;
      cmtvdeNumber?: string;
      vehicleId?: string;
      vehiclePlate?: string;
      activity: DriverWorkActivity;
      startKm?: number;
      locationLabel?: string;
      notes?: string;
      source?: DriverWorkLogSource;
    }): Promise<string> => {
      if (!uid) throw new Error('Utilizador não autenticado.');
      const nowIso = new Date().toISOString();
      const nowMs = Date.parse(nowIso);
      const id = generateId('dwl');

      const linkedUser = users.find((u) => u.linkedDriverId === params.driverId);
      const resolvedDriverUserId =
        params.driverUserId || linkedUser?.uid || (!isAdmin ? uid : undefined);

      const cleanStartKm =
        typeof params.startKm === 'number' && Number.isFinite(params.startKm) && params.startKm >= 0
          ? Math.round(params.startKm)
          : undefined;

      try {
        const batch = writeBatch(db);
        const openLogs = rawDriverWorkLogs.filter(
          (l) => !l.deletedAt && !l.endAt && l.driverId === params.driverId
        );

        for (const openLog of openLogs) {
          const startMs = Date.parse(openLog.startAt);
          const durationMinutes = Number.isFinite(startMs)
            ? Math.max(1, Math.round((nowMs - startMs) / 60000))
            : 1;
          const closePayload = cleanUndefined({
            endAt: nowIso,
            durationMinutes,
            endKm:
              cleanStartKm !== undefined &&
              (openLog.startKm === undefined || cleanStartKm >= openLog.startKm) &&
              openLog.vehicleId === params.vehicleId
                ? cleanStartKm
                : undefined,
            ...actorStamp(),
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'driver_work_logs', openLog.id), closePayload);
        }

        const newPayload = cleanUndefined({
          driverId: params.driverId,
          driverName: params.driverName.trim().slice(0, 160),
          driverUserId: resolvedDriverUserId,
          driverNif: params.driverNif?.trim().slice(0, 40),
          cmtvdeNumber: params.cmtvdeNumber?.trim().slice(0, 60),
          vehicleId: params.vehicleId,
          vehiclePlate: params.vehiclePlate?.trim().toUpperCase().slice(0, 32),
          activity: params.activity,
          startAt: nowIso,
          startKm: cleanStartKm,
          locationLabel: params.locationLabel?.trim().slice(0, 160),
          notes: params.notes?.trim().slice(0, 1000),
          source: params.source || 'driver_app',
          ownerId: uid,
          ...actorStamp(),
          companyId: activeCompany.id,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'driver_work_logs', id), newPayload);
        await batch.commit();

        // Update vehicle odometer if higher and caller has fleet edit access
        if (params.vehicleId && cleanStartKm !== undefined && (isAdmin || hasPermission('vehicles', 'edit'))) {
          const veh = rawVehicles.find((v) => v.id === params.vehicleId);
          if (veh && cleanStartKm > (veh.currentKm || 0)) {
            updateDoc(doc(db, 'vehicles', veh.id), {
              currentKm: cleanStartKm,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }

        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `Livrete ${params.driverName} · ${params.activity}${params.vehiclePlate ? ` (${params.vehiclePlate})` : ''}`,
          action: 'create',
          after: { activity: params.activity, vehiclePlate: params.vehiclePlate, startKm: cleanStartKm },
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `driver_work_logs/${id}`);
        throw err;
      }
    },
    [uid, users, isAdmin, rawDriverWorkLogs, rawVehicles, activeCompany.id, actorStamp, hasPermission, writeAuditLog]
  );

  const stopDriverWorkActivity = useCallback(
    async (params: { logId: string; endKm?: number; notes?: string }): Promise<void> => {
      if (!uid) throw new Error('Utilizador não autenticado.');
      const existing = rawDriverWorkLogs.find((l) => l.id === params.logId);
      if (!existing) throw new Error('Registo de atividade não encontrado.');

      const nowIso = new Date().toISOString();
      const nowMs = Date.parse(nowIso);
      const startMs = Date.parse(existing.startAt);
      const durationMinutes = Number.isFinite(startMs)
        ? Math.max(1, Math.round((nowMs - startMs) / 60000))
        : 1;
      const cleanEndKm =
        typeof params.endKm === 'number' && Number.isFinite(params.endKm) && params.endKm >= 0
          ? Math.round(params.endKm)
          : undefined;

      try {
        const updatePayload = cleanUndefined({
          endAt: nowIso,
          durationMinutes,
          endKm: cleanEndKm,
          notes: params.notes !== undefined ? params.notes.trim().slice(0, 1000) : existing.notes,
          ...actorStamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'driver_work_logs', params.logId), updatePayload);

        if (existing.vehicleId && cleanEndKm !== undefined && (isAdmin || hasPermission('vehicles', 'edit'))) {
          const veh = rawVehicles.find((v) => v.id === existing.vehicleId);
          if (veh && cleanEndKm > (veh.currentKm || 0)) {
            updateDoc(doc(db, 'vehicles', veh.id), {
              currentKm: cleanEndKm,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }
        }

        await writeAuditLog({
          module: 'tvde',
          recordId: params.logId,
          recordLabel: `Fim turno ${existing.driverName} · ${existing.activity}`,
          action: 'update',
          before: { endAt: existing.endAt, endKm: existing.endKm },
          after: { endAt: nowIso, durationMinutes, endKm: cleanEndKm },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `driver_work_logs/${params.logId}`);
        throw err;
      }
    },
    [uid, rawDriverWorkLogs, rawVehicles, isAdmin, actorStamp, hasPermission, writeAuditLog]
  );

  const saveManualDriverWorkLog = useCallback(
    async (
      data: Omit<DriverWorkLog, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) throw new Error('Utilizador não autenticado.');
      const id = existingId || generateId('dwl');
      const prev = existingId ? rawDriverWorkLogs.find((l) => l.id === existingId) : undefined;
      const linkedUser = users.find((u) => u.linkedDriverId === data.driverId);

      const startMs = Date.parse(data.startAt);
      const endMs = data.endAt ? Date.parse(data.endAt) : NaN;
      if (!Number.isFinite(startMs)) throw new Error('Data/hora de início inválida.');
      if (data.endAt && (!Number.isFinite(endMs) || endMs < startMs)) {
        throw new Error('A hora de fim deve ser igual ou posterior à hora de início.');
      }
      const durationMinutes =
        data.endAt && Number.isFinite(endMs)
          ? Math.max(1, Math.round((endMs - startMs) / 60000))
          : data.durationMinutes;

      const actorName = userProfile?.displayName || user?.email || 'Administrador';
      const payload = cleanUndefined({
        driverId: data.driverId,
        driverName: data.driverName.trim().slice(0, 160),
        driverUserId: data.driverUserId || prev?.driverUserId || linkedUser?.uid,
        driverNif: data.driverNif?.trim().slice(0, 40),
        cmtvdeNumber: data.cmtvdeNumber?.trim().slice(0, 60),
        vehicleId: data.vehicleId,
        vehiclePlate: data.vehiclePlate?.trim().toUpperCase().slice(0, 32),
        activity: data.activity,
        startAt: data.startAt,
        endAt: data.endAt,
        durationMinutes,
        startKm: typeof data.startKm === 'number' && Number.isFinite(data.startKm) && data.startKm >= 0 ? Math.round(data.startKm) : undefined,
        endKm: typeof data.endKm === 'number' && Number.isFinite(data.endKm) && data.endKm >= 0 ? Math.round(data.endKm) : undefined,
        locationLabel: data.locationLabel?.trim().slice(0, 160),
        notes: data.notes?.trim().slice(0, 1000),
        source: existingId ? 'admin_rectification' : data.source || 'admin_manual',
        editedBy: uid,
        editedByName: actorName.slice(0, 120),
        editedReason: data.editedReason?.trim().slice(0, 400),
        ...actorStamp(),
        companyId: data.companyId || activeCompany.id,
        updatedAt: serverTimestamp(),
      });

      try {
        if (existingId) {
          await updateDoc(doc(db, 'driver_work_logs', id), payload);
        } else {
          await setDoc(doc(db, 'driver_work_logs', id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `${existingId ? 'Retificação' : 'Lançamento'} Livrete ${data.driverName} (${data.activity})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `driver_work_logs/${id}`);
        throw err;
      }
    },
    [uid, users, userProfile?.displayName, user?.email, rawDriverWorkLogs, activeCompany.id, actorStamp, writeAuditLog]
  );

  const deleteDriverWorkLog = useCallback(
    async (id: string) => {
      const prev = rawDriverWorkLogs.find((l) => l.id === id);
      await softDeleteHelper(
        'driver_work_logs',
        id,
        prev ? `Livrete ${prev.driverName} (${prev.activity})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawDriverWorkLogs, softDeleteHelper]
  );

  // ==================== SECTION 19: ACERTO SEMANAL AUTOMÁTICO TVDE ====================
  const saveDriverSettlement = useCallback(
    async (
      data: Omit<DriverSettlement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      autoPostFinance = false
    ): Promise<string> => {
      if (!uid) return '';
      const prev = existingId ? rawDriverSettlements.find((s) => s.id === existingId) : undefined;
      if (prev?.weekClosed) {
        throw new Error(
          'Esta semana já foi fechada. Para alterar valores, solicite primeiro a Reabertura mediante autorização.'
        );
      }
      const id = existingId || generateId('set');
      const batch = writeBatch(db);
      const ref = doc(db, 'driver_settlements', id);
      const stamp = actorStamp();
      try {
        const settlementNumber =
          data.settlementNumber?.trim() ||
          prev?.settlementNumber ||
          `ACT-${new Date().getFullYear()}-${String(rawDriverSettlements.length + 1).padStart(4, '0')}`;

        const payableNow = Number(data.netSettlement || 0) + Number(data.previousBalance || 0);
        let linkedTransactionId = data.linkedTransactionId || prev?.linkedTransactionId;

        if (!linkedTransactionId && autoPostFinance && Math.abs(payableNow) > 0.01) {
          const txId = generateId('tx');
          linkedTransactionId = txId;
          const isToDriver = payableNow > 0;
          const absAmount = Math.round(Math.abs(payableNow) * 100) / 100;
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `${settlementNumber}`.slice(0, 50),
              type: isToDriver ? 'expense' : 'income',
              category: isToDriver ? 'salary' : 'services',
              description: `Acerto TVDE ${settlementNumber} (${data.periodStart} a ${data.periodEnd}) — ${data.driverName}`.slice(0, 240),
              amount: absAmount,
              date: data.periodEnd,
              competenceDate: data.periodEnd,
              dueDate: data.periodEnd,
              paidDate: data.status === 'settled' ? data.periodEnd : undefined,
              status: data.status === 'settled' ? 'paid' : 'pending',
              paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
              vehicleId: data.vehicleId || undefined,
              vehiclePlate: data.vehiclePlate || undefined,
              clientId: data.driverId,
              clientName: data.driverName,
              driverId: data.driverId,
              driverName: data.driverName,
              operationType: 'tvde',
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        const payload = cleanUndefined({
          ...data,
          settlementNumber: settlementNumber.slice(0, 50),
          driverName: data.driverName.trim().slice(0, 160),
          vehiclePlate: data.vehiclePlate?.trim().toUpperCase().slice(0, 24),
          adjustmentsNote: data.adjustmentsNote?.trim().slice(0, 400),
          linkedFineIds: data.linkedFineIds ? data.linkedFineIds.slice(0, 40) : undefined,
          paymentHistory: data.paymentHistory ? data.paymentHistory.slice(0, 40) : prev?.paymentHistory,
          approvalStatus: data.approvalStatus || prev?.approvalStatus || 'pending',
          weekClosed: data.weekClosed ?? prev?.weekClosed ?? false,
          linkedTransactionId,
          notes: data.notes?.trim().slice(0, 1000),
          ...stamp,
        });

        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Sync driver's accumulatedBalance
        const drv = rawClients.find((c) => c.id === data.driverId);
        if (drv) {
          batch.update(doc(db, 'clients', drv.id), {
            tvdeProfile: {
              ...(drv.tvdeProfile || {}),
              accumulatedBalance: Math.round((Number(data.newBalance) || 0) * 100) / 100,
            },
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        // Mark approved traffic fines as charged in this settlement
        if (data.linkedFineIds && data.linkedFineIds.length > 0) {
          for (const fineId of data.linkedFineIds) {
            const fine = rawTrafficFinesTolls.find((f) => f.id === fineId && !f.deletedAt);
            if (fine && !fine.chargedInSettlementId) {
              const nextHistory = [
                ...(fine.history || []),
                {
                  id: generateId('hist'),
                  date: new Date().toISOString(),
                  action: 'Descontada em Acerto TVDE',
                  actorName: stamp.updatedByName,
                  details: `Incluída no acerto ${settlementNumber} (${data.periodStart} a ${data.periodEnd})`,
                },
              ].slice(-60);
              batch.update(doc(db, 'traffic_fines_tolls', fine.id), {
                status: 'charged_to_driver',
                chargedInSettlementId: id,
                history: nextHistory,
                updatedBy: stamp.updatedBy,
                updatedByName: stamp.updatedByName,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `Acerto ${settlementNumber} · ${data.driverName} (${data.periodStart} → ${data.periodEnd})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `driver_settlements/${id}`);
        return id;
      }
    },
    [uid, rawDriverSettlements, rawClients, rawTrafficFinesTolls, actorStamp, activeCompany, writeAuditLog]
  );

  const approveDriverSettlement = useCallback(
    async (id: string) => {
      if (!uid) return;
      const prev = rawDriverSettlements.find((s) => s.id === id);
      if (!prev) return;
      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'driver_settlements', id), {
          approvalStatus: 'approved',
          approvedBy: stamp.updatedByName,
          approvedAt: nowIso,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `Aprovação Acerto ${prev.settlementNumber || id} — ${prev.driverName}`,
          action: 'update',
          before: { approvalStatus: prev.approvalStatus || 'pending' },
          after: { approvalStatus: 'approved', approvedBy: stamp.updatedByName, approvedAt: nowIso },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `driver_settlements/${id}`);
      }
    },
    [uid, rawDriverSettlements, actorStamp, writeAuditLog]
  );

  const recordDriverSettlementPayment = useCallback(
    async (
      settlement: DriverSettlement,
      payment: {
        date: string;
        amount: number;
        direction: 'paid_to_driver' | 'received_from_driver';
        method: PaymentMethod;
        bankAccountId?: string;
        reference?: string;
        notes?: string;
      }
    ) => {
      if (!uid) return;
      if (settlement.weekClosed) {
        throw new Error('Semana fechada. Reabra mediante autorização para registar novos pagamentos.');
      }
      const amt = Math.round(Math.max(0, Number(payment.amount) || 0) * 100) / 100;
      if (amt <= 0) return;

      const stamp = actorStamp();
      const batch = writeBatch(db);
      const txId = generateId('tx');
      const nowIso = new Date().toISOString();

      try {
        const isToDriver = payment.direction === 'paid_to_driver';
        // Post transaction in Finance
        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: (payment.reference?.trim() || `${settlement.settlementNumber || 'ACT'}-PG`).slice(0, 50),
            type: isToDriver ? 'expense' : 'income',
            category: isToDriver ? 'salary' : 'services',
            description: `${isToDriver ? 'Pagamento Acerto TVDE' : 'Recebimento Saldo Motorista'} ${settlement.periodStart} a ${settlement.periodEnd} — ${settlement.driverName}`.slice(0, 240),
            amount: amt,
            paidAmount: amt,
            date: payment.date,
            competenceDate: settlement.periodEnd,
            dueDate: payment.date,
            paidDate: payment.date,
            status: 'paid',
            paymentMethod: payment.method,
            bankAccountId: payment.bankAccountId || undefined,
            vehicleId: settlement.vehicleId || undefined,
            vehiclePlate: settlement.vehiclePlate || undefined,
            clientId: settlement.driverId,
            clientName: settlement.driverName,
            driverId: settlement.driverId,
            driverName: settlement.driverName,
            operationType: 'tvde',
            notes: payment.notes?.trim().slice(0, 600),
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        // Update Bank Account balance if selected
        if (payment.bankAccountId) {
          const bank = rawBankAccounts.find((b) => b.id === payment.bankAccountId);
          if (bank) {
            const delta = isToDriver ? -amt : amt;
            batch.update(doc(db, 'bank_accounts', bank.id), {
              currentBalance: Math.round((bank.currentBalance + delta) * 100) / 100,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const newPaymentItem: DriverSettlementPayment = {
          id: generateId('pg'),
          date: payment.date,
          amount: amt,
          direction: payment.direction,
          method: payment.method,
          ...(payment.bankAccountId ? { bankAccountId: payment.bankAccountId } : {}),
          ...(payment.reference?.trim() ? { reference: payment.reference.trim().slice(0, 60) } : {}),
          ...(payment.notes?.trim() ? { notes: payment.notes.trim().slice(0, 240) } : {}),
          transactionId: txId,
          recordedBy: stamp.updatedByName,
          recordedAt: nowIso,
        };

        const nextHistory = [...(settlement.paymentHistory || []), newPaymentItem].slice(-40);
        // Signed payment impact on driver balance:
        // Positive net+prev means company owes driver; paying driver reduces balance toward 0.
        // Negative net+prev means driver owes company; receiving from driver increases balance toward 0.
        const signedDelta = isToDriver ? -amt : amt;
        const nextNewBalance = Math.round((settlement.newBalance + signedDelta) * 100) / 100;
        const nextPaymentsMade = Math.round((settlement.paymentsMade + amt) * 100) / 100;
        const nextStatus = Math.abs(nextNewBalance) <= 0.05 ? 'settled' : 'open';

        batch.update(doc(db, 'driver_settlements', settlement.id), {
          paymentsMade: nextPaymentsMade,
          newBalance: nextNewBalance,
          status: nextStatus,
          paymentHistory: nextHistory,
          linkedTransactionId: settlement.linkedTransactionId || txId,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });

        // Update driver's accumulated balance
        const drv = rawClients.find((c) => c.id === settlement.driverId);
        if (drv) {
          batch.update(doc(db, 'clients', drv.id), {
            tvdeProfile: {
              ...(drv.tvdeProfile || {}),
              accumulatedBalance: nextNewBalance,
            },
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'tvde',
          recordId: settlement.id,
          recordLabel: `Pagamento Acerto ${settlement.driverName} (${amt})`,
          action: 'update',
          before: { paymentsMade: settlement.paymentsMade, newBalance: settlement.newBalance, status: settlement.status },
          after: { paymentsMade: nextPaymentsMade, newBalance: nextNewBalance, status: nextStatus, txId },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `driver_settlements/${settlement.id}`);
      }
    },
    [uid, rawBankAccounts, rawClients, actorStamp, writeAuditLog]
  );

  const closeDriverSettlementWeek = useCallback(
    async (id: string) => {
      if (!uid) return;
      const prev = rawDriverSettlements.find((s) => s.id === id);
      if (!prev) return;
      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'driver_settlements', id), {
          weekClosed: true,
          closedBy: stamp.updatedByName,
          closedAt: nowIso,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `Fecho Semanal ${prev.settlementNumber || id} — ${prev.driverName}`,
          action: 'update',
          before: { weekClosed: false },
          after: { weekClosed: true, closedBy: stamp.updatedByName, closedAt: nowIso },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `driver_settlements/${id}`);
      }
    },
    [uid, rawDriverSettlements, actorStamp, writeAuditLog]
  );

  const reopenDriverSettlementWeek = useCallback(
    async (id: string, reason: string) => {
      if (!uid) return;
      const prev = rawDriverSettlements.find((s) => s.id === id);
      if (!prev) return;
      const trimmedReason = reason.trim();
      if (!trimmedReason) {
        throw new Error('É obrigatório indicar o motivo da reabertura autorizada.');
      }
      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'driver_settlements', id), {
          weekClosed: false,
          reopenReason: trimmedReason.slice(0, 400),
          reopenedBy: stamp.updatedByName,
          reopenedAt: nowIso,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: 'tvde',
          recordId: id,
          recordLabel: `Reabertura Autorizada ${prev.settlementNumber || id} — ${prev.driverName}`,
          action: 'update',
          before: { weekClosed: true },
          after: { weekClosed: false, reopenReason: trimmedReason, reopenedBy: stamp.updatedByName },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `driver_settlements/${id}`);
      }
    },
    [uid, rawDriverSettlements, actorStamp, writeAuditLog]
  );

  const deleteDriverSettlement = useCallback(
    async (id: string) => {
      const prev = rawDriverSettlements.find((s) => s.id === id);
      if (prev?.weekClosed) {
        throw new Error('Não é possível eliminar um acerto de semana fechada. Reabra primeiro mediante autorização.');
      }
      await softDeleteHelper(
        'driver_settlements',
        id,
        prev ? `Acerto ${prev.driverName} (${prev.periodStart})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawDriverSettlements, softDeleteHelper]
  );

  // ==================== VEHICLE MOVEMENTS & DIGITAL INSPECTIONS ====================
  const saveVehicleMovement = useCallback(
    async (
      data: Omit<VehicleMovement, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!uid) return;
      const id = existingId || generateId('mov');
      const prev = existingId ? rawVehicleMovements.find((m) => m.id === existingId) : undefined;
      const ref = doc(db, 'vehicle_movements', id);
      try {
        const payload = cleanUndefined({
          ...data,
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          contractNumber: data.contractNumber?.trim().slice(0, 40),
          clientName: data.clientName?.trim().slice(0, 160),
          location: data.location?.trim().slice(0, 180),
          notes: data.notes?.trim().slice(0, 600),
          ...actorStamp(),
        });
        if (existingId) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'vehicles',
          recordId: id,
          recordLabel: `Movimento ${data.vehiclePlate} (${data.movementType})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `vehicle_movements/${id}`);
      }
    },
    [uid, rawVehicleMovements, actorStamp, writeAuditLog]
  );

  const deleteVehicleMovement = useCallback(
    async (id: string) => {
      const prev = rawVehicleMovements.find((m) => m.id === id);
      await softDeleteHelper(
        'vehicle_movements',
        id,
        prev ? `Movimento ${prev.vehiclePlate}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawVehicleMovements, softDeleteHelper]
  );

  const authorizeInspectionServerAction = useCallback(
    async (
      action: InspectionAttachmentAction,
      targetId?: string
    ): Promise<{ allowed: boolean; reason?: string }> => {
      if (!auth.currentUser) {
        return { allowed: false, reason: 'Sessão não autenticada.' };
      }
      try {
        const idToken = await auth.currentUser.getIdToken();
        const resp = await fetch('/api/inspections/attachments/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action,
            inspectionId: targetId,
            roleId: userProfile?.role || 'employee',
            customRoles,
            active: userProfile?.active ?? true,
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as {
          allowed?: boolean;
          reason?: string;
          error?: string;
        };
        if (resp.status === 401 || resp.status === 403 || body.allowed === false) {
          return {
            allowed: false,
            reason:
              body.reason ||
              body.error ||
              'Acesso negado pelo servidor para esta operação em vistorias/anexos.',
          };
        }
        return { allowed: true };
      } catch {
        const fallback = evaluateInspectionServerPermission({
          uid: auth.currentUser.uid,
          email: auth.currentUser.email || undefined,
          isBootstrappedSuperAdmin: isSuperAdmin,
          roleId: userProfile?.role || 'employee',
          customRoles,
          active: userProfile?.active ?? true,
          action,
        });
        return { allowed: fallback.allowed, reason: fallback.reason };
      }
    },
    [userProfile?.role, userProfile?.active, customRoles, isSuperAdmin]
  );

  const saveInspection = useCallback(
    async (
      data: Omit<VehicleInspection, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const prev = existingId ? rawInspections.find((i) => i.id === existingId) : undefined;
      const isSignedImmutable = Boolean(prev?.signedAt && prev?.status === 'completed');

      // Server-side RBAC check when adding/updating media or creating inspections
      const addGate = await authorizeInspectionServerAction('add', existingId);
      if (!addGate.allowed && !isSignedImmutable) {
        throw new Error(addGate.reason || 'Acesso negado para criar ou alterar vistorias e anexos.');
      }

      // Section 20 HARD RULE: Block completed vehicle delivery inspection without valid insurance coverage
      if (data.inspectionType === 'delivery' && data.status === 'completed' && !isSignedImmutable) {
        const linkedContract = data.contractId
          ? contracts.find((c) => c.id === data.contractId)
          : undefined;
        const requiredUsage: InsuranceUsageType =
          linkedContract?.type === 'tvde' || linkedContract?.type === 'tvde_work'
            ? 'tvde'
            : linkedContract?.type === 'uber_eats'
              ? 'uber_eats'
              : data.driverId && !data.clientId
                ? 'tvde'
                : 'rent_a_car';
        const coverage = checkVehicleInsuranceCoverage(data.vehicleId, requiredUsage);
        if (!coverage.valid) {
          throw new Error(coverage.reason || 'Entrega bloqueada: seguro inválido para a utilização pretendida.');
        }

        // Pessoas e Empresas HARD RULE: Block completed vehicle delivery inspection if driver/client license is missing or expired
        const targetDriverId = data.driverId || data.clientId;
        if (targetDriverId && linkedContract?.driverWillDrive !== false) {
          const docCheck = checkDriverDocumentsForHandover(targetDriverId, {
            operation: 'delivery',
            operationDate: (data.dateTime || new Date().toISOString()).slice(0, 10),
            rentalEndDate: linkedContract?.endDate,
            driverWillDrive: true,
            requiredCategory: linkedContract?.requiredLicenseCategory || 'B',
          });
          if (!docCheck.allowed) {
            throw new Error(
              docCheck.blockingReasons.join(' ') ||
                'Vistoria de entrega bloqueada: atualize a Carta de Condução antes de entregar a viatura.'
            );
          }
        }
      }
      const id = existingId || generateId('insp');
      const batch = writeBatch(db);
      const ref = doc(db, 'inspections', id);
      const stamp = actorStamp();
      try {
        const inspectionNumber = (
          (isSignedImmutable && prev ? prev.inspectionNumber : data.inspectionNumber).trim() ||
          `VST-${new Date().getFullYear()}-${String(rawInspections.length + 1).padStart(4, '0')}`
        ).slice(0, 40);

        // Capture immutable vehicle snapshot on inspection (preserve original once signed/completed)
        const veh = rawVehicles.find((v) => v.id === (isSignedImmutable && prev ? prev.vehicleId : data.vehicleId));
        const inspectionVehicleSnapshot: VehicleDocumentSnapshot | undefined =
          prev?.signedAt && prev.vehicleSnapshot
            ? prev.vehicleSnapshot
            : data.vehicleSnapshot ||
              (veh ? buildVehicleSnapshot(veh, data.signedAt || data.dateTime || new Date().toISOString()) : undefined);

        // Compute kmDriven for return inspections matching the same plate/vehicle delivery first (supports substitutions!)
        const linkedDelivery =
          data.inspectionType === 'return'
            ? rawInspections.find((i) => i.id === data.linkedDeliveryId) ||
              (data.contractId
                ? rawInspections.find(
                    (i) =>
                      i.contractId === data.contractId &&
                      i.vehicleId === data.vehicleId &&
                      i.inspectionType === 'delivery' &&
                      !i.supersededById
                  ) ||
                  rawInspections.find(
                    (i) =>
                      i.contractId === data.contractId &&
                      i.inspectionType === 'delivery' &&
                      !i.supersededById
                  )
                : undefined)
            : undefined;
        const linkedContractForKm = data.contractId
          ? rawContracts.find((c) => c.id === data.contractId)
          : undefined;
        const deliveryStartKm =
          linkedDelivery?.odometerKm ?? linkedContractForKm?.startKm;
        const effectiveOdometerKm = isSignedImmutable && prev ? prev.odometerKm : data.odometerKm;
        const computedReturnKmDriven =
          data.inspectionType === 'return' &&
          deliveryStartKm !== undefined &&
          effectiveOdometerKm >= deliveryStartKm
            ? effectiveOdometerKm - deliveryStartKm
            : data.kmDriven;

        const effectiveSignedAt =
          isSignedImmutable && prev
            ? prev.signedAt
            : data.signedAt ||
              (data.status === 'completed' && (data.clientSignatureUrl || data.staffSignatureUrl)
                ? new Date().toISOString()
                : undefined);

        const effectiveDamageMarkers = isSignedImmutable && prev ? prev.damageMarkers : data.damageMarkers || [];
        const effectiveViewPhotos = isSignedImmutable && prev ? prev.viewPhotos : data.viewPhotos;
        const effectiveWalkaroundVideos = isSignedImmutable && prev ? prev.walkaroundVideos : data.walkaroundVideos;

        const signedSnapshotHash =
          isSignedImmutable && prev?.signedSnapshotHash
            ? prev.signedSnapshotHash
            : effectiveSignedAt
              ? computeInspectionSignatureHash({
                  inspectionNumber,
                  vehiclePlate: (isSignedImmutable && prev ? prev.vehiclePlate : data.vehiclePlate)
                    .trim()
                    .toUpperCase(),
                  odometerKm: effectiveOdometerKm,
                  fuelLevelPct: isSignedImmutable && prev ? prev.fuelLevelPct : data.fuelLevelPct,
                  damageMarkers: effectiveDamageMarkers,
                  signedAt: effectiveSignedAt,
                })
              : undefined;

        const payload = cleanUndefined({
          ...(isSignedImmutable && prev ? prev : data),
          // Administrative post-sign fields can still be updated safely (charges, PDF timestamp, superseding pointer)
          chargeProposals: data.chargeProposals ? data.chargeProposals.slice(0, 20) : prev?.chargeProposals,
          extrasReviewed: data.extrasReviewed ?? prev?.extrasReviewed,
          extrasChargedTransactionId: data.extrasChargedTransactionId ?? prev?.extrasChargedTransactionId,
          pdfExportedAt: data.pdfExportedAt ?? prev?.pdfExportedAt,
          supersededById: data.supersededById ?? prev?.supersededById,
          aiSuggestions: data.aiSuggestions ? data.aiSuggestions.slice(0, 25) : prev?.aiSuggestions,
          aiQualityWarnings: data.aiQualityWarnings ? data.aiQualityWarnings.slice(0, 15) : prev?.aiQualityWarnings,
          aiSummary: data.aiSummary?.trim().slice(0, 600) ?? prev?.aiSummary,
          inspectionNumber,
          version: (isSignedImmutable && prev ? prev.version : data.version) || 1,
          previousVersionId: data.previousVersionId ?? prev?.previousVersionId,
          correctionReason: data.correctionReason?.trim().slice(0, 400) ?? prev?.correctionReason,
          correctedBy: data.correctedBy?.trim().slice(0, 120) ?? prev?.correctedBy,
          correctedAt: data.correctedAt ?? prev?.correctedAt,
          substitutionLeg: data.substitutionLeg ?? prev?.substitutionLeg,
          linkedDeliveryId: linkedDelivery?.id || data.linkedDeliveryId || prev?.linkedDeliveryId,
          vehiclePlate: (isSignedImmutable && prev ? prev.vehiclePlate : data.vehiclePlate)
            .trim()
            .toUpperCase()
            .slice(0, 24),
          vehicleSnapshot: inspectionVehicleSnapshot,
          odometerKm: effectiveOdometerKm,
          kmDriven: computedReturnKmDriven,
          contractNumber: (isSignedImmutable && prev ? prev.contractNumber : data.contractNumber)
            ?.trim()
            .slice(0, 40),
          clientName: (isSignedImmutable && prev ? prev.clientName : data.clientName)
            ?.trim()
            .slice(0, 160),
          driverName: (isSignedImmutable && prev ? prev.driverName : data.driverName)
            ?.trim()
            .slice(0, 160),
          staffName: (isSignedImmutable && prev ? prev.staffName : data.staffName).trim().slice(0, 120),
          locationAddress: (isSignedImmutable && prev ? prev.locationAddress : data.locationAddress)
            ?.trim()
            .slice(0, 240),
          damageMarkers: effectiveDamageMarkers.slice(0, 35),
          viewPhotos: effectiveViewPhotos ? effectiveViewPhotos.slice(0, 24) : undefined,
          walkaroundVideos: effectiveWalkaroundVideos ? effectiveWalkaroundVideos.slice(0, 10) : undefined,
          observations: (isSignedImmutable && prev ? prev.observations : data.observations)
            ?.trim()
            .slice(0, 2000),
          clientSignatureUrl:
            isSignedImmutable && prev
              ? prev.clientSignatureUrl
              : data.clientSignatureUrl
                ? data.clientSignatureUrl.slice(0, 180000)
                : undefined,
          staffSignatureUrl:
            isSignedImmutable && prev
              ? prev.staffSignatureUrl
              : data.staffSignatureUrl
                ? data.staffSignatureUrl.slice(0, 180000)
                : undefined,
          signedAt: effectiveSignedAt,
          signedSnapshotHash,
          ...stamp,
        });
        delete (payload as Record<string, unknown>).id;
        delete (payload as Record<string, unknown>).ownerId;
        delete (payload as Record<string, unknown>).createdAt;

        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Record mileage reading in vehicle ledger & update currentKm (flagging any lower reading as discrepancy!)
        if (veh && effectiveOdometerKm >= 0 && data.status === 'completed' && !isSignedImmutable) {
          const kmRes = recordVehicleMileageReading({
            vehicle: veh,
            km: effectiveOdometerKm,
            source: data.inspectionType === 'delivery' ? 'delivery_checklist' : 'return_checklist',
            recordedBy: data.staffName || stamp.updatedByName,
            recordedByUid: uid,
            dateTime: data.dateTime || new Date().toISOString(),
            referenceId: id,
            referenceLabel: `${inspectionNumber}${data.contractNumber ? ` (${data.contractNumber})` : ''}`,
            notes: `Vistoria de ${data.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'}${data.substitutionLeg === 'delivery_replacement' ? ' (Viatura Substituta)' : data.substitutionLeg === 'return_original' ? ' (Devolução p/ Troca)' : ''}`,
            idGenerator: () => generateId('km'),
          });
          batch.update(doc(db, 'vehicles', veh.id), {
            currentKm: kmRes.nextCurrentKm,
            mileageHistory: kmRes.nextHistory,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        // Sync linked Contract delivery/return km & kmDriven automatically on completed inspection
        if (linkedContractForKm && data.status === 'completed' && !isSignedImmutable) {
          const contractKmPatch: Record<string, unknown> = {
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          };
          if (data.inspectionType === 'delivery' && data.substitutionLeg !== 'delivery_replacement') {
            contractKmPatch.startKm = effectiveOdometerKm;
          } else if (data.inspectionType === 'return') {
            contractKmPatch.endKm = effectiveOdometerKm;
            if (computedReturnKmDriven !== undefined) {
              contractKmPatch.kmDriven = computedReturnKmDriven;
            }
          }
          batch.update(doc(db, 'contracts', linkedContractForKm.id), contractKmPatch);
        }

        // Log movement on new completed inspection
        if (!existingId && data.status === 'completed') {
          const movId = generateId('mov');
          batch.set(doc(db, 'vehicle_movements', movId), {
            vehicleId: data.vehicleId,
            vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
            movementType: data.inspectionType === 'delivery' ? 'delivery' : 'return',
            dateTime: data.dateTime.slice(0, 40),
            contractId: data.contractId || undefined,
            contractNumber: data.contractNumber || undefined,
            clientId: data.clientId || undefined,
            clientName: data.clientName || data.driverName || undefined,
            km: effectiveOdometerKm,
            location: (data.locationAddress || activeCompany.city || 'Braga').slice(0, 180),
            notes: `Vistoria ${inspectionNumber} (${data.inspectionType === 'delivery' ? 'Entrega' : 'Devolução'}) · ${effectiveDamageMarkers.length} dano(s) registado(s)`.slice(0, 600),
            companyId: activeCompany.id,
            ownerId: uid,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'inspections',
          recordId: id,
          recordLabel: `${inspectionNumber} v${payload.version || 1} — ${payload.vehiclePlate} (${data.inspectionType})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `inspections/${id}`);
        return id;
      }
    },
    [
      uid,
      rawInspections,
      rawVehicles,
      rawContracts,
      contracts,
      actorStamp,
      activeCompany,
      writeAuditLog,
      checkVehicleInsuranceCoverage,
      checkDriverDocumentsForHandover,
      authorizeInspectionServerAction,
    ]
  );

  const createInspectionCorrectionVersion = useCallback(
    async (
      originalInspectionId: string,
      correctionReason: string,
      overrides?: Partial<VehicleInspection>
    ): Promise<string> => {
      if (!uid) throw new Error('Sessão inválida.');
      const addGate = await authorizeInspectionServerAction('add', originalInspectionId);
      if (!addGate.allowed) {
        throw new Error(addGate.reason || 'Acesso negado para criar nova versão corrigida da vistoria.');
      }
      const original = rawInspections.find((i) => i.id === originalInspectionId);
      if (!original) {
        throw new Error('Vistoria original não encontrada.');
      }
      const stamp = actorStamp();
      const draftData = buildInspectionCorrectionVersion({
        original,
        correctedBy: stamp.updatedByName,
        correctionReason,
        overrides,
      });
      const newId = await saveInspection(draftData);
      // Link original version -> supersededById WITHOUT modifying any signed evidence field!
      await updateDoc(doc(db, 'inspections', original.id), {
        supersededById: newId,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        module: 'inspections',
        recordId: newId,
        recordLabel: `${original.inspectionNumber} v${draftData.version || 2} (Correção)`,
        action: 'create',
        after: {
          previousVersionId: original.id,
          correctionReason: correctionReason.trim(),
          correctedBy: stamp.updatedByName,
        },
      });
      return newId;
    },
    [uid, rawInspections, actorStamp, authorizeInspectionServerAction, saveInspection, writeAuditLog]
  );

  const postApprovedInspectionCharge = useCallback(
    async (
      inspectionId: string,
      proposalId: string
    ): Promise<{ ok: boolean; target?: 'finance' | 'deposit'; recordId?: string; reason?: string }> => {
      if (!uid) return { ok: false, reason: 'Sessão inválida.' };
      const ins = rawInspections.find((i) => i.id === inspectionId);
      if (!ins) return { ok: false, reason: 'Vistoria não encontrada.' };
      const proposal = (ins.chargeProposals || []).find((p) => p.id === proposalId);
      if (!proposal) return { ok: false, reason: 'Proposta de cobrança não encontrada.' };

      const gate = canPostInspectionChargeToLedger(proposal);
      if (!gate.allowed) {
        return { ok: false, reason: gate.reason };
      }

      const serverGate = await authorizeInspectionServerAction('approve_charges', inspectionId);
      if (!serverGate.allowed) {
        return {
          ok: false,
          reason:
            serverGate.reason ||
            'Acesso negado: apenas perfis autorizados podem lançar cobranças aprovadas no Financeiro ou na Caução.',
        };
      }

      const stamp = actorStamp();
      const todayIso = new Date().toISOString().slice(0, 10);

      if (proposal.target === 'deposit') {
        const linkedDeposit = deposits.find(
          (d) =>
            (ins.contractId && d.contractId === ins.contractId) ||
            (ins.vehicleId && d.vehicleId === ins.vehicleId && (d.status === 'held' || d.status === 'pre_authorized'))
        );

        if (linkedDeposit) {
          const dedId = generateId('ded');
          const reasonMap: Record<typeof proposal.code, DepositDeductionReason> = {
            damage: 'damage',
            fuel: 'fuel',
            cleaning: 'cleaning',
            extra_km: 'other',
            other: 'other',
          };
          const newDeduction: DepositDeduction = {
            id: dedId,
            reason: reasonMap[proposal.code] || 'other',
            description: `${proposal.label} — ${ins.inspectionNumber}`,
            amount: proposal.amount,
            date: todayIso,
            justification: `${proposal.description} (Aprovado por ${proposal.approvedBy || stamp.updatedByName})`.slice(0, 300),
            linkedInspectionId: ins.id,
          };
          const nextDeductions = [...(linkedDeposit.deductions || []), newDeduction];
          const nextDeducted = Math.round(nextDeductions.reduce((s, d) => s + (d.amount || 0), 0) * 100) / 100;
          const nextRemaining = Math.max(
            0,
            Math.round((linkedDeposit.amount - nextDeducted - (linkedDeposit.refundedAmount || 0)) * 100) / 100
          );
          const nextStatus =
            nextRemaining === 0 && (linkedDeposit.refundedAmount || 0) === 0
              ? 'retained'
              : linkedDeposit.status;
          const nextHistory = [
            ...(linkedDeposit.history || []),
            {
              id: generateId('dh'),
              date: new Date().toISOString(),
              actor: stamp.updatedByName,
              action: 'Desconto Aprovado de Vistoria',
              details: `${proposal.label} (${proposal.amount.toFixed(2)} €) via ${ins.inspectionNumber}.`,
            },
          ];

          await updateDoc(doc(db, 'deposits', linkedDeposit.id), {
            deductions: nextDeductions,
            deductedAmount: nextDeducted,
            remainingAmount: nextRemaining,
            status: nextStatus,
            history: nextHistory,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });

          const nextProposals = (ins.chargeProposals || []).map((p) =>
            p.id === proposalId ? { ...p, postedDepositDeductionId: dedId } : p
          );
          await updateDoc(doc(db, 'inspections', ins.id), {
            chargeProposals: nextProposals,
            extrasReviewed: true,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });

          await writeAuditLog({
            module: 'deposits',
            recordId: linkedDeposit.id,
            recordLabel: `${linkedDeposit.depositNumber} — Desconto ${proposal.label}`,
            action: 'update',
            after: { inspectionId: ins.id, proposalId, amount: proposal.amount, deductionId: dedId },
          });

          return { ok: true, target: 'deposit', recordId: dedId };
        }
      }

      // Post to Financeiro (either target === 'finance' or fallback when contract has no active deposit)
      const txId = generateId('tx');
      const txPayload = cleanUndefined({
        type: 'income',
        category: proposal.code === 'damage' ? 'Danos / Vistoria' : 'Aluguer / Extras Vistoria',
        description: `${proposal.label} · ${ins.vehiclePlate} (${ins.inspectionNumber})`.slice(0, 240),
        amount: proposal.amount,
        date: todayIso,
        dueDate: todayIso,
        status: 'pending',
        paymentMethod: 'transfer',
        vehicleId: ins.vehicleId,
        contractId: ins.contractId,
        clientId: ins.clientId,
        companyId: activeCompany.id,
        notes: `${proposal.description} · Aprovado por ${proposal.approvedBy || stamp.updatedByName}`.slice(0, 500),
        ownerId: uid,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'transactions', txId), txPayload);

      const nextProposals = (ins.chargeProposals || []).map((p) =>
        p.id === proposalId ? { ...p, postedTransactionId: txId } : p
      );
      await updateDoc(doc(db, 'inspections', ins.id), {
        chargeProposals: nextProposals,
        extrasReviewed: true,
        extrasChargedTransactionId: txId,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog({
        module: 'finance',
        recordId: txId,
        recordLabel: `Cobrança Aprovada Vistoria ${ins.inspectionNumber} — ${proposal.label}`,
        action: 'create',
        after: { inspectionId: ins.id, proposalId, amount: proposal.amount, txId },
      });

      return { ok: true, target: 'finance', recordId: txId };
    },
    [uid, rawInspections, deposits, activeCompany.id, actorStamp, authorizeInspectionServerAction, writeAuditLog]
  );

  const deleteInspection = useCallback(
    async (id: string) => {
      const prev = rawInspections.find((i) => i.id === id);
      if (prev?.signedAt) {
        throw new Error('Vistorias assinadas são imutáveis e não podem ser eliminadas. Crie uma nova versão corrigida.');
      }
      await softDeleteHelper(
        'inspections',
        id,
        prev ? `${prev.inspectionNumber} — ${prev.vehiclePlate}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawInspections, softDeleteHelper]
  );

  // ==================== SECTION 11: GESTÃO DE CAUÇÕES ====================
  const saveDeposit = useCallback(
    async (
      data: Omit<DepositRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('dep');
      const prev = existingId ? rawDeposits.find((d) => d.id === existingId) : undefined;
      const batch = writeBatch(db);
      const ref = doc(db, 'deposits', id);
      const stamp = actorStamp();
      try {
        const depositNumber = (
          data.depositNumber.trim() ||
          `CAU-${new Date().getFullYear()}-${String(rawDeposits.length + 1).padStart(4, '0')}`
        ).slice(0, 40);

        const payload = cleanUndefined({
          ...data,
          depositNumber,
          clientName: data.clientName.trim().slice(0, 140),
          vehiclePlate: data.vehiclePlate?.trim().toUpperCase().slice(0, 24),
          contractNumber: data.contractNumber?.trim().slice(0, 60),
          preAuthReference: data.preAuthReference?.trim().slice(0, 80),
          adminApprovedBy: data.adminApprovedBy?.trim().slice(0, 120),
          adminApprovalNotes: data.adminApprovalNotes?.trim().slice(0, 500),
          deductions: data.deductions ? data.deductions.slice(-50) : undefined,
          receipts: data.receipts ? data.receipts.slice(-20) : undefined,
          history: data.history ? data.history.slice(-100) : undefined,
          notes: data.notes?.trim().slice(0, 1000),
          isRefundable: data.isRefundable !== undefined ? data.isRefundable : true,
          ...stamp,
        });

        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Sync bank custody balance only for cash/transfer receipts (not card pre-authorizations)
        // NEVER posts a revenue transaction (refundable deposits are excluded from billing!)
        const prevHeldCash =
          prev && prev.mode === 'receipt' && prev.bankAccountId
            ? Math.max(0, prev.amount - prev.refundedAmount)
            : 0;
        const nextHeldCash =
          data.mode === 'receipt' && data.bankAccountId
            ? Math.max(0, data.amount - data.refundedAmount)
            : 0;

        if (prev?.bankAccountId && prev.bankAccountId === data.bankAccountId) {
          const delta = nextHeldCash - prevHeldCash;
          const acc = rawBankAccounts.find((b) => b.id === data.bankAccountId);
          if (acc && Math.abs(delta) > 0.001) {
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance + delta) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          if (prev?.bankAccountId && prevHeldCash > 0.001) {
            const oldAcc = rawBankAccounts.find((b) => b.id === prev.bankAccountId);
            if (oldAcc) {
              batch.update(doc(db, 'bank_accounts', oldAcc.id), {
                currentBalance: Math.round((oldAcc.currentBalance - prevHeldCash) * 100) / 100,
                updatedAt: serverTimestamp(),
              });
            }
          }
          if (data.bankAccountId && nextHeldCash > 0.001) {
            const newAcc = rawBankAccounts.find((b) => b.id === data.bankAccountId);
            if (newAcc) {
              batch.update(doc(db, 'bank_accounts', newAcc.id), {
                currentBalance: Math.round((newAcc.currentBalance + nextHeldCash) * 100) / 100,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        // Sync linked Contract.depositStatus if linked
        if (data.contractId) {
          const linkedContract = rawContracts.find((c) => c.id === data.contractId);
          if (linkedContract) {
            const mappedStatus =
              data.status === 'refunded'
                ? 'returned'
                : data.status === 'retained' || data.deductedAmount > 0
                  ? 'deducted'
                  : data.status === 'held' || data.status === 'partial_refund'
                    ? 'held'
                    : 'pending';
            batch.update(doc(db, 'contracts', linkedContract.id), {
              depositStatus: mappedStatus,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'deposits',
          recordId: id,
          recordLabel: `${depositNumber} — ${data.clientName.trim()}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `deposits/${id}`);
        return id;
      }
    },
    [uid, rawDeposits, rawBankAccounts, rawContracts, actorStamp, writeAuditLog]
  );

  const deleteDeposit = useCallback(
    async (id: string) => {
      const prev = rawDeposits.find((d) => d.id === id);
      await softDeleteHelper(
        'deposits',
        id,
        prev ? `${prev.depositNumber} — ${prev.clientName}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawDeposits, softDeleteHelper]
  );

  // ==================== SECTION 12: CAIXA, TRANSFERÊNCIAS E CONCILIAÇÃO ====================
  const saveCashSession = useCallback(
    async (
      data: Omit<CashSession, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('cash');
      const prev = existingId ? rawCashSessions.find((s) => s.id === existingId) : undefined;
      const ref = doc(db, 'cash_sessions', id);
      const stamp = actorStamp();
      try {
        const sessionNumber = (
          data.sessionNumber.trim() ||
          `CX-${new Date().getFullYear()}-${String(rawCashSessions.length + 1).padStart(4, '0')}`
        ).slice(0, 40);
        const payload = cleanUndefined({
          ...data,
          sessionNumber,
          accountName: data.accountName.trim().slice(0, 100),
          openedBy: data.openedBy.trim().slice(0, 120),
          closedBy: data.closedBy?.trim().slice(0, 120),
          notes: data.notes?.trim().slice(0, 600),
          ...stamp,
        });
        if (existingId) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'treasury',
          recordId: id,
          recordLabel: `${sessionNumber} — ${data.accountName}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `cash_sessions/${id}`);
        return id;
      }
    },
    [uid, rawCashSessions, actorStamp, writeAuditLog]
  );

  const deleteCashSession = useCallback(
    async (id: string) => {
      const prev = rawCashSessions.find((s) => s.id === id);
      await softDeleteHelper(
        'cash_sessions',
        id,
        prev ? `${prev.sessionNumber} — ${prev.accountName}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawCashSessions, softDeleteHelper]
  );

  const createBankTransfer = useCallback(
    async (data: Omit<BankTransfer, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      if (!uid) return;
      if (data.fromAccountId === data.toAccountId) {
        throw new Error('A conta de origem e a conta de destino devem ser diferentes.');
      }
      const id = generateId('trf');
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        const reference = (data.reference.trim() || `TRF-${Date.now().toString().slice(-6)}`).slice(0, 50);
        const payload = cleanUndefined({
          ...data,
          reference,
          fromAccountName: data.fromAccountName.trim().slice(0, 100),
          toAccountName: data.toAccountName.trim().slice(0, 100),
          notes: data.notes?.trim().slice(0, 500),
          ...stamp,
        });
        batch.set(doc(db, 'bank_transfers', id), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        const fromAcc = rawBankAccounts.find((b) => b.id === data.fromAccountId);
        const toAcc = rawBankAccounts.find((b) => b.id === data.toAccountId);
        if (fromAcc) {
          batch.update(doc(db, 'bank_accounts', fromAcc.id), {
            currentBalance: Math.round((fromAcc.currentBalance - data.amount) * 100) / 100,
            updatedAt: serverTimestamp(),
          });
        }
        if (toAcc) {
          batch.update(doc(db, 'bank_accounts', toAcc.id), {
            currentBalance: Math.round((toAcc.currentBalance + data.amount) * 100) / 100,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'treasury',
          recordId: id,
          recordLabel: `${reference} (${data.fromAccountName} → ${data.toAccountName})`,
          action: 'create',
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `bank_transfers/${id}`);
      }
    },
    [uid, rawBankAccounts, actorStamp, writeAuditLog]
  );

  const deleteBankTransfer = useCallback(
    async (id: string) => {
      const prev = rawBankTransfers.find((t) => t.id === id);
      await softDeleteHelper(
        'bank_transfers',
        id,
        prev ? `${prev.reference} (${prev.fromAccountName} → ${prev.toAccountName})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawBankTransfers, softDeleteHelper]
  );

  const importBankStatementLines = useCallback(
    async (
      lines: Array<Omit<BankStatementLine, 'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>>
    ): Promise<number> => {
      if (!uid || lines.length === 0) return 0;
      const stamp = actorStamp();
      // Guard against duplicate re-import at context level, preserving all existing lines & reconciliations untouched!
      const existingKeys = new Set(
        rawBankStatementLines.map((l) => `${l.bankAccountId}|${l.dedupHash}`)
      );
      const uniqueLines = lines.filter((l) => {
        const k = `${l.bankAccountId}|${l.dedupHash}`;
        if (existingKeys.has(k)) return false;
        existingKeys.add(k);
        return true;
      });
      if (uniqueLines.length === 0) return 0;

      let imported = 0;
      try {
        for (let i = 0; i < uniqueLines.length; i += 150) {
          const slice = uniqueLines.slice(i, i + 150);
          const batch = writeBatch(db);
          for (const line of slice) {
            const id = generateId('bsl');
            const payload = cleanUndefined({
              ...line,
              description: line.description.trim().slice(0, 240),
              fitId: line.fitId?.trim().slice(0, 120),
              dedupHash: line.dedupHash.slice(0, 128),
              importedBatchId: line.importedBatchId.slice(0, 80),
              status: 'unmatched' as const,
              ...stamp,
            });
            batch.set(doc(db, 'bank_statement_lines', id), {
              ...payload,
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            imported++;
          }
          await batch.commit();
        }
        await writeAuditLog({
          module: 'treasury',
          recordId: uniqueLines[0].importedBatchId,
          recordLabel: `Importação Extrato (${imported} linhas ${uniqueLines[0].sourceFormat.toUpperCase()})`,
          action: 'create',
        });
        return imported;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'bank_statement_lines');
        return imported;
      }
    },
    [uid, rawBankStatementLines, actorStamp, writeAuditLog]
  );

  const reconcileBankStatementMulti = useCallback(
    async (params: {
      lineIds: string[];
      transactionIds: string[];
    }): Promise<{
      ok: boolean;
      mode?: 'one_to_one' | 'one_to_many' | 'many_to_one';
      divergenceAmount?: number;
      error?: string;
    }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const selectedLines = rawBankStatementLines.filter((l) => params.lineIds.includes(l.id));
      const selectedTxs = rawTransactions.filter((t) => params.transactionIds.includes(t.id));

      const evalRes = evaluateMultiReconciliation({
        statementLines: selectedLines,
        transactions: selectedTxs,
      });
      if (!evalRes.valid) {
        return { ok: false, error: evalRes.error };
      }

      const batch = writeBatch(db);
      const stamp = actorStamp();
      const refs = selectedTxs.map((t) => t.reference);
      const refSummary = refs.join(', ').slice(0, 60);
      const latestLineDate = [...selectedLines].sort((a, b) => b.date.localeCompare(a.date))[0]?.date;

      try {
        // Update all selected bank statement lines
        for (const line of selectedLines) {
          batch.update(
            doc(db, 'bank_statement_lines', line.id),
            cleanUndefined({
              status: 'matched',
              matchedTransactionId: selectedTxs[0].id,
              matchedTransactionRef: refSummary,
              matchedTransactionIds: selectedTxs.map((t) => t.id),
              matchedTransactionRefs: refs,
              matchedAllocations: evalRes.allocations,
              matchDivergenceAmount: evalRes.divergenceAmount,
              requiresReview: false,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            })
          );
        }

        // Track cumulative bank balance adjustments per account
        const accountDeltas = new Map<string, number>();

        for (const tx of selectedTxs) {
          const netTotal = Math.max(0, tx.amount + (tx.interestAmount || 0) - (tx.discountAmount || 0));
          const targetBankId = tx.bankAccountId || selectedLines[0].bankAccountId;
          const prevLineIds = tx.reconciledLineIds || (tx.reconciledLineId ? [tx.reconciledLineId] : []);
          const mergedLineIds = Array.from(new Set([...prevLineIds, ...selectedLines.map((l) => l.id)])).slice(0, 30);

          const txUpdates: Record<string, unknown> = {
            reconciled: true,
            reconciledLineId: selectedLines[0].id,
            reconciledLineIds: mergedLineIds,
            bankAccountId: targetBankId,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          };

          if (tx.status !== 'paid') {
            const prevPaid = tx.paidAmount || 0;
            const alloc = evalRes.allocations.find((a) => a.transactionId === tx.id);
            const applied =
              evalRes.mode === 'many_to_one'
                ? Math.min(Math.max(0, netTotal - prevPaid), evalRes.statementTotal)
                : Math.max(0, Math.min(netTotal - prevPaid, alloc?.amount ?? netTotal - prevPaid));
            const newPaid = Math.round(Math.min(netTotal, prevPaid + applied) * 100) / 100;
            const fullyPaid = netTotal - newPaid <= 0.01;
            txUpdates.status = fullyPaid ? 'paid' : tx.status;
            txUpdates.paidDate = latestLineDate || selectedLines[0].date;
            txUpdates.paidAmount = newPaid;
            if (targetBankId && applied > 0.001) {
              const delta = tx.type === 'income' ? applied : -applied;
              accountDeltas.set(targetBankId, Math.round(((accountDeltas.get(targetBankId) || 0) + delta) * 100) / 100);
            }
          }

          batch.update(doc(db, 'transactions', tx.id), txUpdates);
        }

        for (const [accId, delta] of accountDeltas.entries()) {
          if (Math.abs(delta) <= 0.001) continue;
          const acc = rawBankAccounts.find((b) => b.id === accId);
          if (acc) {
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance + delta) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'treasury',
          recordId: selectedLines[0].id,
          recordLabel: `Conciliação ${evalRes.mode.toUpperCase()} (${selectedLines.length} extrato ↔ ${refs.join(', ')})`,
          action: 'update',
        });
        return {
          ok: true,
          mode: evalRes.mode,
          divergenceAmount: evalRes.divergenceAmount,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `bank_statement_lines/${selectedLines[0].id}`);
        return { ok: false, error: 'Erro ao gravar conciliação bancária.' };
      }
    },
    [uid, rawBankStatementLines, rawTransactions, rawBankAccounts, actorStamp, writeAuditLog]
  );

  const reconcileBankStatementLine = useCallback(
    async (lineId: string, transactionId: string) => {
      await reconcileBankStatementMulti({ lineIds: [lineId], transactionIds: [transactionId] });
    },
    [reconcileBankStatementMulti]
  );

  const ignoreBankStatementLine = useCallback(
    async (lineId: string) => {
      if (!uid) return;
      const stamp = actorStamp();
      try {
        await updateDoc(doc(db, 'bank_statement_lines', lineId), {
          status: 'ignored',
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `bank_statement_lines/${lineId}`);
      }
    },
    [uid, actorStamp]
  );

  const deleteBankStatementLine = useCallback(
    async (id: string) => {
      const prev = rawBankStatementLines.find((l) => l.id === id);
      await softDeleteHelper(
        'bank_statement_lines',
        id,
        prev ? `${prev.date} — ${prev.description}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawBankStatementLines, softDeleteHelper]
  );

  // ==================== SECTION 13 & 15: ACCOUNTING & INVOICING ====================

  const seedDefaultSncPlan = useCallback(async (): Promise<{
    accountsCreated: number;
    centersCreated: number;
  }> => {
    if (!uid) return { accountsCreated: 0, centersCreated: 0 };
    const existingCodes = new Set(sncAccounts.map((a) => a.code));
    const existingCenters = new Set(costCenters.map((c) => c.code));
    const stamp = actorStamp();
    let accountsCreated = 0;
    let centersCreated = 0;

    try {
      const batch = writeBatch(db);
      for (const acc of DEFAULT_SNC_ACCOUNTS) {
        if (existingCodes.has(acc.code)) continue;
        const id = generateId('snc');
        const payload = cleanUndefined({
          code: acc.code,
          name: acc.name,
          sncClass: acc.sncClass,
          accountType: acc.accountType,
          parentCode: acc.parentCode,
          isSummary: acc.isSummary,
          defaultNature: acc.defaultNature,
          vatTag: acc.vatTag || 'none',
          dreLineKey: acc.dreLineKey,
          accountantValidated: false,
          active: true,
          ...stamp,
        });
        batch.set(doc(db, 'chart_of_accounts', id), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        accountsCreated++;
      }

      for (const cc of DEFAULT_COST_CENTERS) {
        if (existingCenters.has(cc.code)) continue;
        const id = generateId('cc');
        const payload = cleanUndefined({
          code: cc.code,
          name: cc.name,
          kind: cc.kind,
          category: cc.category,
          active: true,
          notes: cc.notes,
          ...stamp,
        });
        batch.set(doc(db, 'cost_centers', id), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        centersCreated++;
      }

      for (const v of vehicles) {
        const vCode = `CC-V-${v.plate.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`.slice(0, 24);
        if (existingCenters.has(vCode) || costCenters.some((c) => c.vehicleId === v.id)) continue;
        const id = generateId('ccv');
        const payload = cleanUndefined({
          code: vCode,
          name: `Viatura ${v.plate} (${v.brand} ${v.model})`.slice(0, 120),
          kind: 'both' as const,
          category: 'vehicle' as const,
          vehicleId: v.id,
          vehiclePlate: v.plate,
          active: true,
          ...stamp,
        });
        batch.set(doc(db, 'cost_centers', id), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        centersCreated++;
      }

      if (accountsCreated + centersCreated > 0) {
        await batch.commit();
        await writeAuditLog({
          module: 'accounting',
          recordId: activeCompany.id,
          recordLabel: `Inicialização SNC PT (${accountsCreated} contas, ${centersCreated} centros)`,
          action: 'create',
        });
      }
      return { accountsCreated, centersCreated };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'chart_of_accounts');
      return { accountsCreated, centersCreated };
    }
  }, [uid, sncAccounts, costCenters, vehicles, activeCompany.id, actorStamp, writeAuditLog]);

  const syncVehicleCostCenters = useCallback(async (): Promise<number> => {
    if (!uid) return 0;
    const existingVehicleIds = new Set(costCenters.map((c) => c.vehicleId).filter(Boolean));
    const existingCodes = new Set(costCenters.map((c) => c.code));
    const stamp = actorStamp();
    let created = 0;
    try {
      const batch = writeBatch(db);
      for (const v of vehicles) {
        const vCode = `CC-V-${v.plate.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`.slice(0, 24);
        if (existingVehicleIds.has(v.id) || existingCodes.has(vCode)) continue;
        const id = generateId('ccv');
        batch.set(doc(db, 'cost_centers', id), {
          ...cleanUndefined({
            code: vCode,
            name: `Viatura ${v.plate} (${v.brand} ${v.model})`.slice(0, 120),
            kind: 'both' as const,
            category: 'vehicle' as const,
            vehicleId: v.id,
            vehiclePlate: v.plate,
            active: true,
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        created++;
      }
      if (created > 0) {
        await batch.commit();
      }
      return created;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'cost_centers');
      return 0;
    }
  }, [uid, costCenters, vehicles, activeCompany.id, actorStamp]);

  const saveSncAccount = useCallback(
    async (
      data: Omit<SncAccount, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('snc');
      const prev = existingId ? rawSncAccounts.find((a) => a.id === existingId) : undefined;
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        code: data.code.trim().slice(0, 24),
        name: data.name.trim().slice(0, 160),
        parentCode: data.parentCode?.trim().slice(0, 24),
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'chart_of_accounts', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'chart_of_accounts', id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await writeAuditLog({
          module: 'accounting',
          recordId: id,
          recordLabel: `Conta SNC ${payload.code} — ${payload.name}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `chart_of_accounts/${id}`
        );
        return id;
      }
    },
    [uid, rawSncAccounts, activeCompany.id, actorStamp, writeAuditLog]
  );

  const deleteSncAccount = useCallback(
    async (id: string) => {
      const prev = rawSncAccounts.find((a) => a.id === id);
      await softDeleteHelper(
        'chart_of_accounts',
        id,
        prev ? `${prev.code} — ${prev.name}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawSncAccounts, softDeleteHelper]
  );

  const saveCostCenter = useCallback(
    async (
      data: Omit<CostCenter, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('cc');
      const prev = existingId ? rawCostCenters.find((c) => c.id === existingId) : undefined;
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        code: data.code.trim().slice(0, 32),
        name: data.name.trim().slice(0, 140),
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'cost_centers', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'cost_centers', id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await writeAuditLog({
          module: 'accounting',
          recordId: id,
          recordLabel: `Centro de Custo ${payload.code} — ${payload.name}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `cost_centers/${id}`
        );
        return id;
      }
    },
    [uid, rawCostCenters, activeCompany.id, actorStamp, writeAuditLog]
  );

  const deleteCostCenter = useCallback(
    async (id: string) => {
      const prev = rawCostCenters.find((c) => c.id === id);
      await softDeleteHelper(
        'cost_centers',
        id,
        prev ? `${prev.code} — ${prev.name}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawCostCenters, softDeleteHelper]
  );

  const saveJournalEntry = useCallback(
    async (
      data: Omit<JournalEntry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const period = data.period || (data.competenceDate || data.date || '').slice(0, 7);
      const yearKey = period.slice(0, 4);
      const lockedPeriod = accountingClosures.find(
        (c) => c.status === 'closed' && (c.period === period || c.period === yearKey)
      );
      if (lockedPeriod && data.journalType !== 'closing') {
        throw new Error(
          `Período contabilístico ${lockedPeriod.period} encontra-se fechado. Reabra o período para efetuar lançamentos.`
        );
      }

      const normalizedLines = data.lines.map((l) => ({
        ...l,
        debit: Math.round((Number(l.debit) || 0) * 100) / 100,
        credit: Math.round((Number(l.credit) || 0) * 100) / 100,
      }));
      const totalDebit =
        Math.round(normalizedLines.reduce((s, l) => s + l.debit, 0) * 100) / 100;
      const totalCredit =
        Math.round(normalizedLines.reduce((s, l) => s + l.credit, 0) * 100) / 100;

      if (normalizedLines.length < 2) {
        throw new Error('O lançamento por partidas dobradas deve conter pelo menos 2 linhas.');
      }
      if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
        throw new Error(
          `Lançamento desequilibrado: Débito (${totalDebit.toFixed(2)}) ≠ Crédito (${totalCredit.toFixed(2)}).`
        );
      }

      const id = existingId || generateId('je');
      const prev = existingId ? rawJournalEntries.find((e) => e.id === existingId) : undefined;
      const stamp = actorStamp();
      const entryNumber =
        (data.entryNumber || '').trim() ||
        `LC-${(data.date || new Date().toISOString().slice(0, 10)).slice(0, 4)}-${String(
          journalEntries.length + 1
        ).padStart(5, '0')}`;

      const payload = cleanUndefined({
        ...data,
        entryNumber: entryNumber.slice(0, 40),
        period: period.slice(0, 16),
        description: data.description.trim().slice(0, 260),
        lines: normalizedLines,
        totalDebit,
        totalCredit: totalDebit,
        ...stamp,
      });

      try {
        if (existingId) {
          await updateDoc(doc(db, 'journal_entries', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'journal_entries', id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await writeAuditLog({
          module: 'accounting',
          recordId: id,
          recordLabel: `${entryNumber} — ${payload.description}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `journal_entries/${id}`
        );
        return id;
      }
    },
    [
      uid,
      accountingClosures,
      rawJournalEntries,
      journalEntries.length,
      activeCompany.id,
      activeBranchId,
      actorStamp,
      writeAuditLog,
    ]
  );

  const reverseJournalEntry = useCallback(
    async (entry: JournalEntry, reason?: string): Promise<string> => {
      if (!uid) return '';
      if (entry.status === 'reversed') {
        throw new Error('Este lançamento já foi estornado.');
      }
      const today = new Date().toISOString().slice(0, 10);
      const revId = generateId('je');
      const revNumber = `EST-${today.slice(0, 4)}-${String(journalEntries.length + 1).padStart(5, '0')}`;
      const stamp = actorStamp();
      const reversedLines = entry.lines.map((l, idx) => ({
        ...l,
        id: `rev_${idx}_${Date.now().toString(36)}`,
        debit: l.credit,
        credit: l.debit,
        memo: `Estorno: ${l.memo || entry.description}`.slice(0, 220),
      }));

      const revPayload = cleanUndefined({
        entryNumber: revNumber,
        date: today,
        competenceDate: entry.competenceDate || today,
        period: (entry.competenceDate || today).slice(0, 7),
        journalType: 'reversal' as const,
        description: `Estorno de ${entry.entryNumber}${reason ? ` — ${reason}` : ''}`.slice(0, 260),
        documentRef: entry.entryNumber,
        sourceModule: 'accounting',
        sourceRecordId: entry.id,
        status: 'posted' as const,
        reversesEntryId: entry.id,
        lines: reversedLines,
        totalDebit: entry.totalCredit,
        totalCredit: entry.totalDebit,
        notes: reason?.slice(0, 1000),
        ...stamp,
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'journal_entries', revId), {
        ...revPayload,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'journal_entries', entry.id), {
        status: 'reversed',
        reversedByEntryId: revId,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        await writeAuditLog({
          module: 'accounting',
          recordId: revId,
          recordLabel: `Estorno ${revNumber} ← ${entry.entryNumber}`,
          action: 'create',
          after: revPayload as Record<string, unknown>,
        });
        return revId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `journal_entries/${revId}`);
        return '';
      }
    },
    [uid, journalEntries.length, activeCompany.id, actorStamp, writeAuditLog]
  );

  const deleteJournalEntry = useCallback(
    async (id: string) => {
      const prev = rawJournalEntries.find((e) => e.id === id);
      await softDeleteHelper(
        'journal_entries',
        id,
        prev ? `${prev.entryNumber} — ${prev.description}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawJournalEntries, softDeleteHelper]
  );

  const saveAccountingClosure = useCallback(
    async (
      data: Omit<AccountingClosure, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('cls');
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'accounting_closures', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'accounting_closures', id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await writeAuditLog({
          module: 'accounting',
          recordId: id,
          recordLabel: `Fecho ${data.closureType === 'annual' ? 'Anual' : 'Mensal'} ${data.period} (${data.status})`,
          action: existingId ? 'update' : 'create',
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `accounting_closures/${id}`
        );
        return id;
      }
    },
    [uid, activeCompany.id, actorStamp, writeAuditLog]
  );

  const deleteAccountingClosure = useCallback(
    async (id: string) => {
      const prev = rawAccountingClosures.find((c) => c.id === id);
      await softDeleteHelper(
        'accounting_closures',
        id,
        prev ? `Fecho ${prev.period}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawAccountingClosures, softDeleteHelper]
  );

  const saveInvoice = useCallback(
    async (
      data: Omit<InvoiceDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      options?: { syncToFinance?: boolean }
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('inv');
      const prev = existingId ? rawInvoices.find((i) => i.id === existingId) : undefined;
      const stamp = actorStamp();

      const seqMatch = Number(data.documentNumber.split('/').pop()) || invoices.length + 1;
      const atcud = data.atcud || buildDemoAtcud(seqMatch);
      const qrPayload =
        data.qrPayload ||
        buildPortugueseQrPayload({
          companyTaxId: activeCompany.taxId || '999999990',
          clientTaxId: data.clientTaxId,
          docType: data.docType,
          status: data.status === 'cancelled' ? 'A' : 'N',
          issueDate: data.issueDate,
          documentNumber: data.documentNumber,
          atcud,
          subtotalNet: data.subtotalNet,
          totalVat: data.totalVat,
          totalGross: data.totalGross,
          fiscalMode: data.fiscalMode,
        });

      // Preserve issued invoice address/NIF immutably; fill latest unified Party address for new invoices
      const linkedInvoiceParty = data.clientId
        ? parties.find((p) => p.linkedClientId === data.clientId || p.id === data.clientId)
        : undefined;
      const isAlreadyIssued = Boolean(prev && prev.status !== 'draft');
      const resolvedInvAddress = isAlreadyIssued
        ? prev?.clientAddress || data.clientAddress
        : data.clientAddress ||
          (linkedInvoiceParty ? formatStructuredAddress(linkedInvoiceParty.address) : undefined);
      const resolvedInvTaxId = isAlreadyIssued
        ? prev?.clientTaxId || data.clientTaxId
        : data.clientTaxId || linkedInvoiceParty?.taxId;

      const payload = cleanUndefined({
        ...data,
        clientAddress: resolvedInvAddress?.trim().slice(0, 280),
        clientTaxId: resolvedInvTaxId?.trim().slice(0, 40),
        atcud,
        qrPayload,
        documentNumber: data.documentNumber.trim().slice(0, 50),
        seriesCode: data.seriesCode.trim().slice(0, 32),
        clientName: data.clientName.trim().slice(0, 160),
        ...stamp,
      });

      const shouldSyncFinance =
        Boolean(options?.syncToFinance) &&
        data.status !== 'draft' &&
        data.status !== 'cancelled' &&
        ['invoice', 'invoice_receipt', 'credit_note', 'debit_note'].includes(data.docType);

      try {
        const batch = writeBatch(db);
        let linkedTransactionId = data.linkedTransactionId || prev?.linkedTransactionId;

        if (shouldSyncFinance) {
          const isCreditNote = data.docType === 'credit_note';
          const txId = linkedTransactionId || generateId('tx');
          linkedTransactionId = txId;
          const isFullyPaid = data.pendingAmount <= 0.01 || data.docType === 'invoice_receipt';
          const txStatus = isFullyPaid ? ('paid' as const) : ('pending' as const);
          const opCategory =
            data.operationType === 'tvde'
              ? ('tvde_uber' as const)
              : data.operationType === 'uber_eats'
                ? ('tvde_eats' as const)
                : data.operationType === 'workshop'
                  ? ('workshop_income' as const)
                  : data.operationType === 'vehicle_sale'
                    ? ('vehicle_sale' as const)
                    : ('rental' as const);
          const avgVatRate =
            data.subtotalNet > 0
              ? Math.round((data.totalVat / data.subtotalNet) * 1000) / 10
              : activeCompany.taxRate || 23;

          const txPayload = cleanUndefined({
            reference: data.documentNumber.slice(0, 50),
            type: isCreditNote ? ('expense' as const) : ('income' as const),
            category: opCategory,
            description: `${INVOICE_DOC_META[data.docType].label} ${data.documentNumber} — ${data.clientName}`.slice(
              0,
              220
            ),
            amount: data.totalGross,
            paidAmount: data.paidAmount,
            date: data.issueDate,
            competenceDate: data.competenceDate || data.issueDate,
            dueDate: data.dueDate || data.issueDate,
            paidDate: isFullyPaid ? data.issueDate : undefined,
            status: txStatus,
            paymentMethod: data.paymentMethod,
            bankAccountId: data.bankAccountId,
            clientId: data.clientId,
            clientName: data.clientName,
            vehicleId: data.vehicleId,
            vehiclePlate: data.vehiclePlate,
            contractId: data.contractId,
            costCenterId: data.costCenterId,
            costCenterName: data.costCenterName,
            operationType: data.operationType,
            invoiceId: id,
            invoiceNumber: data.documentNumber,
            vatRate: avgVatRate,
            netAmount: data.subtotalNet,
            vatAmount: data.totalVat,
            ...stamp,
          });

          const existingTx = rawTransactions.find((t) => t.id === txId);
          if (existingTx) {
            batch.update(doc(db, 'transactions', txId), {
              ...txPayload,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(db, 'transactions', txId), {
              ...txPayload,
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            if (data.paidAmount > 0 && data.bankAccountId) {
              const acc = rawBankAccounts.find((b) => b.id === data.bankAccountId);
              if (acc) {
                const delta = isCreditNote ? -data.paidAmount : data.paidAmount;
                batch.update(doc(db, 'bank_accounts', acc.id), {
                  currentBalance: Math.round((acc.currentBalance + delta) * 100) / 100,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
        }

        const finalInvPayload = cleanUndefined({
          ...payload,
          linkedTransactionId,
        });

        if (existingId) {
          batch.update(doc(db, 'invoices', id), {
            ...finalInvPayload,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'invoices', id), {
            ...finalInvPayload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'invoicing',
          recordId: id,
          recordLabel: `${data.documentNumber} — ${data.clientName}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: finalInvPayload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(
          err,
          existingId ? OperationType.UPDATE : OperationType.CREATE,
          `invoices/${id}`
        );
        return id;
      }
    },
    [
      uid,
      invoices.length,
      rawInvoices,
      rawTransactions,
      rawBankAccounts,
      parties,
      activeCompany,
      activeBranchId,
      actorStamp,
      writeAuditLog,
    ]
  );

  const recordInvoicePayment = useCallback(
    async (
      invoice: InvoiceDocument,
      payment: Omit<InvoicePaymentRecord, 'id'>,
      options?: { issueReceiptDoc?: boolean }
    ) => {
      if (!uid) return;
      const amount = Math.round((Number(payment.amount) || 0) * 100) / 100;
      if (amount <= 0) throw new Error('O valor do pagamento deve ser superior a zero.');

      const stamp = actorStamp();
      const paymentId = generateId('pay');
      const newPaid = Math.min(
        invoice.totalGross,
        Math.round(((invoice.paidAmount || 0) + amount) * 100) / 100
      );
      const newPending = Math.max(0, Math.round((invoice.totalGross - newPaid) * 100) / 100);
      const newStatus = newPending <= 0.01 ? 'paid' : 'partial';

      const batch = writeBatch(db);
      let receiptDocId: string | undefined;
      let receiptNumber: string | undefined;

      if (options?.issueReceiptDoc) {
        receiptDocId = generateId('inv');
        const year = payment.date.slice(0, 4);
        const existingReceipts = invoices.filter((i) => i.docType === 'receipt');
        const seq = existingReceipts.length + 1;
        const seriesCode = `RG ${year}`;
        receiptNumber = `${seriesCode}/${seq}`;
        const atcud = buildDemoAtcud(seq);
        const qrPayload = buildPortugueseQrPayload({
          companyTaxId: activeCompany.taxId || '999999990',
          clientTaxId: invoice.clientTaxId,
          docType: 'receipt',
          status: 'N',
          issueDate: payment.date,
          documentNumber: receiptNumber,
          atcud,
          subtotalNet: amount,
          totalVat: 0,
          totalGross: amount,
          fiscalMode: invoice.fiscalMode,
        });
        const receiptDraft: Omit<InvoiceDocument, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
          docType: 'receipt',
          seriesCode,
          documentNumber: receiptNumber,
          issueDate: payment.date,
          dueDate: payment.date,
          competenceDate: payment.date,
          clientId: invoice.clientId,
          clientName: invoice.clientName,
          clientTaxId: invoice.clientTaxId,
          clientAddress: invoice.clientAddress,
          clientEmail: invoice.clientEmail,
          vehicleId: invoice.vehicleId,
          vehiclePlate: invoice.vehiclePlate,
          contractId: invoice.contractId,
          contractNumber: invoice.contractNumber,
          costCenterId: invoice.costCenterId,
          costCenterName: invoice.costCenterName,
          operationType: invoice.operationType,
          relatedInvoiceId: invoice.id,
          relatedInvoiceNumber: invoice.documentNumber,
          items: [
            {
              id: 'rcpt_1',
              description: `Recebimento referente a ${invoice.documentNumber}`,
              quantity: 1,
              unitPrice: amount,
              discountPct: 0,
              vatRate: 0,
              netTotal: amount,
              vatAmount: 0,
              grossTotal: amount,
            },
          ],
          subtotalNet: amount,
          totalDiscount: 0,
          totalVat: 0,
          totalGross: amount,
          paidAmount: amount,
          pendingAmount: 0,
          status: 'paid',
          paymentMethod: payment.method,
          bankAccountId: payment.bankAccountId || invoice.bankAccountId,
          fiscalMode: invoice.fiscalMode,
          provider: invoice.provider,
          atcud,
          qrPayload,
          atCommunicationStatus: 'demo_not_sent',
          companyId: invoice.companyId || activeCompany.id,
          branchId: invoice.branchId,
        };
        batch.set(doc(db, 'invoices', receiptDocId), {
          ...cleanUndefined({ ...receiptDraft, ...stamp }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }

      const fullPayment: InvoicePaymentRecord = cleanUndefined({
        ...payment,
        id: paymentId,
        amount,
        receiptDocId,
        receiptNumber,
      }) as InvoicePaymentRecord;

      const updatedPayments = [...(invoice.partialPayments || []), fullPayment];

      batch.update(doc(db, 'invoices', invoice.id), {
        paidAmount: newPaid,
        pendingAmount: newPending,
        status: newStatus,
        partialPayments: updatedPayments,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      if (invoice.linkedTransactionId) {
        const linkedTx = rawTransactions.find((t) => t.id === invoice.linkedTransactionId);
        if (linkedTx) {
          batch.update(doc(db, 'transactions', linkedTx.id), {
            paidAmount: newPaid,
            status: newPending <= 0.01 ? 'paid' : 'pending',
            paidDate: newPending <= 0.01 ? payment.date : linkedTx.paidDate || payment.date,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const bankId = payment.bankAccountId || invoice.bankAccountId;
      if (bankId) {
        const acc = rawBankAccounts.find((b) => b.id === bankId);
        if (acc) {
          const isCreditNote = invoice.docType === 'credit_note';
          const delta = isCreditNote ? -amount : amount;
          batch.update(doc(db, 'bank_accounts', acc.id), {
            currentBalance: Math.round((acc.currentBalance + delta) * 100) / 100,
            updatedAt: serverTimestamp(),
          });
        }
      }

      try {
        await batch.commit();
        await writeAuditLog({
          module: 'invoicing',
          recordId: invoice.id,
          recordLabel: `Pagamento ${invoice.documentNumber} (${amount.toFixed(2)})`,
          action: 'update',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `invoices/${invoice.id}`);
      }
    },
    [uid, invoices, rawTransactions, rawBankAccounts, activeCompany, actorStamp, writeAuditLog]
  );

  const deleteInvoice = useCallback(
    async (id: string) => {
      const prev = rawInvoices.find((i) => i.id === id);
      await softDeleteHelper(
        'invoices',
        id,
        prev ? `${prev.documentNumber} — ${prev.clientName}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawInvoices, softDeleteHelper]
  );

  // ==================== SECTION 16: PURCHASING & SUPPLIERS ====================
  const saveSupplier = useCallback(
    async (
      data: Omit<Supplier, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('sup');
      const prev = existingId ? rawSuppliers.find((s) => s.id === existingId) : undefined;
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        code: (data.code || `FOR-${String(suppliers.length + 1).padStart(4, '0')}`).trim().slice(0, 40),
        name: data.name.trim().slice(0, 160),
        nif: data.nif.trim().slice(0, 36),
        rating: Math.min(5, Math.max(1, Number(data.rating) || 4)),
        active: data.active ?? true,
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'suppliers', id), payload);
        } else {
          await setDoc(doc(db, 'suppliers', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'purchasing',
          recordId: id,
          recordLabel: `${payload.code} — ${payload.name}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `suppliers/${id}`);
      }
      return id;
    },
    [uid, rawSuppliers, suppliers.length, actorStamp, writeAuditLog]
  );

  const deleteSupplier = useCallback(
    async (id: string) => {
      const prev = rawSuppliers.find((s) => s.id === id);
      await softDeleteHelper('suppliers', id, prev ? `${prev.code} — ${prev.name}` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawSuppliers, softDeleteHelper]
  );

  const savePurchaseQuote = useCallback(
    async (
      data: Omit<PurchaseQuote, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('rfq');
      const prev = existingId ? rawPurchaseQuotes.find((q) => q.id === existingId) : undefined;
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        quoteNumber: (data.quoteNumber || `COT-${new Date().getFullYear()}-${String(purchaseQuotes.length + 1).padStart(4, '0')}`).trim().slice(0, 40),
        title: data.title.trim().slice(0, 180),
        items: (data.items || []).slice(0, 40),
        offers: (data.offers || []).slice(0, 20),
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'purchase_quotes', id), payload);
        } else {
          await setDoc(doc(db, 'purchase_quotes', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'purchasing',
          recordId: id,
          recordLabel: `${payload.quoteNumber} — ${payload.title}`,
          action: existingId ? 'update' : 'create',
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `purchase_quotes/${id}`);
      }
      return id;
    },
    [uid, rawPurchaseQuotes, purchaseQuotes.length, actorStamp, writeAuditLog]
  );

  const deletePurchaseQuote = useCallback(
    async (id: string) => {
      const prev = rawPurchaseQuotes.find((q) => q.id === id);
      await softDeleteHelper('purchase_quotes', id, prev ? `${prev.quoteNumber} — ${prev.title}` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawPurchaseQuotes, softDeleteHelper]
  );

  const savePurchaseOrder = useCallback(
    async (
      data: Omit<PurchaseOrder, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('po');
      const prev = existingId ? rawPurchaseOrders.find((o) => o.id === existingId) : undefined;
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        orderNumber: (data.orderNumber || `OC-${new Date().getFullYear()}-${String(purchaseOrders.length + 1).padStart(4, '0')}`).trim().slice(0, 40),
        items: (data.items || []).slice(0, 40),
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'purchase_orders', id), payload);
        } else {
          await setDoc(doc(db, 'purchase_orders', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'purchasing',
          recordId: id,
          recordLabel: `${payload.orderNumber} — ${data.supplierName}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `purchase_orders/${id}`);
      }
      return id;
    },
    [uid, rawPurchaseOrders, purchaseOrders.length, actorStamp, writeAuditLog]
  );

  const receivePurchaseOrder = useCallback(
    async (
      order: PurchaseOrder,
      options?: {
        updateStock?: boolean;
        createPayable?: boolean;
        receivedDate?: string;
        receivedByLine?: Record<string, number>;
        notes?: string;
      }
    ) => {
      if (!uid) return;
      const updateStock = options?.updateStock ?? true;
      const createPayable = options?.createPayable ?? true;
      const receivedDate = options?.receivedDate || new Date().toISOString().slice(0, 10);
      const batch = writeBatch(db);
      const stamp = actorStamp();

      // Build partial or full receiving map (default: receive all remaining open quantities)
      const receivedByLine: Record<string, number> = {};
      for (const item of order.items) {
        const already = Number(item.receivedQty) || 0;
        const remaining = Math.max(0, (Number(item.quantity) || 0) - already);
        const requested = options?.receivedByLine
          ? Number(options.receivedByLine[item.id] ?? 0)
          : remaining;
        if (requested > 0) {
          receivedByLine[item.id] = Math.min(remaining, requested);
        }
      }

      const receiptResult = applyPartialGoodsReceipt({
        order,
        receivedDate,
        receivedByLine,
        receivedBy: stamp.updatedByName || 'Equipa SAF',
        stockParts: rawStockParts,
        notes: options?.notes,
      });
      const receivedNowCount = receiptResult.receipt.lines.reduce((s, l) => s + l.receivedQty, 0);

      const poAllStockParts =
        order.items.length > 0 &&
        order.items.every((i) => i.lineCategory === 'stock_part' || Boolean(i.partId || i.updateStock));

      let linkedTxId = order.linkedTransactionId;
      if (createPayable && !linkedTxId && order.totalGross > 0 && receiptResult.updatedOrder.status === 'received') {
        const txId = generateId('tx');
        linkedTxId = txId;
        const supplier = rawSuppliers.find((s) => s.id === order.supplierId);
        const dueDays = supplier?.paymentTerms?.includes('60')
          ? 60
          : supplier?.paymentTerms?.includes('30')
            ? 30
            : supplier?.paymentTerms?.includes('15')
              ? 15
              : 0;
        const dueDateObj = new Date(receivedDate);
        dueDateObj.setDate(dueDateObj.getDate() + dueDays);
        const dueDate = dueDateObj.toISOString().slice(0, 10);
        const vatRate =
          order.subtotalNet > 0 ? Math.round((order.totalVat / order.subtotalNet) * 100) : activeCompany.taxRate ?? 23;

        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: order.orderNumber.slice(0, 50),
            type: 'expense',
            category: poAllStockParts ? 'parts' : 'purchase',
            description: `Receção ${order.orderNumber} — ${order.supplierName}`.slice(0, 240),
            amount: order.totalGross,
            netAmount: order.subtotalNet,
            vatAmount: order.totalVat,
            vatRate,
            date: receivedDate,
            competenceDate: receivedDate,
            dueDate,
            status: 'pending',
            paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
            supplierId: order.supplierId,
            supplierName: order.supplierName,
            vehicleId: order.vehicleId,
            vehiclePlate: order.vehiclePlate,
            costCenterId: order.costCenterId,
            costCenterName: order.costCenterName,
            operationType: order.workOrderId ? 'workshop' : 'other',
            sourceDocType: 'purchase',
            sourceDocId: order.id,
            assetDestination: poAllStockParts && updateStock ? 'stock_inventory' : 'operating_expense',
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }

      // Single stock-in ONLY for quantities confirmed in THIS receipt event!
      if (updateStock && receiptResult.receipt.lines.length > 0) {
        for (const entry of receiptResult.receipt.lines) {
          const item = order.items.find((i) => i.id === entry.lineId);
          if (!item) continue;
          if (!item.partId && !item.updateStock && item.lineCategory !== 'stock_part') continue;
          const existingPart = item.partId
            ? rawStockParts.find((p) => p.id === item.partId)
            : item.sku
              ? rawStockParts.find((p) => p.sku.toLowerCase() === item.sku!.toLowerCase())
              : undefined;
          const qty = entry.receivedQty;
          if (qty <= 0) continue;

          if (existingPart) {
            const prevQty = existingPart.currentQty;
            const newQty = Math.round((prevQty + qty) * 1000) / 1000;
            const newAvgCost =
              newQty > 0
                ? Math.round(((prevQty * existingPart.avgUnitCost + qty * item.unitPrice) / newQty) * 100) / 100
                : item.unitPrice;
            batch.update(doc(db, 'stock_parts', existingPart.id), {
              currentQty: newQty,
              avgUnitCost: newAvgCost,
              lastPurchaseCost: item.unitPrice,
              supplierId: order.supplierId,
              supplierName: order.supplierName,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
            const mvId = generateId('smv');
            batch.set(doc(db, 'stock_movements', mvId), {
              ...cleanUndefined({
                partId: existingPart.id,
                partSku: existingPart.sku,
                partName: existingPart.name,
                movementType: 'in',
                date: receivedDate,
                quantity: qty,
                unitCost: item.unitPrice,
                totalCost: Math.round(qty * item.unitPrice * 100) / 100,
                previousQty: prevQty,
                newQty,
                newAvgCost,
                referenceType: 'purchase_order',
                referenceId: order.id,
                referenceLabel: `${order.orderNumber} (${receiptResult.receipt.id})`,
                vehicleId: item.vehicleId || order.vehicleId,
                vehiclePlate: item.vehiclePlate || order.vehiclePlate,
                notes:
                  receiptResult.remainingOpenUnitsTotal > 0
                    ? `Receção parcial (${qty} un.) da OC ${order.orderNumber} — ${receiptResult.remainingOpenUnitsTotal} un. em aberto`
                    : `Entrada de receção da OC ${order.orderNumber}`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
          } else {
            const newPartId = generateId('prt');
            const sku = (item.sku || `SKU-${Date.now().toString(36).toUpperCase().slice(-5)}`).slice(0, 60);
            batch.set(doc(db, 'stock_parts', newPartId), {
              ...cleanUndefined({
                sku,
                name: item.description.slice(0, 160),
                category: 'other',
                unit: 'un',
                currentQty: qty,
                minStock: 2,
                avgUnitCost: item.unitPrice,
                lastPurchaseCost: item.unitPrice,
                supplierId: order.supplierId,
                supplierName: order.supplierName,
                active: true,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            const mvId = generateId('smv');
            batch.set(doc(db, 'stock_movements', mvId), {
              ...cleanUndefined({
                partId: newPartId,
                partSku: sku,
                partName: item.description.slice(0, 160),
                movementType: 'in',
                date: receivedDate,
                quantity: qty,
                unitCost: item.unitPrice,
                totalCost: Math.round(qty * item.unitPrice * 100) / 100,
                previousQty: 0,
                newQty: qty,
                newAvgCost: item.unitPrice,
                referenceType: 'purchase_order',
                referenceId: order.id,
                referenceLabel: `${order.orderNumber} (${receiptResult.receipt.id})`,
                vehicleId: item.vehicleId || order.vehicleId,
                vehiclePlate: item.vehiclePlate || order.vehiclePlate,
                notes: `Criação e entrada via OC ${order.orderNumber}`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
          }
        }
      }

      const anyStockReceived = updateStock && receiptResult.receipt.lines.length > 0;
      batch.update(doc(db, 'purchase_orders', order.id), {
        ...cleanUndefined({
          status: receiptResult.updatedOrder.status,
          receivedDate,
          items: receiptResult.updatedOrder.items,
          receiptHistory: receiptResult.updatedOrder.receiptHistory,
          stockUpdated: anyStockReceived || order.stockUpdated,
          stockReceived: anyStockReceived || order.stockReceived || order.stockUpdated,
          stockReceivedDate: anyStockReceived ? receivedDate : order.stockReceivedDate,
          linkedTransactionId: linkedTxId,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        }),
      });

      try {
        await batch.commit();
        await writeAuditLog({
          module: 'purchasing',
          recordId: order.id,
          recordLabel:
            receiptResult.remainingOpenUnitsTotal > 0
              ? `Receção parcial ${order.orderNumber} (+${receivedNowCount} un., faltam ${receiptResult.remainingOpenUnitsTotal})`
              : `Receção concluída ${order.orderNumber} (${order.supplierName})`,
          action: 'update',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `purchase_orders/${order.id}`);
      }
    },
    [uid, rawSuppliers, rawStockParts, activeCompany, actorStamp, writeAuditLog]
  );

  const deletePurchaseOrder = useCallback(
    async (id: string) => {
      const prev = rawPurchaseOrders.find((o) => o.id === id);
      await softDeleteHelper('purchase_orders', id, prev ? `${prev.orderNumber} — ${prev.supplierName}` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawPurchaseOrders, softDeleteHelper]
  );

  const authorizePurchasingServerAction = useCallback(
    async (
      action: PurchasingAction,
      invoiceId?: string
    ): Promise<{ allowed: boolean; status: number; reason?: string }> => {
      const roleId = userProfile?.role || (isSuperAdmin ? 'superadmin' : 'employee');
      const localDecision = evaluatePurchasingActionPermission({
        action,
        roleId,
        customRoles,
        isSuperAdmin,
      });
      if (!auth.currentUser) {
        return { allowed: false, status: 401, reason: 'Sessão não autenticada.' };
      }
      try {
        const idToken = await auth.currentUser.getIdToken();
        const resp = await fetch('/api/purchasing/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action,
            invoiceId,
            roleId,
            customRoles,
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as {
          allowed?: boolean;
          reason?: string;
          error?: string;
        };
        if (resp.ok && body.allowed) {
          return { allowed: true, status: 200 };
        }
        return {
          allowed: false,
          status: resp.status,
          reason: body.reason || body.error || localDecision.reason || 'Acesso negado pelo servidor.',
        };
      } catch {
        return {
          allowed: localDecision.allowed,
          status: localDecision.status,
          reason: localDecision.reason,
        };
      }
    },
    [userProfile?.role, isSuperAdmin, customRoles]
  );

  const saveSupplierInvoice = useCallback(
    async (
      data: Omit<SupplierInvoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      options?: {
        createPayable?: boolean;
        updateStock?: boolean;
        linkExistingTransactionId?: string;
        auditReason?: string;
      }
    ): Promise<string> => {
      if (!uid) return '';
      const permDecision = await authorizePurchasingServerAction(existingId ? 'edit' : 'create', existingId);
      if (!permDecision.allowed) {
        throw new Error(permDecision.reason || 'Sem permissão para gravar documentos de compra.');
      }

      // 1. Duplicate check across QR, OCR, and Manual entry (Company/Buyer + Supplier NIF + DocType + Number OR ATCUD)
      const dupCheck = findDuplicateSupplierInvoice(rawSupplierInvoices, {
        id: existingId,
        companyId: data.companyId || activeCompany.id,
        buyerNif: data.buyerNif || activeCompany.taxId,
        supplierNif: data.supplierNif,
        docType: data.docType,
        documentNumber: data.documentNumber,
        atcud: data.atcud,
      });
      if (dupCheck.isDuplicate) {
        throw new Error(dupCheck.message || 'Documento de compra duplicado detetado.');
      }

      // 2. Validate multi-vehicle / multi-cost-center distribution sum if present
      if (data.costAllocations && data.costAllocations.length > 0) {
        const distCheck = validatePurchaseDistribution(data.totalGross, data.costAllocations);
        if (!distCheck.valid) {
          throw new Error(distCheck.message || 'A soma do rateio não coincide com o total da fatura.');
        }
      }

      const id = existingId || generateId('sinv');
      const prev = existingId ? rawSupplierInvoices.find((i) => i.id === existingId) : undefined;
      const batch = writeBatch(db);
      const stamp = actorStamp();
      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const nowIso = new Date().toISOString();

      // Keep in draft if QR unreadable or QR vs OCR diverge and user hasn't forced override
      const effectiveStatus =
        data.status !== 'cancelled' &&
        data.status !== 'paid' &&
        (data.qrOcrDivergence || data.qrReadable === false) &&
        data.status === 'draft'
          ? 'draft'
          : data.status;

      const createPayable = (options?.createPayable ?? false) && effectiveStatus !== 'draft' && effectiveStatus !== 'cancelled';
      const accountingDest = resolvePurchaseAccountingDestination(data.items || [], data.accountingDestination);

      const newHistory: Array<{
        id: string;
        date: string;
        actor: string;
        actorId?: string;
        action: 'created' | 'updated' | 'approved' | 'rejected' | 'payment' | 'credit_note' | 'return_note' | 'stock_entry' | 'stock_return' | 'reversed' | 'cancelled';
        details: string;
        reason?: string;
      }> = [...(prev?.changeHistory || data.changeHistory || [])];

      newHistory.push({
        id: generateId('paud'),
        date: nowIso,
        actor: actorName,
        actorId: uid,
        action: existingId ? 'updated' : 'created',
        details: existingId
          ? `Documento ${data.documentNumber} atualizado (${data.totalGross.toFixed(2)} € · estado: ${effectiveStatus}).`
          : `Compra ${data.documentNumber} lançada via ${data.entryMode === 'qr' ? 'QR Code AT' : data.entryMode === 'ocr' ? 'OCR PDF/Foto' : 'Manual'} (${data.totalGross.toFixed(2)} €).`,
        reason: options?.auditReason,
      });

      // 3. Evaluate Stock Entry with PO deduplication!
      const stockEval = evaluateInvoiceStockUpdate(
        {
          docType: data.docType,
          purchaseOrderId: data.purchaseOrderId,
          items: data.items || [],
          stockUpdated: prev?.stockUpdated || data.stockUpdated,
          stockAlreadyReceivedViaOrder: prev?.stockAlreadyReceivedViaOrder || data.stockAlreadyReceivedViaOrder,
          returnToStock: data.returnToStock,
          status: effectiveStatus,
        },
        rawPurchaseOrders
      );

      let stockUpdatedFlag = Boolean(prev?.stockUpdated || data.stockUpdated);
      const stockAlreadyViaPo = Boolean(prev?.stockAlreadyReceivedViaOrder || stockEval.alreadyReceivedViaOrder);

      if (stockEval.alreadyReceivedViaOrder) {
        // PO already updated stock -> mark flag without repeating stock movements!
        stockUpdatedFlag = true;
        newHistory.push({
          id: generateId('paud'),
          date: nowIso,
          actor: actorName,
          actorId: uid,
          action: 'stock_entry',
          details: stockEval.reason,
        });
      } else if ((options?.updateStock ?? true) && stockEval.shouldUpdateStock && stockEval.linesToApply.length > 0) {
        const isOut = stockEval.direction === 'out';
        for (const { item, effectiveQty } of stockEval.linesToApply) {
          const existingPart = item.partId
            ? rawStockParts.find((p) => p.id === item.partId)
            : item.sku
              ? rawStockParts.find((p) => p.sku.toLowerCase() === item.sku!.toLowerCase())
              : undefined;

          if (existingPart) {
            const prevQty = existingPart.currentQty;
            const newQty = isOut
              ? Math.max(0, Math.round((prevQty - effectiveQty) * 1000) / 1000)
              : Math.round((prevQty + effectiveQty) * 1000) / 1000;
            const newAvgCost =
              !isOut && newQty > 0
                ? Math.round(((prevQty * existingPart.avgUnitCost + effectiveQty * item.unitPrice) / newQty) * 100) / 100
                : existingPart.avgUnitCost;
            batch.update(doc(db, 'stock_parts', existingPart.id), {
              currentQty: newQty,
              avgUnitCost: newAvgCost,
              lastPurchaseCost: isOut ? existingPart.lastPurchaseCost || existingPart.avgUnitCost : item.unitPrice,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
            const mvId = generateId('smv');
            batch.set(doc(db, 'stock_movements', mvId), {
              ...cleanUndefined({
                partId: existingPart.id,
                partSku: existingPart.sku,
                partName: existingPart.name,
                movementType: isOut ? 'out' : 'in',
                date: data.issueDate,
                quantity: effectiveQty,
                unitCost: item.unitPrice,
                totalCost: Math.round(effectiveQty * item.unitPrice * 100) / 100,
                previousQty: prevQty,
                newQty,
                newAvgCost,
                referenceType: 'supplier_invoice',
                referenceId: id,
                referenceLabel: data.documentNumber,
                vehicleId: item.vehicleId || data.vehicleId,
                vehiclePlate: item.vehiclePlate || data.vehiclePlate,
                notes: `${isOut ? 'Devolução' : 'Entrada'} via fatura ${data.documentNumber} (${effectiveQty} un.)`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
          } else if (!isOut) {
            const newPartId = generateId('prt');
            const sku = (item.sku || `SKU-${Date.now().toString(36).toUpperCase().slice(-5)}`).slice(0, 60);
            batch.set(doc(db, 'stock_parts', newPartId), {
              ...cleanUndefined({
                sku,
                name: item.description.slice(0, 160),
                category: 'other',
                unit: 'un',
                currentQty: effectiveQty,
                minStock: 2,
                avgUnitCost: item.unitPrice,
                lastPurchaseCost: item.unitPrice,
                supplierId: data.supplierId,
                supplierName: data.supplierName,
                active: true,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            const mvId = generateId('smv');
            batch.set(doc(db, 'stock_movements', mvId), {
              ...cleanUndefined({
                partId: newPartId,
                partSku: sku,
                partName: item.description.slice(0, 160),
                movementType: 'in',
                date: data.issueDate,
                quantity: effectiveQty,
                unitCost: item.unitPrice,
                totalCost: Math.round(effectiveQty * item.unitPrice * 100) / 100,
                previousQty: 0,
                newQty: effectiveQty,
                newAvgCost: item.unitPrice,
                referenceType: 'supplier_invoice',
                referenceId: id,
                referenceLabel: data.documentNumber,
                vehicleId: item.vehicleId || data.vehicleId,
                vehiclePlate: item.vehiclePlate || data.vehiclePlate,
                notes: `Criação e entrada via fatura ${data.documentNumber}`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
          }
        }
        stockUpdatedFlag = true;
        newHistory.push({
          id: generateId('paud'),
          date: nowIso,
          actor: actorName,
          actorId: uid,
          action: isOut ? 'stock_return' : 'stock_entry',
          details: stockEval.reason,
        });
      }

      // 4. Accounts Payable Integration (Single, Installments, Existing Link, Already Paid, or PRIO/GALP/Via Verde Consolidated)
      let linkedTxId = data.linkedTransactionId || prev?.linkedTransactionId;
      let linkedTxIds: string[] = [...(prev?.linkedTransactionIds || data.linkedTransactionIds || [])];

      const linkedPo = data.purchaseOrderId
        ? rawPurchaseOrders.find((po) => po.id === data.purchaseOrderId && !po.deletedAt)
        : undefined;

      // Determine financial category for AP / DRE
      const coveredRecs = (data.coveredIntegrationRecordIds || [])
        .map((rid) => rawIntegrationRecords.find((r) => r.id === rid))
        .filter((r): r is IntegrationRecord => Boolean(r));
      const txCategory: TransactionCategory =
        coveredRecs.some((r) => r.platform === 'via_verde') && !coveredRecs.some((r) => r.platform === 'prio' || r.platform === 'galp')
          ? 'tolls'
          : coveredRecs.length > 0
            ? 'fuel'
            : data.items.some((i) => i.lineCategory === 'workshop_service') || data.workOrderId
              ? 'maintenance'
              : accountingDest === 'stock_inventory'
                ? 'parts'
                : 'purchase';

      const existingLinkId = options?.linkExistingTransactionId || (!linkedTxId && linkedPo?.linkedTransactionId ? linkedPo.linkedTransactionId : undefined);

      if (createPayable && existingLinkId && linkedTxIds.length === 0) {
        // Link to existing AP movement instead of duplicating!
        linkedTxId = existingLinkId;
        linkedTxIds = [existingLinkId];
        batch.update(
          doc(db, 'transactions', existingLinkId),
          cleanUndefined({
            supplierInvoiceId: id,
            sourceDocType: 'purchase',
            sourceDocId: id,
            invoiceNumber: data.documentNumber.slice(0, 60),
            costAllocations: data.costAllocations?.length ? data.costAllocations : undefined,
            coveredIntegrationRecordIds: data.coveredIntegrationRecordIds?.length ? data.coveredIntegrationRecordIds : undefined,
            assetDestination: accountingDest,
            ...stamp,
          })
        );
      } else if (createPayable && linkedTxIds.length === 0 && !linkedTxId && data.totalGross > 0) {
        const isCreditOrReturn = data.docType === 'credit_note' || data.docType === 'return_note';
        const vatRate = data.subtotalNet > 0 ? Math.round((data.totalVat / data.subtotalNet) * 100) : activeCompany.taxRate ?? 23;
        const installments = !isCreditOrReturn && !data.alreadyPaid ? Math.max(1, Math.min(36, Number(data.installmentCount) || 1)) : 1;
        const groupId = installments > 1 ? generateId('igp') : undefined;
        const baseGross = Math.round((data.totalGross / installments) * 100) / 100;
        const baseNet = Math.round((data.subtotalNet / installments) * 100) / 100;
        const baseVat = Math.round((data.totalVat / installments) * 100) / 100;
        const dueBase = new Date(`${(data.dueDate || data.issueDate).slice(0, 10)}T12:00:00`);
        const isAlreadyPaid = Boolean(data.alreadyPaid || effectiveStatus === 'paid');
        const payDate = data.paidDate || data.issueDate;

        for (let i = 0; i < installments; i++) {
          const isLast = i === installments - 1;
          const partGross = isLast
            ? Math.round((data.totalGross - baseGross * (installments - 1)) * 100) / 100
            : baseGross;
          const partNet = isLast
            ? Math.round((data.subtotalNet - baseNet * (installments - 1)) * 100) / 100
            : baseNet;
          const partVat = isLast
            ? Math.round((data.totalVat - baseVat * (installments - 1)) * 100) / 100
            : baseVat;
          const dueObj = new Date(dueBase);
          dueObj.setMonth(dueObj.getMonth() + i);
          const partDue = Number.isNaN(dueObj.getTime()) ? data.dueDate : dueObj.toISOString().slice(0, 10);

          const txId = generateId('tx');
          if (!linkedTxId) linkedTxId = txId;
          linkedTxIds.push(txId);

          const scaledAllocations =
            data.costAllocations && data.costAllocations.length > 0 && installments > 1
              ? data.costAllocations.map((a) => ({
                  ...a,
                  amount: Math.round((a.amount / installments) * 100) / 100,
                }))
              : data.costAllocations;

          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: (installments > 1 ? `${data.documentNumber} (${i + 1}/${installments})` : data.documentNumber).slice(0, 50),
              type: isCreditOrReturn ? 'income' : 'expense',
              category: txCategory,
              description: `${data.docType === 'credit_note' ? 'NC Fornecedor' : data.docType === 'return_note' ? 'Devolução Fornecedor' : 'Fatura Compra'} ${data.documentNumber} — ${data.supplierName}${installments > 1 ? ` [Parcela ${i + 1}/${installments}]` : ''}`.slice(0, 240),
              amount: partGross,
              netAmount: partNet,
              vatAmount: partVat,
              vatRate,
              date: data.issueDate,
              competenceDate: data.issueDate,
              dueDate: partDue,
              paidDate: isAlreadyPaid ? payDate : undefined,
              paidAmount: isAlreadyPaid ? partGross : 0,
              status: isAlreadyPaid ? 'paid' : 'pending',
              paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
              bankAccountId: isAlreadyPaid ? data.paidBankAccountId : undefined,
              proofUrl: isAlreadyPaid && data.paidProofUrl ? data.paidProofUrl.slice(0, 380000) : undefined,
              proofName: isAlreadyPaid ? data.paidProofName : undefined,
              partialPayments: isAlreadyPaid
                ? [
                    {
                      id: generateId('pp'),
                      date: payDate,
                      amount: partGross,
                      paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
                      bankAccountId: data.paidBankAccountId,
                      proofUrl: data.paidProofUrl?.slice(0, 120000),
                      proofName: data.paidProofName,
                      notes: 'Liquidação registada na entrada da compra',
                    },
                  ]
                : undefined,
              supplierId: data.supplierId,
              supplierName: data.supplierName,
              invoiceNumber: data.documentNumber.slice(0, 60),
              supplierInvoiceId: id,
              sourceDocType: 'purchase',
              sourceDocId: id,
              vehicleId: data.vehicleId,
              vehiclePlate: data.vehiclePlate,
              costCenterId: data.costCenterId,
              costCenterName: data.costCenterName,
              costAllocations: scaledAllocations?.length ? scaledAllocations : undefined,
              coveredIntegrationRecordIds: i === 0 && data.coveredIntegrationRecordIds?.length ? data.coveredIntegrationRecordIds : undefined,
              installmentGroupId: groupId,
              installmentNumber: installments > 1 ? i + 1 : undefined,
              installmentTotal: installments > 1 ? installments : undefined,
              operationType: data.workOrderId ? 'workshop' : 'other',
              assetDestination: accountingDest,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        // Update bank balance if marked already paid with a selected bank account
        if (data.alreadyPaid && data.paidBankAccountId && !isCreditOrReturn) {
          const acc = rawBankAccounts.find((b) => b.id === data.paidBankAccountId);
          if (acc) {
            batch.update(doc(db, 'bank_accounts', acc.id), {
              currentBalance: Math.round((acc.currentBalance - data.totalGross) * 100) / 100,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      // Mark consolidated PRIO / GALP / Via Verde integration records as linked to this single AP
      if (linkedTxId && data.coveredIntegrationRecordIds && data.coveredIntegrationRecordIds.length > 0) {
        for (const recId of data.coveredIntegrationRecordIds) {
          const rec = rawIntegrationRecords.find((r) => r.id === recId);
          if (rec && rec.linkedTransactionId !== linkedTxId) {
            batch.update(doc(db, 'integration_records', recId), {
              matchStatus: 'billed',
              linkedTransactionId: linkedTxId,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      // Link invoice back to Purchase Order
      if (linkedPo) {
        const nextLinked = Array.from(new Set([...(linkedPo.linkedInvoiceIds || []), id]));
        batch.update(doc(db, 'purchase_orders', linkedPo.id), {
          linkedInvoiceIds: nextLinked.slice(0, 20),
          updatedAt: serverTimestamp(),
        });
      }

      const payload = cleanUndefined({
        ...data,
        status: effectiveStatus,
        documentNumber: data.documentNumber.trim().slice(0, 60),
        supplierName: data.supplierName.trim().slice(0, 160),
        items: (data.items || []).slice(0, 40),
        accountingDestination: accountingDest,
        stockUpdated: stockUpdatedFlag,
        stockAlreadyReceivedViaOrder: stockAlreadyViaPo || undefined,
        linkedTransactionId: linkedTxId,
        linkedTransactionIds: linkedTxIds.length > 0 ? linkedTxIds.slice(0, 36) : undefined,
        originalDocumentUrl: data.originalDocumentUrl ? data.originalDocumentUrl.slice(0, 380000) : undefined,
        paidProofUrl: data.paidProofUrl ? data.paidProofUrl.slice(0, 380000) : undefined,
        changeHistory: newHistory.slice(-50),
        ...stamp,
      });

      if (existingId) {
        batch.update(doc(db, 'supplier_invoices', id), payload);
      } else {
        batch.set(doc(db, 'supplier_invoices', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
      }

      try {
        await batch.commit();
        await writeAuditLog({
          module: 'purchasing',
          recordId: id,
          recordLabel: `${data.documentNumber} — ${data.supplierName}`,
          action: existingId ? 'update' : 'create',
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `supplier_invoices/${id}`);
      }
      return id;
    },
    [
      uid,
      authorizePurchasingServerAction,
      rawSupplierInvoices,
      rawPurchaseOrders,
      rawStockParts,
      rawBankAccounts,
      rawIntegrationRecords,
      activeCompany,
      userProfile?.displayName,
      actorStamp,
      writeAuditLog,
    ]
  );

  const approveSupplierInvoice = useCallback(
    async (
      invoiceId: string,
      decision: 'approved' | 'rejected',
      reason?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const authRes = await authorizePurchasingServerAction('approve', invoiceId);
      if (!authRes.allowed) {
        return { ok: false, error: authRes.reason || 'Sem permissão para aprovar compras.' };
      }
      const inv = rawSupplierInvoices.find((i) => i.id === invoiceId);
      if (!inv) return { ok: false, error: 'Documento de compra não encontrado.' };

      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const nowIso = new Date().toISOString();
      const stamp = actorStamp();
      const nextHistory = [
        ...(inv.changeHistory || []),
        {
          id: generateId('paud'),
          date: nowIso,
          actor: actorName,
          actorId: uid,
          action: decision === 'approved' ? ('approved' as const) : ('rejected' as const),
          details:
            decision === 'approved'
              ? `Fatura ${inv.documentNumber} aprovada por ${actorName}.`
              : `Fatura ${inv.documentNumber} rejeitada por ${actorName}.`,
          reason,
        },
      ].slice(-50);

      try {
        await updateDoc(
          doc(db, 'supplier_invoices', invoiceId),
          cleanUndefined({
            approvalStatus: decision,
            status: decision === 'approved' ? (inv.status === 'paid' ? 'paid' : 'approved') : 'draft',
            approvedBy: actorName,
            approvedAt: nowIso,
            changeHistory: nextHistory,
            ...stamp,
          })
        );
        await writeAuditLog({
          module: 'purchasing',
          recordId: invoiceId,
          recordLabel: `${decision === 'approved' ? 'Aprovação' : 'Rejeição'} ${inv.documentNumber} — ${inv.supplierName}`,
          action: 'approve',
        });
        return { ok: true };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `supplier_invoices/${invoiceId}`);
        return { ok: false, error: 'Erro ao atualizar aprovação da compra.' };
      }
    },
    [uid, authorizePurchasingServerAction, rawSupplierInvoices, userProfile?.displayName, actorStamp, writeAuditLog]
  );

  const settleSupplierInvoicePayment = useCallback(
    async (
      invoiceId: string,
      input: {
        amount: number;
        effectiveDate: string;
        paymentMethod: PaymentMethod;
        bankAccountId?: string;
        proofUrl?: string;
        proofName?: string;
        notes?: string;
        transactionId?: string;
      }
    ): Promise<{ ok: boolean; remainingBalance: number; error?: string }> => {
      if (!uid) return { ok: false, remainingBalance: 0, error: 'Sessão inválida.' };
      const authRes = await authorizePurchasingServerAction('settle', invoiceId);
      if (!authRes.allowed) {
        return { ok: false, remainingBalance: 0, error: authRes.reason || 'Sem permissão para pagar compras.' };
      }
      const inv = rawSupplierInvoices.find((i) => i.id === invoiceId);
      if (!inv) return { ok: false, remainingBalance: 0, error: 'Fatura de compra não encontrada.' };

      const balanceInfo = computePurchaseInvoiceOpenBalance(inv, rawTransactions, rawSupplierInvoices);
      const targetTx =
        (input.transactionId ? balanceInfo.linkedPayables.find((t) => t.id === input.transactionId) : undefined) ||
        balanceInfo.linkedPayables.find((t) => t.status !== 'paid') ||
        balanceInfo.linkedPayables[0];

      if (!targetTx) {
        return {
          ok: false,
          remainingBalance: balanceInfo.openBalance,
          error: 'Esta fatura ainda não tem conta a pagar associada. Confirme o documento para gerar a conta a pagar.',
        };
      }

      const settleRes = await recordTransactionSettlement(targetTx.id, {
        amount: input.amount,
        effectiveDate: input.effectiveDate,
        method: input.paymentMethod,
        bankAccountId: input.bankAccountId,
        proofUrl: input.proofUrl,
        proofName: input.proofName,
        notes: input.notes || `Pagamento fatura ${inv.documentNumber}`,
      });

      if (!settleRes.ok) {
        return { ok: false, remainingBalance: balanceInfo.openBalance, error: settleRes.error };
      }

      const newOpenBalance = Math.max(0, Math.round((balanceInfo.openBalance - input.amount) * 100) / 100);
      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const nowIso = new Date().toISOString();
      const stamp = actorStamp();
      const nextHistory = [
        ...(inv.changeHistory || []),
        {
          id: generateId('paud'),
          date: nowIso,
          actor: actorName,
          actorId: uid,
          action: 'payment' as const,
          details: `Pagamento de ${input.amount.toFixed(2)} € em ${input.effectiveDate} (${input.paymentMethod}). Saldo em aberto: ${newOpenBalance.toFixed(2)} €.`,
          reason: input.notes,
        },
      ].slice(-50);

      try {
        await updateDoc(
          doc(db, 'supplier_invoices', inv.id),
          cleanUndefined({
            status: newOpenBalance <= 0.01 ? 'paid' : inv.status === 'draft' ? 'pending' : inv.status,
            paidDate: newOpenBalance <= 0.01 ? input.effectiveDate : inv.paidDate,
            paidBankAccountId: input.bankAccountId || inv.paidBankAccountId,
            changeHistory: nextHistory,
            ...stamp,
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `supplier_invoices/${inv.id}`);
      }

      return { ok: true, remainingBalance: newOpenBalance };
    },
    [
      uid,
      authorizePurchasingServerAction,
      rawSupplierInvoices,
      rawTransactions,
      recordTransactionSettlement,
      userProfile?.displayName,
      actorStamp,
    ]
  );

  const createCreditNoteOrReturnForInvoice = useCallback(
    async (
      originalInvoice: SupplierInvoice,
      params: {
        docType: 'credit_note' | 'return_note';
        documentNumber: string;
        issueDate: string;
        reason: string;
        subtotalNet: number;
        totalVat: number;
        totalGross: number;
        returnToStock?: boolean;
        items?: PurchaseLineItem[];
        atcud?: string;
        notes?: string;
      }
    ): Promise<{ ok: boolean; creditNoteId?: string; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      const authRes = await authorizePurchasingServerAction('create', originalInvoice.id);
      if (!authRes.allowed) {
        return { ok: false, error: authRes.reason || 'Sem permissão para registar notas de crédito ou devoluções.' };
      }
      if (!params.documentNumber.trim()) {
        return { ok: false, error: 'Indique o número da nota de crédito ou guia de devolução.' };
      }
      if (params.totalGross <= 0) {
        return { ok: false, error: 'O valor da nota de crédito deve ser superior a zero.' };
      }

      const dupCheck = findDuplicateSupplierInvoice(rawSupplierInvoices, {
        companyId: originalInvoice.companyId || activeCompany.id,
        buyerNif: originalInvoice.buyerNif || activeCompany.taxId,
        supplierNif: originalInvoice.supplierNif,
        docType: params.docType,
        documentNumber: params.documentNumber,
        atcud: params.atcud,
      });
      if (dupCheck.isDuplicate) {
        return { ok: false, error: dupCheck.message || 'Nota de crédito duplicada.' };
      }

      const cnId = generateId('sinv');
      const batch = writeBatch(db);
      const stamp = actorStamp();
      const actorName = userProfile?.displayName || auth.currentUser?.email || 'Utilizador';
      const nowIso = new Date().toISOString();

      const itemsToUse =
        params.items && params.items.length > 0
          ? params.items
          : [
              {
                id: generateId('pli'),
                description: `${params.docType === 'return_note' ? 'Devolução' : 'Nota de Crédito'} ref. ${originalInvoice.documentNumber} — ${params.reason}`,
                lineCategory: 'direct_expense' as const,
                quantity: 1,
                unitPrice: params.subtotalNet,
                vatRate: params.subtotalNet > 0 ? Math.round((params.totalVat / params.subtotalNet) * 100) : 0,
                netTotal: params.subtotalNet,
                vatAmount: params.totalVat,
                grossTotal: params.totalGross,
              },
            ];

      // 1. Deduct stock when merchandise is returned
      let stockDeducted = false;
      if (params.returnToStock) {
        for (const item of itemsToUse) {
          const existingPart = item.partId
            ? rawStockParts.find((p) => p.id === item.partId)
            : item.sku
              ? rawStockParts.find((p) => p.sku.toLowerCase() === item.sku!.toLowerCase())
              : undefined;
          const qty = Number(item.receivedQty ?? item.quantity) || 0;
          if (!existingPart || qty <= 0) continue;
          const prevQty = existingPart.currentQty;
          const newQty = Math.max(0, Math.round((prevQty - qty) * 1000) / 1000);
          batch.update(doc(db, 'stock_parts', existingPart.id), {
            currentQty: newQty,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
          const mvId = generateId('smv');
          batch.set(doc(db, 'stock_movements', mvId), {
            ...cleanUndefined({
              partId: existingPart.id,
              partSku: existingPart.sku,
              partName: existingPart.name,
              movementType: 'out',
              date: params.issueDate,
              quantity: qty,
              unitCost: item.unitPrice,
              totalCost: Math.round(qty * item.unitPrice * 100) / 100,
              previousQty: prevQty,
              newQty,
              newAvgCost: existingPart.avgUnitCost,
              referenceType: 'supplier_invoice',
              referenceId: cnId,
              referenceLabel: params.documentNumber,
              vehicleId: originalInvoice.vehicleId,
              vehiclePlate: originalInvoice.vehiclePlate,
              notes: `Abate em stock por ${params.docType === 'return_note' ? 'devolução' : 'nota de crédito'} ${params.documentNumber} (ref. ${originalInvoice.documentNumber})`,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
          stockDeducted = true;
        }
      }

      // 2. Adjust Accounts Payable balance automatically (reduces open AP or creates offsetting credit)
      const origBalance = computePurchaseInvoiceOpenBalance(originalInvoice, rawTransactions, rawSupplierInvoices);
      const openPayable = origBalance.linkedPayables.find((t) => t.status !== 'paid');
      let linkedCreditTxId: string | undefined;

      if (openPayable) {
        const currentPaid = openPayable.paidAmount || 0;
        const currentOpen = Math.max(0, Math.round((openPayable.amount - currentPaid) * 100) / 100);
        const appliedReduction = Math.min(currentOpen, params.totalGross);
        const nextAmount = Math.max(currentPaid, Math.round((openPayable.amount - appliedReduction) * 100) / 100);
        const nextNet =
          openPayable.amount > 0
            ? Math.round((nextAmount / openPayable.amount) * (openPayable.netAmount ?? openPayable.amount) * 100) / 100
            : 0;
        const nextVat = Math.max(0, Math.round((nextAmount - nextNet) * 100) / 100);
        const nextStatus = nextAmount - currentPaid <= 0.01 ? 'paid' : openPayable.status;
        linkedCreditTxId = openPayable.id;

        batch.update(
          doc(db, 'transactions', openPayable.id),
          cleanUndefined({
            amount: nextAmount,
            netAmount: nextNet,
            vatAmount: nextVat,
            status: nextStatus,
            changeHistory: [
              ...(openPayable.changeHistory || []),
              {
                id: generateId('taud'),
                date: nowIso,
                actor: actorName,
                actorId: uid,
                action: 'adjustment',
                details: `Abate de ${appliedReduction.toFixed(2)} € por ${params.docType === 'return_note' ? 'Devolução' : 'Nota de Crédito'} ${params.documentNumber}. Novo total AP: ${nextAmount.toFixed(2)} €`,
                reason: params.reason,
              },
            ].slice(-40),
            ...stamp,
          })
        );
      } else {
        // Original invoice already settled -> create supplier credit receivable/offsetting entry
        const txId = generateId('tx');
        linkedCreditTxId = txId;
        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: params.documentNumber.slice(0, 50),
            type: 'income',
            category: 'purchase',
            description: `Crédito Fornecedor ${params.documentNumber} (ref. ${originalInvoice.documentNumber}) — ${originalInvoice.supplierName}`.slice(0, 240),
            amount: params.totalGross,
            netAmount: params.subtotalNet,
            vatAmount: params.totalVat,
            date: params.issueDate,
            competenceDate: params.issueDate,
            dueDate: params.issueDate,
            status: 'pending',
            paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
            supplierId: originalInvoice.supplierId,
            supplierName: originalInvoice.supplierName,
            invoiceNumber: params.documentNumber.slice(0, 60),
            supplierInvoiceId: cnId,
            sourceDocType: 'purchase',
            sourceDocId: cnId,
            vehicleId: originalInvoice.vehicleId,
            vehiclePlate: originalInvoice.vehiclePlate,
            costCenterId: originalInvoice.costCenterId,
            costCenterName: originalInvoice.costCenterName,
            operationType: originalInvoice.workOrderId ? 'workshop' : 'other',
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }

      // 3. Create Credit Note / Return Note SupplierInvoice document
      batch.set(doc(db, 'supplier_invoices', cnId), {
        ...cleanUndefined({
          docType: params.docType,
          documentNumber: params.documentNumber.trim().slice(0, 60),
          supplierId: originalInvoice.supplierId,
          supplierPartyId: originalInvoice.supplierPartyId,
          supplierName: originalInvoice.supplierName,
          supplierNif: originalInvoice.supplierNif,
          buyerNif: originalInvoice.buyerNif,
          atcud: params.atcud?.trim() || undefined,
          entryMode: 'manual',
          relatedInvoiceId: originalInvoice.id,
          originalInvoiceId: originalInvoice.id,
          originalDocumentNumber: originalInvoice.documentNumber,
          returnToStock: Boolean(params.returnToStock),
          issueDate: params.issueDate,
          dueDate: params.issueDate,
          items: itemsToUse.slice(0, 40),
          subtotalNet: params.subtotalNet,
          totalVat: params.totalVat,
          totalGross: params.totalGross,
          status: 'approved',
          approvalStatus: 'approved',
          approvedBy: actorName,
          approvedAt: nowIso,
          vehicleId: originalInvoice.vehicleId,
          vehiclePlate: originalInvoice.vehiclePlate,
          workOrderId: originalInvoice.workOrderId,
          workOrderNumber: originalInvoice.workOrderNumber,
          costCenterId: originalInvoice.costCenterId,
          costCenterName: originalInvoice.costCenterName,
          stockUpdated: stockDeducted,
          linkedTransactionId: linkedCreditTxId,
          changeHistory: [
            {
              id: generateId('paud'),
              date: nowIso,
              actor: actorName,
              actorId: uid,
              action: params.docType,
              details: `${params.docType === 'return_note' ? 'Devolução' : 'Nota de Crédito'} de ${params.totalGross.toFixed(2)} € associada à fatura ${originalInvoice.documentNumber}.${stockDeducted ? ' Stock abatido.' : ''}`,
              reason: params.reason,
            },
          ],
          notes: params.notes || params.reason,
          ...stamp,
        }),
        ownerId: uid,
        createdAt: serverTimestamp(),
      });

      // 4. Append audit trail entry to the original invoice & sync status if fully credited
      const remainingAfterCredit = Math.max(0, Math.round((origBalance.openBalance - params.totalGross) * 100) / 100);
      batch.update(
        doc(db, 'supplier_invoices', originalInvoice.id),
        cleanUndefined({
          status: remainingAfterCredit <= 0.01 ? 'paid' : originalInvoice.status,
          changeHistory: [
            ...(originalInvoice.changeHistory || []),
            {
              id: generateId('paud'),
              date: nowIso,
              actor: actorName,
              actorId: uid,
              action: params.docType,
              details: `${params.docType === 'return_note' ? 'Devolução' : 'Nota de Crédito'} ${params.documentNumber} (-${params.totalGross.toFixed(2)} €) associada. Novo saldo em aberto: ${remainingAfterCredit.toFixed(2)} €.${stockDeducted ? ' Mercadoria abatida no stock.' : ''}`,
              reason: params.reason,
            },
          ].slice(-50),
          ...stamp,
        })
      );

      try {
        await batch.commit();
        await writeAuditLog({
          module: 'purchasing',
          recordId: cnId,
          recordLabel: `${params.docType === 'return_note' ? 'Devolução' : 'NC'} ${params.documentNumber} (ref. ${originalInvoice.documentNumber})`,
          action: 'create',
        });
        return { ok: true, creditNoteId: cnId };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `supplier_invoices/${cnId}`);
        return { ok: false, error: 'Erro ao gravar nota de crédito/devolução.' };
      }
    },
    [
      uid,
      authorizePurchasingServerAction,
      rawSupplierInvoices,
      rawStockParts,
      rawTransactions,
      activeCompany,
      userProfile?.displayName,
      actorStamp,
      writeAuditLog,
    ]
  );

  const deleteSupplierInvoice = useCallback(
    async (id: string) => {
      const prev = rawSupplierInvoices.find((i) => i.id === id);
      await softDeleteHelper('supplier_invoices', id, prev ? `${prev.documentNumber} — ${prev.supplierName}` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawSupplierInvoices, softDeleteHelper]
  );

  // ==================== SECTION 17: STOCK DE PEÇAS ====================
  const saveStockPart = useCallback(
    async (
      data: Omit<StockPart, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('prt');
      const prev = existingId ? rawStockParts.find((p) => p.id === existingId) : undefined;
      const stamp = actorStamp();
      const payload = cleanUndefined({
        ...data,
        sku: data.sku.trim().toUpperCase().slice(0, 60),
        name: data.name.trim().slice(0, 160),
        unit: (data.unit || 'un').trim().slice(0, 20),
        currentQty: Math.max(0, Number(data.currentQty) || 0),
        minStock: Math.max(0, Number(data.minStock) || 0),
        avgUnitCost: Math.max(0, Number(data.avgUnitCost) || 0),
        active: data.active ?? true,
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'stock_parts', id), payload);
        } else {
          await setDoc(doc(db, 'stock_parts', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'maintenance',
          recordId: id,
          recordLabel: `Peça ${payload.sku} — ${payload.name}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `stock_parts/${id}`);
      }
      return id;
    },
    [uid, rawStockParts, actorStamp, writeAuditLog]
  );

  const deleteStockPart = useCallback(
    async (id: string) => {
      const prev = rawStockParts.find((p) => p.id === id);
      await softDeleteHelper('stock_parts', id, prev ? `${prev.sku} — ${prev.name}` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawStockParts, softDeleteHelper]
  );

  const recordStockMovement = useCallback(
    async (params: {
      partId: string;
      movementType: 'in' | 'out' | 'inventory_adjustment';
      quantity: number;
      unitCost: number;
      date: string;
      referenceType?: StockMovement['referenceType'];
      referenceId?: string;
      referenceLabel?: string;
      vehicleId?: string;
      vehiclePlate?: string;
      notes?: string;
    }) => {
      if (!uid) return;
      const part = rawStockParts.find((p) => p.id === params.partId);
      if (!part) return;
      const stamp = actorStamp();
      const batch = writeBatch(db);
      const prevQty = part.currentQty;
      const qty = Number(params.quantity) || 0;
      let newQty = prevQty;
      let newAvgCost = part.avgUnitCost;

      if (params.movementType === 'in') {
        newQty = Math.round((prevQty + Math.abs(qty)) * 1000) / 1000;
        newAvgCost =
          newQty > 0
            ? Math.round(((prevQty * part.avgUnitCost + Math.abs(qty) * params.unitCost) / newQty) * 100) / 100
            : params.unitCost;
      } else if (params.movementType === 'out') {
        newQty = Math.max(0, Math.round((prevQty - Math.abs(qty)) * 1000) / 1000);
      } else {
        // inventory_adjustment sets exact counted quantity
        newQty = Math.max(0, Math.round(qty * 1000) / 1000);
        if (params.unitCost > 0) newAvgCost = params.unitCost;
      }

      const deltaQty = params.movementType === 'inventory_adjustment' ? newQty - prevQty : Math.abs(qty);
      const mvId = generateId('smv');

      batch.update(doc(db, 'stock_parts', part.id), {
        currentQty: newQty,
        avgUnitCost: newAvgCost,
        lastPurchaseCost: params.movementType === 'in' ? params.unitCost : part.lastPurchaseCost ?? part.avgUnitCost,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'stock_movements', mvId), {
        ...cleanUndefined({
          partId: part.id,
          partSku: part.sku,
          partName: part.name,
          movementType: params.movementType,
          date: params.date,
          quantity: deltaQty,
          unitCost: params.unitCost,
          totalCost: Math.round(Math.abs(deltaQty) * params.unitCost * 100) / 100,
          previousQty: prevQty,
          newQty,
          newAvgCost,
          referenceType: params.referenceType || (params.movementType === 'inventory_adjustment' ? 'inventory' : 'manual'),
          referenceId: params.referenceId,
          referenceLabel: params.referenceLabel,
          vehicleId: params.vehicleId,
          vehiclePlate: params.vehiclePlate,
          notes: params.notes,
          ...stamp,
        }),
        ownerId: uid,
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        await writeAuditLog({
          module: 'maintenance',
          recordId: mvId,
          recordLabel: `Stock ${params.movementType.toUpperCase()} · ${part.sku} (${prevQty} → ${newQty})`,
          action: 'create',
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `stock_movements/${mvId}`);
      }
    },
    [uid, rawStockParts, actorStamp, writeAuditLog]
  );

  // ==================== SECTION 18: SMART API INTEGRATIONS ====================
  const saveIntegrationConfig = useCallback(
    async (
      platform: IntegrationPlatform,
      updates: Partial<Omit<IntegrationConfig, 'id' | 'platform' | 'ownerId' | 'createdAt' | 'updatedAt'>>
    ) => {
      if (!uid) return;
      const existing = rawIntegrationConfigs.find(
        (c) => c.platform === platform && (c.companyId === activeCompany.id || (!c.companyId && activeCompany.id === primaryCompanyId)) && !c.deletedAt
      );
      const id = existing?.id || `intcfg_${activeCompany.id}_${platform}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      const stamp = actorStamp();
      const payload = cleanUndefined({
        platform,
        syncMode: updates.syncMode || existing?.syncMode || 'manual',
        autoSyncIntervalHours: updates.autoSyncIntervalHours ?? existing?.autoSyncIntervalHours ?? 24,
        autoCreateFinance: updates.autoCreateFinance ?? existing?.autoCreateFinance ?? false,
        autoUpdateOdometer: updates.autoUpdateOdometer ?? existing?.autoUpdateOdometer ?? true,
        lastSyncAt: updates.lastSyncAt ?? existing?.lastSyncAt,
        lastTestAt: updates.lastTestAt ?? existing?.lastTestAt,
        lastTestOk: updates.lastTestOk ?? existing?.lastTestOk,
        lastTestMessage: updates.lastTestMessage ?? existing?.lastTestMessage,
        savedColumnMappings: updates.savedColumnMappings ?? existing?.savedColumnMappings,
        notes: updates.notes ?? existing?.notes,
        ...stamp,
      });
      try {
        if (existing) {
          await updateDoc(doc(db, 'integration_configs', id), payload);
        } else {
          await setDoc(doc(db, 'integration_configs', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
      } catch (err) {
        handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, `integration_configs/${id}`);
      }
    },
    [uid, rawIntegrationConfigs, activeCompany.id, primaryCompanyId, actorStamp]
  );

  const importIntegrationBatch = useCallback(
    async (params: {
      platform: IntegrationPlatform;
      sourceType: 'api' | 'csv' | 'xlsx' | 'pdf';
      fileName?: string;
      sourceDocumentUrl?: string;
      sourceDocumentMime?: string;
      companyAccountLabel?: string;
      targetCompanyId?: string;
      supplierInvoiceId?: string;
      supplierInvoiceNumber?: string;
      rows: Array<
        Partial<
          Omit<
            IntegrationRecord,
            'id' | 'platform' | 'sourceType' | 'ownerId' | 'createdAt' | 'updatedAt'
          >
        >
      >;
      autoPostFinance?: boolean;
      autoUpdateOdometer?: boolean;
      replaceExistingInPeriod?: { periodStart: string; periodEnd: string };
      notes?: string;
    }) => {
      if (!uid) {
        return { syncLogId: '', importedCount: 0, duplicateCount: 0, unmatchedCount: 0, divergenceCount: 0, errorCount: 0, replacedCount: 0 };
      }

      const startedAt = new Date().toISOString();
      const syncLogId = generateId('isyn');
      const targetCompanyId = params.targetCompanyId || activeCompany.id;
      const stamp = actorStamp(targetCompanyId);
      const normPlate = (p?: string) => (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

      const matchesTargetCompany = (item: { companyId?: string; deletedAt?: string }) =>
        !item.deletedAt &&
        (item.companyId === targetCompanyId ||
          (!item.companyId && targetCompanyId === primaryCompanyId));

      const mergeTargetFirst = <T extends { id: string }>(primary: T[], fallback: T[]): T[] => {
        const seen = new Set(primary.map((item) => item.id));
        return [...primary, ...fallback.filter((item) => !seen.has(item.id))];
      };
      const scopedIntegrationRecords = params.targetCompanyId
        ? rawIntegrationRecords.filter(matchesTargetCompany)
        : integrationRecords;

      // Optional week replacement: soft-delete existing records of this platform in the chosen week before inserting fresh rows
      const replacedRecordIds = new Set<string>();
      if (
        params.replaceExistingInPeriod &&
        params.replaceExistingInPeriod.periodStart &&
        params.replaceExistingInPeriod.periodEnd
      ) {
        const { periodStart: repStart, periodEnd: repEnd } = params.replaceExistingInPeriod;
        const toReplace = scopedIntegrationRecords.filter((r) => {
          if (r.deletedAt || r.platform !== params.platform) return false;
          const opDate = getOperationalRecordDate(r);
          return Boolean(opDate && opDate >= repStart && opDate <= repEnd);
        });
        const delNow = new Date().toISOString();
        for (let i = 0; i < toReplace.length; i += 200) {
          const chunk = toReplace.slice(i, i + 200);
          const delBatch = writeBatch(db);
          for (const oldRec of chunk) {
            replacedRecordIds.add(oldRec.id);
            delBatch.update(doc(db, 'integration_records', oldRec.id), {
              deletedAt: delNow,
              deletedBy: stamp.updatedBy,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
          await delBatch.commit();
        }
      }

      const targetClients = params.targetCompanyId
        ? rawClients.filter(matchesTargetCompany)
        : clients;
      const targetVehicles = params.targetCompanyId
        ? rawVehicles.filter(matchesTargetCompany)
        : vehicles;
      const targetContracts = params.targetCompanyId
        ? rawContracts.filter(matchesTargetCompany)
        : contracts;
      const targetDriverAssignments = params.targetCompanyId
        ? rawDriverAssignments.filter(matchesTargetCompany)
        : driverAssignments;
      const targetCardAssignments = params.targetCompanyId
        ? rawFleetCardAssignments.filter(matchesTargetCompany)
        : fleetCardAssignments;
      // Prioritize target company records, with cross-company group fallback so fleet cards & drivers shared across group companies match automatically
      const scopedClients = mergeTargetFirst(targetClients, groupClients);
      const scopedVehicles = mergeTargetFirst(targetVehicles, groupVehicles);
      const scopedContracts = mergeTargetFirst(targetContracts, groupContracts);
      const scopedDriverAssignments = mergeTargetFirst(targetDriverAssignments, groupDriverAssignments);
      const scopedCardAssignments = mergeTargetFirst(targetCardAssignments, groupFleetCardAssignments);

      const activePlatformRecordsForDedup = mergeTargetFirst(
        scopedIntegrationRecords,
        groupIntegrationRecords
      ).filter((r) => !r.deletedAt && r.platform === params.platform && !replacedRecordIds.has(r.id));

      const existingHashes = new Set(
        activePlatformRecordsForDedup.map((r) => r.externalHash).filter(Boolean)
      );

      // Semantic TVDE dedup key prevents double-importing identical weekly Uber/Bolt statements across companies or re-uploads
      const normCodeSimple = (v?: string) => (v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const normNameSimple = (v?: string) =>
        (v || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
      const buildTvdeSemanticKeys = (
        rec: Pick<
          IntegrationRecord,
          'platform' | 'recordDate' | 'periodStart' | 'periodEnd' | 'sourceDocumentName' | 'driverExternalCode' | 'driverName' | 'grossAmount' | 'netAmount'
        >
      ): string[] => {
        if (rec.platform !== 'uber' && rec.platform !== 'bolt' && rec.platform !== 'uber_eats') return [];
        const opDate = getOperationalRecordDate(rec);
        const dt = opDate ? new Date(`${opDate}T12:00:00Z`) : null;
        let mondayKey = opDate;
        if (dt && !Number.isNaN(dt.getTime())) {
          const day = dt.getUTCDay();
          dt.setUTCDate(dt.getUTCDate() + (day === 0 ? -6 : 1 - day));
          mondayKey = dt.toISOString().slice(0, 10);
        }
        if (!mondayKey) return [];
        const gKey = (Math.round((Number(rec.grossAmount) || 0) * 100) / 100).toFixed(2);
        const nKey = (Math.round((Number(rec.netAmount ?? rec.grossAmount) || 0) * 100) / 100).toFixed(2);
        const keys: string[] = [];
        const cKey = normCodeSimple(rec.driverExternalCode);
        const nNorm = normNameSimple(rec.driverName)
          .split(' ')
          .filter((t) => t.length >= 2 && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t))
          .map((t) => t.replace(/z/g, 's').replace(/ph/g, 'f').replace(/y/g, 'i').replace(/([bcdfghjklmnpqrstvwx])\1+/g, '$1').replace(/^felipe$/, 'filipe'))
          .join(' ');
        if (cKey) keys.push(`${rec.platform}|${mondayKey}|c:${cKey}|${gKey}|${nKey}`);
        if (nNorm) keys.push(`${rec.platform}|${mondayKey}|n:${nNorm}|${gKey}|${nKey}`);
        return keys;
      };

      const existingTvdeSemanticKeys = new Set(
        activePlatformRecordsForDedup.flatMap((r) => buildTvdeSemanticKeys(r))
      );

      let importedCount = 0;
      let duplicateCount = 0;
      let unmatchedCount = 0;
      let divergenceCount = 0;
      let errorCount = 0;
      const errorDetails: string[] = [];

      const batch = writeBatch(db);
      const vehicleMaxKm = new Map<string, number>();

      for (let idx = 0; idx < params.rows.length && idx < 180; idx++) {
        const row = params.rows[idx];
        const dtNorm = normalizeOccurredAt(row.occurredAt || row.recordDate);
        const recordDate = dtNorm.recordDate.slice(0, 32);
        const occurredAt = dtNorm.occurredAt;
        const rawPlate = (row.vehiclePlate || '').trim().toUpperCase().slice(0, 24);
        const grossAmount = Number(row.grossAmount) || 0;
        const netAmount = row.netAmount !== undefined ? Number(row.netAmount) || 0 : grossAmount;
        const externalId = (row.externalId || '').trim().slice(0, 120);

        const externalHash = computeConnectorDedupHash(params.platform, {
          recordDate,
          occurredAt,
          externalId,
          vehiclePlate: rawPlate,
          driverExternalCode: row.driverExternalCode,
          driverName: row.driverName,
          cardOrIdentifier: row.cardOrIdentifier,
          grossAmount,
          netAmount,
          stationOrLocation: row.stationOrLocation,
          odometerKm: row.odometerKm,
          supplierInvoiceNumber: row.supplierInvoiceNumber || params.supplierInvoiceNumber,
        });

        const tvdeSemKeys = buildTvdeSemanticKeys({
          platform: params.platform,
          recordDate,
          periodStart: row.periodStart,
          periodEnd: row.periodEnd,
          sourceDocumentName: row.sourceDocumentName || params.fileName,
          driverExternalCode: row.driverExternalCode,
          driverName: row.driverName,
          grossAmount,
          netAmount,
        });

        if (existingHashes.has(externalHash) || tvdeSemKeys.some((k) => existingTvdeSemanticKeys.has(k))) {
          duplicateCount++;
          continue;
        }
        existingHashes.add(externalHash);
        for (const k of tvdeSemKeys) existingTvdeSemanticKeys.add(k);

        // Cross-reference driver, vehicle, shift history (start/end date+time), and PRIO/Via Verde cards
        const attribution = attributeMovementByTimestamp({
          platform: params.platform,
          recordDate,
          occurredAt,
          vehiclePlate: rawPlate,
          driverExternalCode: row.driverExternalCode,
          driverName: row.driverName,
          cardOrIdentifier: row.cardOrIdentifier,
          drivers: scopedClients,
          vehicles: scopedVehicles,
          driverAssignments: scopedDriverAssignments,
          contracts: scopedContracts,
          cardAssignments: scopedCardAssignments,
        });

        const matchedVehicle = attribution.matchedVehicleId
          ? scopedVehicles.find((v) => v.id === attribution.matchedVehicleId)
          : rawPlate
            ? scopedVehicles.find((v) => normPlate(v.plate) === normPlate(rawPlate))
            : undefined;
        const matchedDriver = attribution.matchedDriverId
          ? scopedClients.find((c) => c.id === attribution.matchedDriverId)
          : undefined;
        const matchedContract = attribution.matchedContractId
          ? scopedContracts.find((ct) => ct.id === attribution.matchedContractId)
          : undefined;

        const isTvdePlatform =
          params.platform === 'uber' || params.platform === 'bolt' || params.platform === 'uber_eats';
        const isVehiclePlatform =
          params.platform === 'prio' ||
          params.platform === 'prio_electric' ||
          params.platform === 'galp' ||
          params.platform === 'via_verde' ||
          params.platform === 'cartrack';

        let matchStatus: IntegrationRecord['matchStatus'] = 'matched';
        let divergenceReason: string | undefined;

        if (isVehiclePlatform && !matchedVehicle && attribution.attributionStatus !== 'attributed') {
          matchStatus = 'unmatched';
          divergenceReason =
            attribution.attributionReason ||
            (rawPlate ? `Matrícula ${rawPlate} não encontrada na frota.` : 'Registo sem matrícula identificada.');
          unmatchedCount++;
        } else if (isTvdePlatform && !matchedDriver) {
          matchStatus = 'unmatched';
          divergenceReason =
            attribution.attributionReason ||
            `Motorista ${row.driverName || row.driverExternalCode || '(sem nome)'} não encontrado.`;
          unmatchedCount++;
        } else if (
          params.platform === 'cartrack' &&
          matchedVehicle &&
          row.odometerKm &&
          row.odometerKm < matchedVehicle.currentKm
        ) {
          matchStatus = 'divergence';
          divergenceReason = `Odómetro Cartrack (${row.odometerKm} km) inferior ao odómetro atual da viatura (${matchedVehicle.currentKm} km).`;
          divergenceCount++;
        } else if (
          (params.platform === 'via_verde' ||
            params.platform === 'prio' ||
            params.platform === 'prio_electric') &&
          attribution.attributionStatus === 'unattributed'
        ) {
          matchStatus = 'divergence';
          divergenceReason = attribution.attributionReason;
          divergenceCount++;
        }

        const recId = generateId('irec');
        let linkedTransactionId: string | undefined;

        if (
          params.autoPostFinance &&
          matchStatus === 'matched' &&
          Math.abs(netAmount || grossAmount) > 0 &&
          (params.platform === 'prio' ||
            params.platform === 'prio_electric' ||
            params.platform === 'galp' ||
            params.platform === 'via_verde')
        ) {
          const txId = generateId('tx');
          linkedTransactionId = txId;
          const isPrioElectric = params.platform === 'prio_electric';
          const amount = isPrioElectric
            ? Math.abs(netAmount || grossAmount)
            : Math.abs(netAmount || grossAmount);
          const vatRate = activeCompany.taxRate ?? 23;
          const netAmt =
            isPrioElectric && grossAmount > 0 && grossAmount < amount
              ? Math.round(Math.abs(grossAmount) * 100) / 100
              : Math.round((amount / (1 + vatRate / 100)) * 100) / 100;
          const vatAmt = Math.round((amount - netAmt) * 100) / 100;
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `${params.platform.toUpperCase()}-${externalId || recId.slice(-6)}`.slice(0, 50),
              type: 'expense',
              category: params.platform === 'via_verde' ? 'tolls' : 'fuel',
              description: `${params.platform.toUpperCase()} ${matchedVehicle?.plate || rawPlate} ${row.stationOrLocation || ''}`.trim().slice(0, 240),
              amount,
              netAmount: netAmt,
              vatAmount: vatAmt,
              vatRate,
              date: recordDate,
              competenceDate: recordDate,
              dueDate: recordDate,
              paidDate: recordDate,
              status: 'paid',
              paymentMethod: 'direct_debit',
              supplierName:
                params.platform === 'prio'
                  ? 'PRIO Frota'
                  : params.platform === 'prio_electric'
                    ? 'PRIO Electric'
                    : params.platform === 'galp'
                      ? 'Galp Frota'
                      : 'Via Verde Empresas',
              vehicleId: matchedVehicle?.id,
              vehiclePlate: matchedVehicle?.plate || rawPlate,
              contractId: matchedContract?.id,
              contractNumber: matchedContract?.contractNumber,
              clientId: matchedContract?.clientId || matchedDriver?.id,
              clientName: matchedContract?.clientName || matchedDriver?.name,
              driverId: matchedDriver?.id,
              driverName: matchedDriver?.name,
              kmAtTransaction: row.odometerKm,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        if (
          params.autoUpdateOdometer &&
          params.platform === 'cartrack' &&
          matchedVehicle &&
          row.odometerKm &&
          row.odometerKm > matchedVehicle.currentKm
        ) {
          const prevMax = vehicleMaxKm.get(matchedVehicle.id) || matchedVehicle.currentKm;
          if (row.odometerKm > prevMax) {
            vehicleMaxKm.set(matchedVehicle.id, row.odometerKm);
          }
        }

        batch.set(doc(db, 'integration_records', recId), {
          ...cleanUndefined({
            platform: params.platform,
            syncLogId,
            sourceType: params.sourceType,
            externalHash,
            externalId: externalId ? externalId.slice(0, 120) : undefined,
            recordDate: (recordDate && recordDate.length >= 8 ? recordDate : new Date().toISOString().slice(0, 10)).slice(0, 32),
            occurredAt: occurredAt?.slice(0, 40),
            periodStart: row.periodStart?.slice(0, 32),
            periodEnd: row.periodEnd?.slice(0, 32),
            vehiclePlate: (matchedVehicle?.plate || rawPlate || '').trim().slice(0, 32) || undefined,
            matchedVehicleId: matchedVehicle?.id,
            driverName: (matchedDriver?.name || row.driverName)?.slice(0, 160),
            driverExternalCode: row.driverExternalCode?.slice(0, 80),
            matchedDriverId: matchedDriver?.id,
            matchedContractId: matchedContract?.id,
            matchedContractNumber: matchedContract?.contractNumber?.slice(0, 60),
            clientId: matchedContract?.clientId || matchedDriver?.id,
            clientName: (matchedContract?.clientName || matchedDriver?.name)?.slice(0, 160),
            grossAmount,
            feeOrCommission: row.feeOrCommission,
            tips: row.tips,
            incentives: row.incentives,
            adjustments: row.adjustments,
            netAmount,
            tripsCount: row.tripsCount,
            fuelLiters: row.fuelLiters,
            electricKwh: row.electricKwh,
            fuelTypeLabel: row.fuelTypeLabel?.slice(0, 60),
            cardOrIdentifier: row.cardOrIdentifier?.slice(0, 80),
            stationOrLocation: row.stationOrLocation?.slice(0, 180),
            tollOrParkingType: row.tollOrParkingType,
            odometerKm: row.odometerKm,
            gpsLat: row.gpsLat,
            gpsLng: row.gpsLng,
            ignitionOn: row.ignitionOn,
            movementAlert: row.movementAlert?.slice(0, 180),
            matchStatus,
            divergenceReason: divergenceReason?.slice(0, 500),
            attributionStatus: row.attributionStatus || attribution.attributionStatus,
            attributionReason: (row.attributionReason || attribution.attributionReason)?.slice(0, 240),
            costBearer:
              row.costBearer ||
              (isTvdePlatform ? 'driver' : attribution.attributionStatus === 'attributed' ? 'driver' : 'unassigned'),
            sourceDocumentName: (row.sourceDocumentName || params.fileName)?.slice(0, 180),
            sourceDocumentUrl: row.sourceDocumentUrl || params.sourceDocumentUrl,
            sourceDocumentMime: row.sourceDocumentMime || params.sourceDocumentMime,
            supplierInvoiceId: row.supplierInvoiceId || params.supplierInvoiceId,
            supplierInvoiceNumber: (row.supplierInvoiceNumber || params.supplierInvoiceNumber)?.slice(0, 80),
            companyAccountLabel: (row.companyAccountLabel || params.companyAccountLabel)?.slice(0, 120),
            importedBy: stamp.updatedByName,
            importedAt: startedAt,
            paymentStatus: row.paymentStatus,
            bankReconciled: row.bankReconciled,
            linkedTransactionId,
            notes: row.notes?.slice(0, 800),
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        importedCount++;
      }

      // Apply Cartrack odometer updates + ATOMIC Vehicle Audit Log identifying Cartrack as origin!
      for (const [vehId, newKm] of vehicleMaxKm.entries()) {
        const veh = rawVehicles.find((v) => v.id === vehId);
        batch.update(doc(db, 'vehicles', vehId), {
          currentKm: newKm,
          updatedBy: stamp.updatedBy,
          updatedByName: `Cartrack (iniciado por ${stamp.updatedByName})`.slice(0, 120),
          updatedAt: serverTimestamp(),
        });
        attachAuditToBatch(batch, {
          module: 'vehicles',
          recordId: vehId,
          recordLabel: veh ? `${veh.plate} — ${veh.brand} ${veh.model}` : vehId,
          action: 'update',
          origin: 'integration',
          integrationName: 'Cartrack',
          triggeredByUid: uid,
          triggeredByName: stamp.updatedByName,
          vehiclePlate: veh?.plate,
          before: { currentKm: veh?.currentKm ?? 0 },
          after: { currentKm: newKm },
          details: `Quilometragem atualizada pela integração Cartrack (${veh?.currentKm ?? 0} km → ${newKm} km). Sincronização iniciada por ${stamp.updatedByName}.`,
        });
      }

      const completedAt = new Date().toISOString();
      const status: IntegrationSyncLog['status'] =
        errorCount > 0 && importedCount === 0
          ? 'error'
          : unmatchedCount > 0 || divergenceCount > 0 || errorCount > 0
            ? 'partial'
            : 'success';

      batch.set(doc(db, 'integration_sync_logs', syncLogId), {
        ...cleanUndefined({
          platform: params.platform,
          sourceType: params.sourceType,
          fileName: params.fileName?.slice(0, 180),
          sourceDocumentUrl: params.sourceDocumentUrl,
          sourceDocumentMime: params.sourceDocumentMime,
          companyAccountLabel: params.companyAccountLabel?.slice(0, 120),
          startedAt,
          completedAt,
          status,
          totalRows: params.rows.length,
          importedCount,
          duplicateCount,
          unmatchedCount,
          divergenceCount,
          errorCount,
          errorDetails: errorDetails.length > 0 ? errorDetails.slice(0, 30) : undefined,
          actorName: stamp.updatedByName,
          notes: params.notes?.slice(0, 600),
          ...stamp,
        }),
        ownerId: uid,
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        await saveIntegrationConfig(params.platform, { lastSyncAt: completedAt });
        await writeAuditLog({
          module: 'integrations',
          recordId: syncLogId,
          recordLabel: `Sync ${params.platform.toUpperCase()} (${params.sourceType.toUpperCase()}): ${importedCount} importados, ${duplicateCount} duplicados`,
          action: 'create',
        });
      } catch (err) {
        errorCount++;
        handleFirestoreError(err, OperationType.CREATE, `integration_sync_logs/${syncLogId}`);
      }

      return {
        syncLogId,
        importedCount,
        duplicateCount,
        unmatchedCount,
        divergenceCount,
        errorCount,
        replacedCount: replacedRecordIds.size,
      };
    },
    [
      uid,
      integrationRecords,
      groupIntegrationRecords,
      rawIntegrationRecords,
      vehicles,
      rawVehicles,
      clients,
      rawClients,
      contracts,
      rawContracts,
      driverAssignments,
      rawDriverAssignments,
      fleetCardAssignments,
      rawFleetCardAssignments,
      groupClients,
      groupVehicles,
      groupContracts,
      groupDriverAssignments,
      groupFleetCardAssignments,
      activeCompany,
      primaryCompanyId,
      actorStamp,
      saveIntegrationConfig,
      writeAuditLog,
      attachAuditToBatch,
    ]
  );

  const cleanupDuplicateIntegrationRecords = useCallback(
    async (options?: {
      periodStart?: string;
      periodEnd?: string;
      scope?: 'company' | 'group';
    }): Promise<{ removedCount: number }> => {
      if (!uid) return { removedCount: 0 };
      const sourceList =
        options?.scope === 'company' ? integrationRecords : groupIntegrationRecords;
      const filtered =
        options?.periodStart && options?.periodEnd
          ? sourceList.filter((r) => {
              if (r.deletedAt) return false;
              const opDate = getOperationalRecordDate(r);
              return Boolean(opDate && opDate >= options.periodStart! && opDate <= options.periodEnd!);
            })
          : sourceList.filter((r) => !r.deletedAt);

      const { duplicateIds } = deduplicateOperationalIntegrationRecords(filtered);
      if (duplicateIds.length === 0) return { removedCount: 0 };

      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      for (let i = 0; i < duplicateIds.length; i += 200) {
        const chunk = duplicateIds.slice(i, i + 200);
        const batch = writeBatch(db);
        for (const dupId of chunk) {
          batch.update(doc(db, 'integration_records', dupId), {
            deletedAt: nowIso,
            deletedBy: stamp.updatedBy,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      await writeAuditLog({
        module: 'integrations',
        recordId: `dedup_${Date.now()}`,
        recordLabel: `Limpeza de ${duplicateIds.length} registo(s) duplicado(s) de integrações${options?.periodStart ? ` (${options.periodStart} a ${options.periodEnd})` : ''}`,
        action: 'soft_delete',
      });

      return { removedCount: duplicateIds.length };
    },
    [uid, integrationRecords, groupIntegrationRecords, actorStamp, writeAuditLog]
  );

  const updateIntegrationRecord = useCallback(
    async (id: string, updates: Partial<IntegrationRecord>) => {
      if (!uid) return;
      const stamp = actorStamp();
      const existingRec = rawIntegrationRecords.find((r) => r.id === id);

      const ALLOWED_KEYS = new Set<string>([
        'companyId', 'branchId', 'deletedAt', 'deletedBy', 'deletedByName', 'updatedBy', 'updatedByName',
        'platform', 'syncLogId', 'sourceType', 'externalHash', 'externalId', 'recordDate', 'occurredAt',
        'periodStart', 'periodEnd', 'vehiclePlate', 'matchedVehicleId', 'driverName', 'driverExternalCode',
        'matchedDriverId', 'matchedContractId', 'matchedContractNumber', 'clientId', 'clientName',
        'grossAmount', 'feeOrCommission', 'tips', 'incentives', 'adjustments', 'netAmount',
        'tripsCount', 'fuelLiters', 'electricKwh', 'fuelTypeLabel', 'cardOrIdentifier',
        'stationOrLocation', 'tollOrParkingType', 'paymentStatus', 'bankReconciled', 'odometerKm',
        'gpsLat', 'gpsLng', 'ignitionOn', 'movementAlert',
        'attributionStatus', 'attributionReason', 'costBearer',
        'sourceDocumentName', 'sourceDocumentUrl', 'sourceDocumentMime',
        'supplierInvoiceId', 'supplierInvoiceNumber', 'companyAccountLabel', 'importedBy', 'importedAt',
        'matchStatus', 'divergenceReason', 'approvedBy', 'approvedAt',
        'linkedTransactionId', 'linkedTvdeId', 'billedToClientTxId', 'notes',
      ]);

      const MAX_STRING_LEN: Record<string, number> = {
        companyId: 128,
        syncLogId: 128,
        externalHash: 128,
        externalId: 120,
        recordDate: 32,
        occurredAt: 40,
        periodStart: 32,
        periodEnd: 32,
        vehiclePlate: 32,
        matchedVehicleId: 128,
        driverName: 160,
        driverExternalCode: 80,
        matchedDriverId: 128,
        matchedContractId: 128,
        matchedContractNumber: 60,
        clientId: 128,
        clientName: 160,
        fuelTypeLabel: 60,
        cardOrIdentifier: 80,
        stationOrLocation: 180,
        movementAlert: 180,
        attributionReason: 300,
        divergenceReason: 500,
        approvedBy: 120,
        approvedAt: 40,
        linkedTransactionId: 128,
        linkedTvdeId: 128,
        billedToClientTxId: 128,
        notes: 1500,
      };

      const CLEARABLE_FIELDS = new Set<string>([
        'matchedDriverId',
        'driverName',
        'matchedVehicleId',
        'vehiclePlate',
        'matchedContractId',
        'matchedContractNumber',
        'clientId',
        'clientName',
        'divergenceReason',
        'notes',
      ]);

      const payload: Record<string, unknown> = {
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      };

      // Heal any legacy/corrupted keys or oversized values already stored on the existing document
      if (existingRec) {
        const rawExisting = existingRec as unknown as Record<string, unknown>;
        for (const [k, v] of Object.entries(rawExisting)) {
          if (k === 'id' || k === 'ownerId' || k === 'createdAt' || k === 'updatedAt') continue;
          if (!ALLOWED_KEYS.has(k)) {
            payload[k] = deleteField();
            continue;
          }
          if (typeof v === 'string' && MAX_STRING_LEN[k] && v.length > MAX_STRING_LEN[k]) {
            payload[k] = v.slice(0, MAX_STRING_LEN[k]);
          }
        }
        if (typeof rawExisting.recordDate !== 'string' || rawExisting.recordDate.length < 8) {
          payload.recordDate = new Date().toISOString().slice(0, 10);
        }
        if (typeof rawExisting.externalHash !== 'string' || rawExisting.externalHash.length < 4) {
          payload.externalHash = `heal_${id}`.slice(0, 128);
        }
        if (typeof rawExisting.grossAmount !== 'number' || !Number.isFinite(rawExisting.grossAmount)) {
          payload.grossAmount = Number(rawExisting.netAmount) || 0;
        }
        if (typeof rawExisting.netAmount !== 'number' || !Number.isFinite(rawExisting.netAmount)) {
          payload.netAmount = Number(rawExisting.grossAmount) || 0;
        }
        if (!rawExisting.ownerId) {
          payload.ownerId = uid;
        }
        const rawCreatedAt = rawExisting.createdAt;
        if (!rawCreatedAt || typeof rawCreatedAt === 'string') {
          payload.createdAt = serverTimestamp();
        }
      }

      for (const [k, v] of Object.entries(updates)) {
        if (!ALLOWED_KEYS.has(k)) continue;
        if (v === undefined || v === '') {
          if (CLEARABLE_FIELDS.has(k) && existingRec && (existingRec as unknown as Record<string, unknown>)[k] !== undefined) {
            payload[k] = deleteField();
          }
          continue;
        }
        if (typeof v === 'string') {
          const maxLen = MAX_STRING_LEN[k];
          payload[k] = maxLen ? v.slice(0, maxLen) : v;
        } else if (typeof v === 'number') {
          if (Number.isFinite(v)) payload[k] = v;
        } else {
          payload[k] = v;
        }
      }

      try {
        await updateDoc(doc(db, 'integration_records', id), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `integration_records/${id}`);
      }
    },
    [uid, actorStamp, rawIntegrationRecords]
  );

  const postIntegrationRecordToErp = useCallback(
    async (
      record: IntegrationRecord,
      mode: 'finance' | 'tvde' | 'bill_client' | 'update_km'
    ): Promise<{ ok: boolean; message: string }> => {
      if (!uid) return { ok: false, message: 'Sessão inválida.' };
      const stamp = actorStamp();
      const batch = writeBatch(db);

      try {
        if (mode === 'update_km') {
          if (!record.matchedVehicleId || !record.odometerKm) {
            return { ok: false, message: 'Associe primeiro uma viatura e verifique a quilometragem.' };
          }
          batch.update(doc(db, 'vehicles', record.matchedVehicleId), {
            currentKm: record.odometerKm,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'integration_records', record.id), {
            matchStatus: 'approved',
            approvedBy: stamp.updatedByName,
            approvedAt: new Date().toISOString(),
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          return { ok: true, message: `Odómetro da viatura ${record.vehiclePlate} atualizado para ${record.odometerKm} km.` };
        }

        if (mode === 'tvde') {
          if (!record.matchedDriverId || !record.matchedVehicleId) {
            return { ok: false, message: 'Associe um motorista e uma viatura antes de lançar no módulo TVDE.' };
          }
          const tvdeId = generateId('tvde');
          batch.set(doc(db, 'tvde_earnings', tvdeId), {
            ...cleanUndefined({
              platform: record.platform === 'uber' || record.platform === 'bolt' || record.platform === 'uber_eats' ? record.platform : 'other',
              driverId: record.matchedDriverId,
              driverName: record.driverName || 'Motorista',
              vehicleId: record.matchedVehicleId,
              vehiclePlate: record.vehiclePlate || 'N/A',
              periodStart: record.periodStart || record.recordDate,
              periodEnd: record.periodEnd || record.recordDate,
              grossAmount: Math.max(0, record.grossAmount),
              platformFee: Math.max(0, record.feeOrCommission || 0),
              netAmount: record.netAmount,
              tips: record.tips || 0,
              status: 'pending',
              notes: `Importado de ${record.platform.toUpperCase()} (${record.externalId || record.id})`,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
          batch.update(doc(db, 'integration_records', record.id), {
            linkedTvdeId: tvdeId,
            matchStatus: 'approved',
            approvedBy: stamp.updatedByName,
            approvedAt: new Date().toISOString(),
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          return { ok: true, message: 'Registo lançado no módulo TVDE com sucesso.' };
        }

        if (mode === 'bill_client') {
          const amount =
            record.platform === 'prio_electric'
              ? Math.abs(record.netAmount || record.grossAmount)
              : Math.abs(record.netAmount || record.grossAmount);
          if (amount <= 0) return { ok: false, message: 'Valor nulo — nada a cobrar ao cliente.' };
          const txId = generateId('tx');
          const clientName = record.clientName || record.driverName || 'Cliente / Motorista';
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `COB-${record.platform.toUpperCase()}-${record.recordDate.replace(/-/g, '')}`.slice(0, 50),
              type: 'income',
              category: record.platform === 'via_verde' ? 'tolls' : 'services',
              description: `Débito ${record.platform.toUpperCase()} (${record.vehiclePlate || ''}) ${record.stationOrLocation || ''}`.trim().slice(0, 240),
              amount,
              netAmount: amount,
              vatAmount: 0,
              vatRate: 0,
              date: record.recordDate,
              competenceDate: record.recordDate,
              dueDate: record.recordDate,
              status: 'pending',
              paymentMethod: activeCompany.country === 'BR' ? 'pix' : 'bank_transfer',
              vehicleId: record.matchedVehicleId,
              vehiclePlate: record.vehiclePlate,
              contractId: record.matchedContractId,
              contractNumber: record.matchedContractNumber,
              clientId: record.clientId || record.matchedDriverId,
              clientName,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
          batch.update(doc(db, 'integration_records', record.id), {
            billedToClientTxId: txId,
            matchStatus: 'billed',
            approvedBy: stamp.updatedByName,
            approvedAt: new Date().toISOString(),
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
          await batch.commit();
          return { ok: true, message: `Cobrança lançada em Contas a Receber para ${clientName}.` };
        }

        // Default: post to Finance (expense for Prio/Galp/ViaVerde, income for Uber/Bolt/UberEats)
        const isIncome = record.platform === 'uber' || record.platform === 'bolt' || record.platform === 'uber_eats';
        const amount = Math.abs(
          isIncome || record.platform === 'prio_electric'
            ? record.netAmount || record.grossAmount
            : record.netAmount || record.grossAmount
        );
        if (amount <= 0) return { ok: false, message: 'Montante igual a zero.' };
        const txId = generateId('tx');
        const category =
          record.platform === 'uber'
            ? 'tvde_uber'
            : record.platform === 'bolt'
              ? 'tvde_bolt'
              : record.platform === 'uber_eats'
                ? 'tvde_eats'
                : record.platform === 'via_verde'
                  ? 'tolls'
                  : 'fuel';

        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: `${record.platform.toUpperCase()}-${record.externalId || record.id.slice(-6)}`.slice(0, 50),
            type: isIncome ? 'income' : 'expense',
            category,
            description: `${record.platform.toUpperCase()} · ${record.vehiclePlate || record.driverName || ''} ${record.stationOrLocation || ''}`.trim().slice(0, 240),
            amount,
            date: record.recordDate,
            competenceDate: record.recordDate,
            dueDate: record.recordDate,
            status: 'pending',
            paymentMethod: isIncome ? 'bank_transfer' : 'direct_debit',
            vehicleId: record.matchedVehicleId,
            vehiclePlate: record.vehiclePlate,
            driverId: record.matchedDriverId,
            driverName: record.driverName,
            contractId: record.matchedContractId,
            contractNumber: record.matchedContractNumber,
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'integration_records', record.id), {
          linkedTransactionId: txId,
          matchStatus: 'approved',
          approvedBy: stamp.updatedByName,
          approvedAt: new Date().toISOString(),
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return { ok: true, message: 'Movimento lançado em Finanças com sucesso.' };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Erro ao lançar registo.' };
      }
    },
    [uid, activeCompany, actorStamp]
  );

  const deleteIntegrationRecord = useCallback(
    async (id: string) => {
      const prev = rawIntegrationRecords.find((r) => r.id === id);
      await softDeleteHelper('integration_records', id, prev ? `${prev.platform.toUpperCase()} — ${prev.recordDate}` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawIntegrationRecords, softDeleteHelper]
  );

  const deleteIntegrationSyncLog = useCallback(
    async (id: string) => {
      const prev = rawIntegrationSyncLogs.find((l) => l.id === id);
      await softDeleteHelper('integration_sync_logs', id, prev ? `Sync ${prev.platform.toUpperCase()} (${prev.startedAt})` : id, prev as unknown as Record<string, unknown> | undefined);
    },
    [rawIntegrationSyncLogs, softDeleteHelper]
  );

  const resetCompanyIntegrations = useCallback(
    async (options?: {
      companyId?: string;
      clearConfigs?: boolean;
      clearRecords?: boolean;
      clearSyncLogs?: boolean;
      clearFleetCards?: boolean;
    }): Promise<{
      ok: boolean;
      deletedConfigs: number;
      deletedRecords: number;
      deletedSyncLogs: number;
      deletedFleetCards: number;
      error?: string;
    }> => {
      if (!uid || !isAdmin) {
        return {
          ok: false,
          deletedConfigs: 0,
          deletedRecords: 0,
          deletedSyncLogs: 0,
          deletedFleetCards: 0,
          error: 'Apenas Administradores podem limpar e zerar as integrações da empresa.',
        };
      }
      const targetCompanyId = options?.companyId || activeCompany.id;
      const targetCompany =
        visibleCompanies.find((c) => c.id === targetCompanyId) || activeCompany;
      const matchesTargetCompany = (item: { companyId?: string }) =>
        item.companyId === targetCompanyId ||
        (!item.companyId &&
          targetCompany.country === 'PT' &&
          targetCompanyId === primaryCompanyId);

      const clearConfigs = options?.clearConfigs !== false;
      const clearRecords = options?.clearRecords !== false;
      const clearSyncLogs = options?.clearSyncLogs !== false;
      const clearFleetCards = options?.clearFleetCards === true;

      const configIds = clearConfigs
        ? rawIntegrationConfigs.filter(matchesTargetCompany).map((c) => c.id)
        : [];
      const recordIds = clearRecords
        ? rawIntegrationRecords.filter(matchesTargetCompany).map((r) => r.id)
        : [];
      const logIds = clearSyncLogs
        ? rawIntegrationSyncLogs.filter(matchesTargetCompany).map((l) => l.id)
        : [];
      const cardIds = clearFleetCards
        ? rawFleetCardAssignments.filter(matchesTargetCompany).map((c) => c.id)
        : [];

      const ops: Array<{ col: 'integration_configs' | 'integration_records' | 'integration_sync_logs' | 'fleet_card_assignments'; id: string }> = [
        ...configIds.map((id) => ({ col: 'integration_configs' as const, id })),
        ...recordIds.map((id) => ({ col: 'integration_records' as const, id })),
        ...logIds.map((id) => ({ col: 'integration_sync_logs' as const, id })),
        ...cardIds.map((id) => ({ col: 'fleet_card_assignments' as const, id })),
      ];

      try {
        const CHUNK_SIZE = 400;
        for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
          const slice = ops.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          for (const op of slice) {
            batch.delete(doc(db, op.col, op.id));
          }
          await batch.commit();
        }
        await writeAuditLog({
          module: 'integrations',
          recordId: targetCompanyId,
          recordLabel: `Reset Integrações · ${targetCompany.tradeName || targetCompany.companyName}`,
          action: 'permanent_delete',
          details: `Limpeza total de integrações da empresa ${targetCompany.companyName || targetCompany.tradeName}: ${configIds.length} config(s), ${recordIds.length} registo(s), ${logIds.length} lote(s), ${cardIds.length} cartão(ões).`.slice(0, 600),
        });
        return {
          ok: true,
          deletedConfigs: configIds.length,
          deletedRecords: recordIds.length,
          deletedSyncLogs: logIds.length,
          deletedFleetCards: cardIds.length,
        };
      } catch (err) {
        return {
          ok: false,
          deletedConfigs: 0,
          deletedRecords: 0,
          deletedSyncLogs: 0,
          deletedFleetCards: 0,
          error: formatSaveError(err, 'Erro ao limpar integrações da empresa.'),
        };
      }
    },
    [
      uid,
      isAdmin,
      activeCompany,
      visibleCompanies,
      primaryCompanyId,
      rawIntegrationConfigs,
      rawIntegrationRecords,
      rawIntegrationSyncLogs,
      rawFleetCardAssignments,
      writeAuditLog,
    ]
  );

  const saveFleetCardAssignment = useCallback(
    async (
      data: Omit<FleetCardAssignment, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('fca');
      const prev = existingId ? rawFleetCardAssignments.find((c) => c.id === existingId) : undefined;
      // Preserve the fleet card's owning company when editing across companies in the group
      const resolvedCompanyId = data.companyId || prev?.companyId;
      const resolvedBranchId = data.branchId !== undefined ? data.branchId : prev?.branchId;
      const stamp = actorStamp(resolvedCompanyId, resolvedBranchId);
      const payload = cleanUndefined({
        ...data,
        cardOrIdentifier: data.cardOrIdentifier.trim().slice(0, 80),
        vehiclePlate: data.vehiclePlate?.trim().toUpperCase().slice(0, 24),
        driverName: data.driverName?.trim().slice(0, 160),
        contractNumber: data.contractNumber?.trim().slice(0, 40),
        notes: data.notes?.trim().slice(0, 400),
        ...stamp,
      });
      try {
        if (existingId) {
          const updatePatch: Record<string, unknown> = {
            ...payload,
            updatedAt: serverTimestamp(),
          };
          // Explicitly clear optional association fields if removed during edit
          if (!data.vehicleId) {
            updatePatch.vehicleId = deleteField();
            updatePatch.vehiclePlate = deleteField();
          }
          if (!data.driverId) {
            updatePatch.driverId = deleteField();
            updatePatch.driverName = deleteField();
          }
          if (!data.contractId) {
            updatePatch.contractId = deleteField();
            updatePatch.contractNumber = deleteField();
          }
          if (!data.endDateTime) {
            updatePatch.endDateTime = deleteField();
          }
          if (!data.notes?.trim()) {
            updatePatch.notes = deleteField();
          }
          await updateDoc(doc(db, 'fleet_card_assignments', id), updatePatch);
        } else {
          await setDoc(doc(db, 'fleet_card_assignments', id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await writeAuditLog({
          module: 'integrations',
          recordId: id,
          recordLabel: `${data.provider.toUpperCase()} · ${data.cardOrIdentifier} (${data.vehiclePlate || data.driverName || 'Sem vínculo'})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as unknown as Record<string, unknown>,
        });
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `fleet_card_assignments/${id}`);
      }
      return id;
    },
    [uid, rawFleetCardAssignments, actorStamp, writeAuditLog]
  );

  const deleteFleetCardAssignment = useCallback(
    async (id: string) => {
      const prev = rawFleetCardAssignments.find((c) => c.id === id);
      await softDeleteHelper(
        'fleet_card_assignments',
        id,
        prev ? `${prev.provider.toUpperCase()} ${prev.cardOrIdentifier}` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawFleetCardAssignments, softDeleteHelper]
  );

  // ==================== SECTION 20: SEGUROS E SINISTROS ====================
  const saveInsurancePolicy = useCallback(
    async (
      data: Omit<InsurancePolicy, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      autoPostExpense = false
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('pol');
      const prev = existingId ? rawInsurancePolicies.find((p) => p.id === existingId) : undefined;
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        const freqMultiplier =
          data.paymentFrequency === 'monthly'
            ? 12
            : data.paymentFrequency === 'quarterly'
              ? 4
              : data.paymentFrequency === 'semiannual'
                ? 2
                : 1;
        const annualizedPremium =
          data.annualizedPremium ?? Math.round((Number(data.premiumAmount) || 0) * freqMultiplier * 100) / 100;

        let linkedTransactionId = data.linkedTransactionId || prev?.linkedTransactionId;
        if (!linkedTransactionId && autoPostExpense && data.premiumAmount > 0) {
          const txId = generateId('tx');
          linkedTransactionId = txId;
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `SEG-${data.policyNumber}`.slice(0, 50),
              type: 'expense',
              category: 'insurance',
              description: `Prémio Seguro ${data.insurerName} · Apólice ${data.policyNumber} (${data.vehiclePlate})`.slice(0, 240),
              amount: Math.round((Number(data.premiumAmount) || 0) * 100) / 100,
              date: data.startDate,
              competenceDate: data.startDate,
              dueDate: data.startDate,
              status: 'pending',
              paymentMethod: 'direct_debit',
              vehicleId: data.vehicleId,
              vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
              supplierName: data.insurerName.trim().slice(0, 140),
              costNature: 'fixed',
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        const authorizedUsages =
          data.authorizedUsages && data.authorizedUsages.length > 0
            ? Array.from(new Set(data.authorizedUsages)).slice(0, 6)
            : [data.primaryUsage];

        const payload = cleanUndefined({
          ...data,
          policyNumber: data.policyNumber.trim().slice(0, 80),
          insurerName: data.insurerName.trim().slice(0, 160),
          insurerPhone: data.insurerPhone?.trim().slice(0, 40),
          insurerEmail: data.insurerEmail?.trim().slice(0, 160),
          brokerName: data.brokerName?.trim().slice(0, 140),
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          vehicleModel: data.vehicleModel?.trim().slice(0, 140),
          authorizedUsages,
          greenCardNumber: data.greenCardNumber.trim().slice(0, 80),
          annualizedPremium,
          coverages: (data.coverages || []).slice(0, 30),
          attachments: data.attachments ? data.attachments.slice(0, 12) : undefined,
          linkedTransactionId,
          notes: data.notes?.trim().slice(0, 1500),
          ...stamp,
        });

        const ref = doc(db, 'insurance_policies', id);
        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Sync vehicle card insurance fields if policy is active/expiring
        if (data.status === 'active' || data.status === 'expiring') {
          const veh = rawVehicles.find((v) => v.id === data.vehicleId);
          if (veh) {
            batch.update(doc(db, 'vehicles', veh.id), {
              insuranceProvider: data.insurerName.trim().slice(0, 120),
              insurancePolicyNumber: data.policyNumber.trim().slice(0, 80),
              insuranceExpiry: data.expiryDate,
              insuranceCompany: deleteField(),
              insurancePolicy: deleteField(),
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        await writeAuditLog({
          module: 'insurance',
          recordId: id,
          recordLabel: `Apólice ${data.policyNumber} (${data.vehiclePlate})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `insurance_policies/${id}`);
        return id;
      }
    },
    [uid, rawInsurancePolicies, rawVehicles, actorStamp, writeAuditLog]
  );

  const deleteInsurancePolicy = useCallback(
    async (id: string) => {
      const prev = rawInsurancePolicies.find((p) => p.id === id);
      await softDeleteHelper(
        'insurance_policies',
        id,
        prev ? `${prev.policyNumber} (${prev.vehiclePlate})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawInsurancePolicies, softDeleteHelper]
  );

  const saveInsuranceClaim = useCallback(
    async (
      data: Omit<InsuranceClaim, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('clm');
      const prev = existingId ? rawInsuranceClaims.find((c) => c.id === existingId) : undefined;
      const batch = writeBatch(db);
      const stamp = actorStamp();
      try {
        const claimNumber =
          data.claimNumber.trim() ||
          `SIN-${new Date().getFullYear()}-${String(rawInsuranceClaims.length + 1).padStart(4, '0')}`;

        const payload = cleanUndefined({
          ...data,
          claimNumber: claimNumber.slice(0, 80),
          policyNumber: data.policyNumber?.trim().slice(0, 80),
          insurerName: data.insurerName.trim().slice(0, 160),
          insurerProcessRef: data.insurerProcessRef?.trim().slice(0, 80),
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          contractNumber: data.contractNumber?.trim().slice(0, 60),
          driverOrClientName: data.driverOrClientName?.trim().slice(0, 160),
          location: data.location.trim().slice(0, 250),
          description: data.description.trim().slice(0, 4000),
          policeReportNumber: data.policeReportNumber?.trim().slice(0, 80),
          thirdPartyName: data.thirdPartyName?.trim().slice(0, 160),
          thirdPartyPlate: data.thirdPartyPlate?.trim().toUpperCase().slice(0, 32),
          thirdPartyInsurer: data.thirdPartyInsurer?.trim().slice(0, 160),
          appraiserName: data.appraiserName?.trim().slice(0, 140),
          appraisalSummary: data.appraisalSummary?.trim().slice(0, 1500),
          replacementVehiclePlate: data.replacementVehiclePlate?.trim().toUpperCase().slice(0, 24),
          repairWorkshop: data.repairWorkshop?.trim().slice(0, 160),
          photos: data.photos ? data.photos.slice(0, 12) : undefined,
          documents: data.documents ? data.documents.slice(0, 12) : undefined,
          notes: data.notes?.trim().slice(0, 1500),
          ...stamp,
        });

        const ref = doc(db, 'insurance_claims', id);
        if (existingId) {
          batch.update(ref, payload);
        } else {
          batch.set(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Sync vehicle status to damaged when reporting an active accident / repair
        const veh = rawVehicles.find((v) => v.id === data.vehicleId);
        if (veh && !existingId && (data.status === 'reported' || data.status === 'under_appraisal' || data.status === 'in_repair')) {
          batch.update(doc(db, 'vehicles', veh.id), {
            status: data.status === 'in_repair' ? 'maintenance' : 'damaged',
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        await writeAuditLog({
          module: 'insurance',
          recordId: id,
          recordLabel: `Sinistro ${claimNumber} (${data.vehiclePlate})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `insurance_claims/${id}`);
        return id;
      }
    },
    [uid, rawInsuranceClaims, rawVehicles, actorStamp, writeAuditLog]
  );

  const deleteInsuranceClaim = useCallback(
    async (id: string) => {
      const prev = rawInsuranceClaims.find((c) => c.id === id);
      await softDeleteHelper(
        'insurance_claims',
        id,
        prev ? `${prev.claimNumber} (${prev.vehiclePlate})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawInsuranceClaims, softDeleteHelper]
  );

  // ==================== SECTION 21: MULTAS E PORTAGENS + AUTO-IDENTIFICAÇÃO ====================
  const identifyResponsibleDriver = useCallback(
    (vehicleIdOrPlate: string, infractionDateTime: string): DriverIdentificationMatch => {
      const cleanPlate = vehicleIdOrPlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const matchedVehicle = vehicles.find(
        (v) =>
          v.id === vehicleIdOrPlate ||
          v.plate.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === cleanPlate
      );
      const vehId = matchedVehicle?.id || vehicleIdOrPlate;
      const vehPlateNorm = (matchedVehicle?.plate || vehicleIdOrPlate)
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase();

      const dtIso = (infractionDateTime || '').trim();
      const dateOnly = dtIso.slice(0, 10);
      if (!vehPlateNorm || !dateOnly) {
        return {
          source: 'manual',
          confidence: 'none',
          explanation: 'Selecione a viatura e a data/hora da infração para identificar automaticamente o condutor.',
        };
      }

      // 1. Exact timestamp match on TVDE Driver-Vehicle Assignments (YYYY-MM-DDTHH:mm)
      const exactAssignment = driverAssignments.find((a) => {
        const sameVeh =
          a.vehicleId === vehId ||
          a.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === vehPlateNorm;
        if (!sameVeh) return false;
        const start = a.startDateTime.slice(0, 16);
        const target = dtIso.length >= 16 ? dtIso.slice(0, 16) : `${dateOnly}T12:00`;
        const end = a.endDateTime ? a.endDateTime.slice(0, 16) : '9999-12-31T23:59';
        return start <= target && target <= end;
      });

      if (exactAssignment) {
        const drv = clients.find((c) => c.id === exactAssignment.driverId);
        const linkedContract = contracts.find(
          (c) =>
            c.status !== 'cancelled' &&
            c.vehicleId === exactAssignment.vehicleId &&
            c.clientId === exactAssignment.driverId &&
            c.startDate <= dateOnly &&
            c.endDate >= dateOnly
        );
        return {
          driverId: exactAssignment.driverId,
          driverName: exactAssignment.driverName,
          driverNif: drv?.nif || drv?.cpfCnpj,
          driverLicense: drv?.drivingLicense?.number || drv?.licenseNumber,
          contractId: linkedContract?.id,
          contractNumber: linkedContract?.contractNumber,
          source: 'tvde_assignment',
          confidence: 'exact',
          explanation: `Identificado com precisão por associação TVDE (${exactAssignment.startDateTime.replace('T', ' ')} → ${exactAssignment.endDateTime ? exactAssignment.endDateTime.replace('T', ' ') : 'Atual'}).`,
        };
      }

      // 2. Date-range match on Contracts (Rent-a-Car, TVDE, Slot, etc.)
      const matchingContract = contracts.find((c) => {
        if (c.status === 'cancelled') return false;
        const sameVeh =
          c.vehicleId === vehId ||
          c.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === vehPlateNorm;
        return sameVeh && c.startDate <= dateOnly && c.endDate >= dateOnly;
      });

      if (matchingContract) {
        const cli = clients.find((c) => c.id === matchingContract.clientId);
        return {
          driverId: matchingContract.clientId,
          driverName: matchingContract.clientName,
          driverNif: cli?.nif || cli?.cpfCnpj,
          driverLicense: cli?.drivingLicense?.number || cli?.licenseNumber,
          contractId: matchingContract.id,
          contractNumber: matchingContract.contractNumber,
          source: 'contract',
          confidence: 'date_match',
          explanation: `Identificado pelo contrato ${matchingContract.contractNumber} (${matchingContract.startDate} a ${matchingContract.endDate}).`,
        };
      }

      // 3. Fallback: latest delivery movement before infractionDateTime
      const priorDeliveries = vehicleMovements
        .filter((m) => {
          const sameVeh =
            m.vehicleId === vehId ||
            m.vehiclePlate.replace(/[^A-Za-z0-9]/g, '').toUpperCase() === vehPlateNorm;
          return sameVeh && (m.movementType === 'delivery' || m.movementType === 'substitution') && m.dateTime.slice(0, 16) <= (dtIso.slice(0, 16) || `${dateOnly}T23:59`);
        })
        .sort((a, b) => b.dateTime.localeCompare(a.dateTime));

      if (priorDeliveries.length > 0 && priorDeliveries[0].clientId) {
        const mov = priorDeliveries[0];
        const cli = clients.find((c) => c.id === mov.clientId);
        return {
          driverId: mov.clientId,
          driverName: mov.clientName || cli?.name,
          driverNif: cli?.nif || cli?.cpfCnpj,
          driverLicense: cli?.drivingLicense?.number || cli?.licenseNumber,
          contractId: mov.contractId,
          contractNumber: mov.contractNumber,
          source: 'movement',
          confidence: 'date_match',
          explanation: `Identificado pelo último movimento de entrega em ${mov.dateTime.replace('T', ' ')}.`,
        };
      }

      return {
        source: 'manual',
        confidence: 'none',
        explanation: 'Nenhum contrato ou associação TVDE ativa encontrada para esta matrícula e data/hora. Selecione manualmente se aplicável.',
      };
    },
    [vehicles, driverAssignments, contracts, vehicleMovements, clients]
  );

  const saveTrafficFineToll = useCallback(
    async (
      data: Omit<TrafficFineToll, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const id = existingId || generateId('tft');
      const prev = existingId ? rawTrafficFinesTolls.find((f) => f.id === existingId) : undefined;
      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      try {
        const history = [
          ...(data.history || prev?.history || []),
          {
            id: generateId('hist'),
            date: nowIso,
            action: existingId ? 'Processo atualizado' : 'Processo registado',
            actorName: stamp.updatedByName,
            details: `${data.recordType === 'toll' ? 'Portagem' : 'Multa'} ${data.processNumber} · Estado: ${data.status}`,
          },
        ].slice(-60);

        const payload = cleanUndefined({
          ...data,
          processNumber: data.processNumber.trim().slice(0, 80),
          authority: data.authority.trim().slice(0, 160),
          vehiclePlate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
          location: data.location?.trim().slice(0, 240),
          description: data.description.trim().slice(0, 2000),
          identifiedDriverName: data.identifiedDriverName?.trim().slice(0, 160),
          identifiedDriverNif: data.identifiedDriverNif?.trim().slice(0, 36),
          identifiedDriverLicense: data.identifiedDriverLicense?.trim().slice(0, 60),
          contractNumber: data.contractNumber?.trim().slice(0, 60),
          contestReason: data.contestReason?.trim().slice(0, 1200),
          paymentReference: data.paymentReference?.trim().slice(0, 80),
          documents: data.documents ? data.documents.slice(0, 10) : undefined,
          history,
          notes: data.notes?.trim().slice(0, 1200),
          ...stamp,
        });

        const ref = doc(db, 'traffic_fines_tolls', id);
        if (existingId) {
          await updateDoc(ref, payload);
        } else {
          await setDoc(ref, { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        await writeAuditLog({
          module: 'fines_tolls',
          recordId: id,
          recordLabel: `${data.recordType === 'toll' ? 'Portagem' : 'Multa'} ${data.processNumber} (${data.vehiclePlate})`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `traffic_fines_tolls/${id}`);
        return id;
      }
    },
    [uid, rawTrafficFinesTolls, actorStamp, writeAuditLog]
  );

  const payTrafficFineToll = useCallback(
    async (
      record: TrafficFineToll,
      params: { paidDate: string; paymentReference?: string; bankAccountId?: string; method?: PaymentMethod }
    ) => {
      if (!uid) return;
      const stamp = actorStamp();
      const batch = writeBatch(db);
      const nowIso = new Date().toISOString();
      const txId = generateId('tx');
      try {
        const amt = Math.round((Number(record.amount) || 0) * 100) / 100;
        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: `${record.recordType === 'toll' ? 'PORT' : 'MULTA'}-${record.processNumber}`.slice(0, 50),
            type: 'expense',
            category: record.recordType === 'toll' ? 'tolls' : 'tax',
            description: `Pagamento ${record.recordType === 'toll' ? 'Portagem' : 'Multa'} ${record.processNumber} · ${record.authority} (${record.vehiclePlate})`.slice(0, 240),
            amount: amt,
            paidAmount: amt,
            date: params.paidDate,
            competenceDate: record.infractionDateTime.slice(0, 10),
            dueDate: record.dueDate,
            paidDate: params.paidDate,
            status: 'paid',
            paymentMethod: params.method || 'multibanco',
            bankAccountId: params.bankAccountId || undefined,
            vehicleId: record.vehicleId,
            vehiclePlate: record.vehiclePlate,
            clientId: record.identifiedDriverId || undefined,
            clientName: record.identifiedDriverName || undefined,
            contractId: record.contractId || undefined,
            contractNumber: record.contractNumber || undefined,
            supplierName: record.authority.slice(0, 140),
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        if (params.bankAccountId) {
          const bank = rawBankAccounts.find((b) => b.id === params.bankAccountId);
          if (bank) {
            batch.update(doc(db, 'bank_accounts', bank.id), {
              currentBalance: Math.round((bank.currentBalance - amt) * 100) / 100,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const nextHistory = [
          ...(record.history || []),
          {
            id: generateId('hist'),
            date: nowIso,
            action: 'Pago pela empresa',
            actorName: stamp.updatedByName,
            details: `Valor ${amt.toFixed(2)} pago em ${params.paidDate}${params.paymentReference ? ` · Ref: ${params.paymentReference}` : ''}`,
          },
        ].slice(-60);

        batch.update(doc(db, 'traffic_fines_tolls', record.id), {
          paidByCompany: true,
          paidDate: params.paidDate,
          paymentReference: params.paymentReference?.trim().slice(0, 80) || record.paymentReference || '',
          companyPaymentTxId: txId,
          status: record.chargeAuthorized ? record.status : 'paid_by_company',
          history: nextHistory,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        await writeAuditLog({
          module: 'fines_tolls',
          recordId: record.id,
          recordLabel: `Pagamento ${record.processNumber} (${record.vehiclePlate})`,
          action: 'update',
          before: { paidByCompany: record.paidByCompany, status: record.status },
          after: { paidByCompany: true, paidDate: params.paidDate, txId },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `traffic_fines_tolls/${record.id}`);
      }
    },
    [uid, rawBankAccounts, actorStamp, writeAuditLog]
  );

  const authorizeChargeTrafficFineToll = useCallback(
    async (
      record: TrafficFineToll,
      params: {
        target: 'tvde_settlement' | 'accounts_receivable' | 'deposit_deduction' | 'company_absorbed';
        adminFee?: number;
        notes?: string;
      }
    ) => {
      if (!uid) return;
      const stamp = actorStamp();
      const batch = writeBatch(db);
      const nowIso = new Date().toISOString();
      const fee = Math.round(Math.max(0, Number(params.adminFee) || 0) * 100) / 100;
      const total = Math.round(((Number(record.amount) || 0) + fee) * 100) / 100;

      try {
        let receivableTxId = record.receivableTxId;
        let nextStatus: TrafficFineToll['status'] =
          params.target === 'company_absorbed'
            ? 'archived'
            : params.target === 'accounts_receivable'
              ? 'charged_to_driver'
              : 'charge_approved';

        if (params.target === 'accounts_receivable' && !receivableTxId && total > 0) {
          const txId = generateId('tx');
          receivableTxId = txId;
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `COB-${record.processNumber}`.slice(0, 50),
              type: 'income',
              category: 'services',
              description: `Reembolso ${record.recordType === 'toll' ? 'Portagem' : 'Multa'} ${record.processNumber} (${record.vehiclePlate}) — ${record.identifiedDriverName || 'Condutor'}`.slice(0, 240),
              amount: total,
              date: nowIso.slice(0, 10),
              competenceDate: record.infractionDateTime.slice(0, 10),
              dueDate: record.dueDate,
              status: 'pending',
              paymentMethod: 'bank_transfer',
              vehicleId: record.vehicleId,
              vehiclePlate: record.vehiclePlate,
              clientId: record.identifiedDriverId || undefined,
              clientName: record.identifiedDriverName || undefined,
              contractId: record.contractId || undefined,
              contractNumber: record.contractNumber || undefined,
              notes: params.notes?.trim().slice(0, 600),
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        const targetLabel =
          params.target === 'tvde_settlement'
            ? 'Acerto Semanal TVDE'
            : params.target === 'accounts_receivable'
              ? 'Conta a Receber (Finanças)'
              : params.target === 'deposit_deduction'
                ? 'Desconto em Caução'
                : 'Assumido pela Empresa';

        const nextHistory = [
          ...(record.history || []),
          {
            id: generateId('hist'),
            date: nowIso,
            action: 'Cobrança autorizada',
            actorName: stamp.updatedByName,
            details: `Destino: ${targetLabel} · Total: ${total.toFixed(2)} (Taxa adm.: ${fee.toFixed(2)})${params.notes ? ` · ${params.notes}` : ''}`,
          },
        ].slice(-60);

        batch.update(doc(db, 'traffic_fines_tolls', record.id), {
          ...cleanUndefined({
            adminFee: fee,
            totalToCharge: total,
            chargeAuthorized: params.target !== 'company_absorbed',
            chargeAuthorizedBy: stamp.updatedByName,
            chargeAuthorizedAt: nowIso,
            chargeTarget: params.target,
            receivableTxId,
            status: nextStatus,
            history: nextHistory,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          }),
        });

        await batch.commit();
        await writeAuditLog({
          module: 'fines_tolls',
          recordId: record.id,
          recordLabel: `Cobrança Autorizada ${record.processNumber} → ${targetLabel}`,
          action: 'update',
          before: { status: record.status, chargeAuthorized: record.chargeAuthorized },
          after: { status: nextStatus, chargeTarget: params.target, totalToCharge: total },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `traffic_fines_tolls/${record.id}`);
      }
    },
    [uid, actorStamp, writeAuditLog]
  );

  const deleteTrafficFineToll = useCallback(
    async (id: string) => {
      const prev = rawTrafficFinesTolls.find((f) => f.id === id);
      await softDeleteHelper(
        'traffic_fines_tolls',
        id,
        prev ? `${prev.processNumber} (${prev.vehiclePlate})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawTrafficFinesTolls, softDeleteHelper]
  );

  // ==================== SECTION 22: COMPRA E VENDA DE VIATURAS ====================

  const saveVehicleSaleDeal = useCallback(
    async (
      data: Omit<VehicleSaleDeal, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string,
      options?: { postToFinance?: boolean; generateInvoice?: boolean; postAccounting?: boolean }
    ): Promise<string> => {
      if (!uid) return '';
      const stamp = actorStamp();
      const id = existingId || generateId('vsale');
      const prev = existingId ? rawVehicleSales.find((s) => s.id === existingId) : undefined;

      const totalCost =
        Math.round(
          ((Number(data.purchasePrice) || 0) +
            (Number(data.preparationCost) || 0) +
            (Number(data.repairsCost) || 0) +
            (Number(data.transportCost) || 0) +
            (Number(data.legalizationCost) || 0) +
            (Number(data.otherCosts) || 0)) *
            100
        ) / 100;

      const effectiveSalePrice =
        Number(data.agreedSalePrice) > 0
          ? Number(data.agreedSalePrice)
          : Number(data.askingPrice) || 0;
      const commissionAmount =
        Number(data.commissionAmount) > 0
          ? Number(data.commissionAmount)
          : Number(data.commissionRatePct) > 0
            ? Math.round(((effectiveSalePrice * Number(data.commissionRatePct)) / 100) * 100) / 100
            : 0;

      const grossProfit = Math.round((effectiveSalePrice - totalCost) * 100) / 100;
      const netProfit = Math.round((grossProfit - commissionAmount) * 100) / 100;
      const marginRealizedPct =
        effectiveSalePrice > 0 ? Math.round((netProfit / effectiveSalePrice) * 1000) / 10 : 0;

      let linkedSaleTxId = prev?.linkedSaleTxId || data.linkedSaleTxId;
      let linkedCostTxId = prev?.linkedCostTxId || data.linkedCostTxId;
      let linkedInvoiceId = prev?.linkedInvoiceId || data.linkedInvoiceId;
      let linkedJournalEntryId = prev?.linkedJournalEntryId || data.linkedJournalEntryId;

      const isConcluded = data.status === 'sold' || data.status === 'delivered';
      const batch = writeBatch(db);
      const todayIso = new Date().toISOString().slice(0, 10);
      const saleDate = data.deliveryDate || data.stockEntryDate || todayIso;

      try {
        // Ensure a real fleet vehicle document exists before writing vehicle_sales (required by Firestore rules)
        let resolvedVehicleId = data.vehicleId?.trim() || '';
        const nextVehicleStatus: Vehicle['status'] = isConcluded
          ? 'sold'
          : data.status === 'reserved'
            ? 'reserved'
            : data.status === 'cancelled'
              ? 'available'
              : 'for_sale';

        if (!resolvedVehicleId) {
          const existingByPlate = rawVehicles.find(
            (v) => v.plate.toUpperCase() === data.vehiclePlate.trim().toUpperCase()
          );
          if (existingByPlate) {
            resolvedVehicleId = existingByPlate.id;
          } else {
            const newVehId = generateId('veh');
            const labelParts = data.vehicleLabel.trim().split(/\s+/);
            const brand = (labelParts[0] || 'Viatura').slice(0, 60);
            const model = (labelParts.slice(1).join(' ') || data.vehiclePlate).slice(0, 80);
            const yearMatch = data.vehicleLabel.match(/\b(19|20)\d{2}\b/);
            const parsedYear = yearMatch ? Number(yearMatch[0]) : new Date().getFullYear();
            await setDoc(doc(db, 'vehicles', newVehId), {
              ...cleanUndefined({
                plate: data.vehiclePlate.trim().toUpperCase().slice(0, 24),
                brand,
                model,
                year: parsedYear >= 1950 && parsedYear <= 2100 ? parsedYear : new Date().getFullYear(),
                vin: data.vin?.trim() || undefined,
                fuelType: 'diesel',
                transmission: 'manual',
                status: nextVehicleStatus,
                currentKm: Number(data.deliveryKm) || 0,
                dailyRate: 0,
                acquisitionDate: data.stockEntryDate || todayIso,
                purchasePrice: Number(data.purchasePrice) || 0,
                supplier: data.purchaseSupplier?.trim() || undefined,
                salePrice: effectiveSalePrice > 0 ? effectiveSalePrice : Number(data.askingPrice) || 0,
                notes: `Criada automaticamente via Compra & Venda (${data.dealNumber}).`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            resolvedVehicleId = newVehId;
          }
        }

        const linkedVehicle = rawVehicles.find((v) => v.id === resolvedVehicleId);
        if (linkedVehicle) {
          batch.update(doc(db, 'vehicles', linkedVehicle.id), {
            status: nextVehicleStatus,
            salePrice: effectiveSalePrice > 0 ? effectiveSalePrice : linkedVehicle.salePrice || 0,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });
        }

        if (isConcluded && options?.postToFinance && !linkedSaleTxId && effectiveSalePrice > 0) {
          const txId = generateId('tx');
          linkedSaleTxId = txId;
          const netCashReceivable = Math.max(
            0,
            Math.round((effectiveSalePrice - (Number(data.tradeInValue) || 0)) * 100) / 100
          );
          const isPaidNow = data.paymentMode === 'cash_transfer' || data.paymentMode === 'financing';
          batch.set(doc(db, 'transactions', txId), {
            ...cleanUndefined({
              reference: `VDA-${data.dealNumber}`.slice(0, 50),
              type: 'income',
              category: 'vehicle_sale',
              description: `Venda de Viatura ${data.vehiclePlate} (${data.vehicleLabel}) — ${data.buyerName || 'Comprador'}`.slice(0, 240),
              amount: netCashReceivable > 0 ? netCashReceivable : effectiveSalePrice,
              paidAmount: isPaidNow
                ? netCashReceivable > 0
                  ? netCashReceivable
                  : effectiveSalePrice
                : Number(data.financingDownPayment) || 0,
              date: saleDate,
              competenceDate: saleDate,
              dueDate: saleDate,
              paidDate: isPaidNow ? saleDate : undefined,
              status: isPaidNow ? 'paid' : 'pending',
              paymentMethod: 'bank_transfer',
              vehicleId: resolvedVehicleId,
              vehiclePlate: data.vehiclePlate,
              clientId: data.buyerClientId || undefined,
              clientName: data.buyerName || undefined,
              operationType: 'vehicle_sale',
              notes: `Custo total: ${totalCost.toFixed(2)} · Lucro líquido: ${netProfit.toFixed(2)}`,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });

          if (commissionAmount > 0 && !linkedCostTxId) {
            const cTxId = generateId('tx');
            linkedCostTxId = cTxId;
            batch.set(doc(db, 'transactions', cTxId), {
              ...cleanUndefined({
                reference: `COM-${data.dealNumber}`.slice(0, 50),
                type: 'expense',
                category: 'other',
                description: `Comissão venda ${data.vehiclePlate} (${data.salespersonName || 'Comercial'})`.slice(0, 240),
                amount: commissionAmount,
                date: saleDate,
                competenceDate: saleDate,
                dueDate: saleDate,
                status: 'pending',
                paymentMethod: 'bank_transfer',
                vehicleId: resolvedVehicleId,
                vehiclePlate: data.vehiclePlate,
                operationType: 'vehicle_sale',
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
          }
        }

        if (isConcluded && options?.generateInvoice && !linkedInvoiceId && effectiveSalePrice > 0) {
          const invId = generateId('inv');
          linkedInvoiceId = invId;
          const docNum = `FT VDA/${new Date().getFullYear()}/${String(rawInvoices.length + 1).padStart(4, '0')}`;
          const vatRate = activeCompany.country === 'BR' ? 0 : 23;
          const netVal =
            vatRate > 0 ? Math.round((effectiveSalePrice / (1 + vatRate / 100)) * 100) / 100 : effectiveSalePrice;
          const vatVal = Math.round((effectiveSalePrice - netVal) * 100) / 100;
          const atcud = buildDemoAtcud(rawInvoices.length + 1);
          const qrPayload = buildPortugueseQrPayload({
            companyTaxId: activeCompany.taxId || '518000000',
            clientTaxId: data.buyerNif || '999999990',
            clientCountry: activeCompany.country === 'BR' ? 'BR' : 'PT',
            docType: 'invoice',
            status: 'N',
            issueDate: saleDate,
            documentNumber: docNum,
            atcud,
            subtotalNet: netVal,
            totalVat: vatVal,
            totalGross: effectiveSalePrice,
            fiscalMode: 'demo_test',
          });
          const invPaid =
            data.paymentMode === 'cash_transfer'
              ? effectiveSalePrice
              : Math.min(effectiveSalePrice, Number(data.financingDownPayment) || 0);
          const invPending = Math.max(0, Math.round((effectiveSalePrice - invPaid) * 100) / 100);
          batch.set(doc(db, 'invoices', invId), {
            ...cleanUndefined({
              docType: 'invoice',
              seriesCode: `FTVDA${new Date().getFullYear()}`,
              documentNumber: docNum,
              issueDate: saleDate,
              dueDate: saleDate,
              competenceDate: saleDate,
              clientId: data.buyerClientId || undefined,
              clientName: data.buyerName || 'Comprador Viatura',
              clientTaxId: data.buyerNif || '999999990',
              clientEmail: data.buyerEmail || undefined,
              vehicleId: resolvedVehicleId,
              vehiclePlate: data.vehiclePlate,
              operationType: 'vehicle_sale',
              items: [
                {
                  id: generateId('iline'),
                  description: `Venda de viatura ${data.vehicleLabel} — Matrícula ${data.vehiclePlate}${data.vin ? ` (VIN ${data.vin})` : ''}`,
                  quantity: 1,
                  unitPrice: netVal,
                  discountPct: 0,
                  vatRate,
                  netAmount: netVal,
                  vatAmount: vatVal,
                  grossAmount: effectiveSalePrice,
                },
              ],
              subtotalNet: netVal,
              totalDiscount: 0,
              totalVat: vatVal,
              totalGross: effectiveSalePrice,
              paidAmount: invPaid,
              pendingAmount: invPending,
              paymentMethod: 'bank_transfer',
              status: invPending <= 0 ? 'paid' : invPaid > 0 ? 'partial' : 'issued',
              fiscalMode: 'demo_test',
              provider: 'none',
              atcud,
              qrPayload,
              atCommunicationStatus: 'demo_not_sent',
              linkedTransactionId: linkedSaleTxId,
              notes: `Processo de venda ${data.dealNumber}. Garantia: ${data.warrantyType} (${data.warrantyMonths} meses).`,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        if (isConcluded && options?.postAccounting && !linkedJournalEntryId && effectiveSalePrice > 0) {
          const jeId = generateId('je');
          linkedJournalEntryId = jeId;
          const totalDebit = Math.round((effectiveSalePrice + totalCost) * 100) / 100;
          batch.set(doc(db, 'journal_entries', jeId), {
            ...cleanUndefined({
              entryNumber: `LCT-VDA-${data.dealNumber}`.slice(0, 40),
              date: saleDate,
              competenceDate: saleDate,
              period: saleDate.slice(0, 7),
              journalType: 'sales',
              description: `Venda de viatura ${data.vehiclePlate} (${data.vehicleLabel}) — ${data.dealNumber}`.slice(0, 240),
              documentRef: data.dealNumber,
              sourceModule: 'vehicle_sales',
              sourceRecordId: id,
              status: 'posted',
              lines: [
                {
                  id: generateId('jl'),
                  accountCode: '2111',
                  accountName: 'Clientes c/c — Venda de Viaturas',
                  debit: effectiveSalePrice,
                  credit: 0,
                  vehicleId: resolvedVehicleId,
                  vehiclePlate: data.vehiclePlate,
                  description: `Faturação venda ${data.vehiclePlate}`,
                },
                {
                  id: generateId('jl'),
                  accountCode: '711',
                  accountName: 'Vendas de Mercadorias / Viaturas',
                  debit: 0,
                  credit: effectiveSalePrice,
                  vehicleId: resolvedVehicleId,
                  vehiclePlate: data.vehiclePlate,
                  description: `Proveito venda ${data.vehiclePlate}`,
                },
                ...(totalCost > 0
                  ? [
                      {
                        id: generateId('jl'),
                        accountCode: '611',
                        accountName: 'Custo das Viaturas Vendidas (CMVMC)',
                        debit: totalCost,
                        credit: 0,
                        vehicleId: resolvedVehicleId,
                        vehiclePlate: data.vehiclePlate,
                        description: `Apuramento custo total ${data.vehiclePlate}`,
                      },
                      {
                        id: generateId('jl'),
                        accountCode: '321',
                        accountName: 'Mercadorias — Stock de Viaturas',
                        debit: 0,
                        credit: totalCost,
                        vehicleId: resolvedVehicleId,
                        vehiclePlate: data.vehiclePlate,
                        description: `Abate de stock ${data.vehiclePlate}`,
                      },
                    ]
                  : []),
              ],
              totalDebit,
              totalCredit: totalDebit,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        const {
          id: _stripId,
          ownerId: _stripOwner,
          createdAt: _stripCreated,
          updatedAt: _stripUpdated,
          ...cleanDealInput
        } = data as Record<string, unknown>;

        const payload = cleanUndefined({
          ...cleanDealInput,
          vehicleId: resolvedVehicleId,
          totalCost,
          commissionAmount,
          grossProfit,
          netProfit,
          marginRealizedPct,
          linkedSaleTxId,
          linkedCostTxId,
          linkedInvoiceId,
          linkedJournalEntryId,
          ...stamp,
        });

        if (existingId) {
          batch.update(doc(db, 'vehicle_sales', id), { ...payload, updatedAt: serverTimestamp() });
        } else {
          batch.set(doc(db, 'vehicle_sales', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }

        // Auto-unpublish website sale ad when concluded
        if (isConcluded && websiteConfig?.listings?.some((l) => l.vehicleId === resolvedVehicleId && l.published)) {
          const nextListings = websiteConfig.listings.map((l) =>
            l.vehicleId === resolvedVehicleId
              ? { ...l, published: false, categories: l.categories.filter((c) => c !== 'sale') }
              : l
          );
          batch.set(
            doc(db, 'website_config', websiteConfig.id || 'default'),
            {
              ...cleanUndefined({ ...websiteConfig, listings: nextListings, ...stamp }),
              ownerId: uid,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }

        await batch.commit();
        await writeAuditLog({
          module: 'vehicle_sales',
          recordId: id,
          recordLabel: `${data.dealNumber} — ${data.vehiclePlate} (${data.status})`,
          action: existingId ? 'update' : 'create',
          vehiclePlate: data.vehiclePlate,
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `vehicle_sales/${id}`);
        return id;
      }
    },
    [uid, rawVehicleSales, rawVehicles, rawInvoices.length, activeCompany, websiteConfig, actorStamp, writeAuditLog]
  );

  const transferVehicleToSeminovos = useCallback(
    async (params: {
      vehicleId: string;
      transferDate: string;
      reason: string;
      initialSaleStatus: 'preparing' | 'available';
      askingPrice?: number;
      minAuthorizedPrice?: number;
      requestAccountingReclass?: boolean;
    }): Promise<{ ok: boolean; dealId?: string; impediments?: TransferImpediment[]; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      if (!isSuperAdmin && (!hasPermission('vehicles', 'edit') || !hasPermission('vehicle_sales', 'create'))) {
        return { ok: false, error: 'Sem permissão para transferir viaturas para Seminovos.' };
      }
      const vehicle = rawVehicles.find((v) => v.id === params.vehicleId);
      if (!vehicle) return { ok: false, error: 'Viatura não encontrada na frota.' };

      const check = validateTransferToSeminovos({
        vehicle,
        contracts: rawContracts,
        inspections: rawInspections,
        deals: rawVehicleSales,
      });
      if (!check.allowed) {
        return {
          ok: false,
          impediments: check.impediments,
          error: check.impediments[0]?.title || 'Transferência bloqueada por impedimentos ativos.',
        };
      }

      const stamp = actorStamp();
      const dealId = generateId('vsale');
      const dealNumber = `SEM-${new Date().getFullYear()}-${String(rawVehicleSales.length + 1).padStart(4, '0')}`;
      const historyEntry = buildTransferHistoryEntry({
        origin: 'fleet',
        destination: 'seminovos',
        transferDate: params.transferDate,
        reason: params.reason,
        initialSaleStatus: params.initialSaleStatus,
        actorUid: uid,
        actorName: stamp.updatedByName,
        dealId,
      });

      const batch = writeBatch(db);
      const nextHistory = [...(vehicle.transferHistory || []), historyEntry];

      batch.update(doc(db, 'vehicles', vehicle.id), {
        status: 'for_sale',
        transferHistory: nextHistory,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      const purchasePrice = Number(vehicle.purchasePrice) || 0;
      const askingPrice = Number(params.askingPrice) || Number(vehicle.salePrice) || Number(vehicle.marketValue) || purchasePrice;
      const dealPayload = cleanUndefined({
        dealNumber,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        vehicleLabel: `${vehicle.brand} ${vehicle.model}${vehicle.version ? ` ${vehicle.version}` : ''} ${vehicle.year}`,
        vin: vehicle.vin,
        stockEntryDate: params.transferDate,
        transferDate: params.transferDate,
        transferReason: params.reason.trim(),
        transferredBy: stamp.updatedByName,
        purchasePrice,
        bookValue: vehicle.bookValue,
        marginBasis: 'purchase_plus_prep' as const,
        purchaseSupplier: vehicle.supplier,
        preparationCost: 0,
        repairsCost: 0,
        transportCost: 0,
        legalizationCost: 0,
        otherCosts: 0,
        totalCost: purchasePrice,
        targetMarginPct: 15,
        askingPrice,
        minAuthorizedPrice: params.minAuthorizedPrice,
        agreedSalePrice: 0,
        tradeInValue: 0,
        reservationDeposit: 0,
        paymentMode: 'cash_transfer' as const,
        warrantyType: 'legal_18m' as const,
        warrantyMonths: 18,
        ownershipTransferStatus: 'pending' as const,
        commissionRatePct: 0,
        commissionAmount: 0,
        grossProfit: Math.round((askingPrice - purchasePrice) * 100) / 100,
        netProfit: Math.round((askingPrice - purchasePrice) * 100) / 100,
        marginRealizedPct: askingPrice > 0 ? Math.round(((askingPrice - purchasePrice) / askingPrice) * 1000) / 10 : 0,
        accountingReclassStatus: params.requestAccountingReclass ? ('pending_review' as const) : ('not_required' as const),
        publishedOnWebsite: false,
        status: params.initialSaleStatus,
        notes: `Transferida da frota em ${params.transferDate}. Motivo: ${params.reason.trim()}`,
        ...stamp,
        companyId: vehicle.companyId || stamp.companyId,
        branchId: vehicle.branchId || stamp.branchId,
      });

      batch.set(doc(db, 'vehicle_sales', dealId), {
        ...dealPayload,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      await writeAuditLog({
        module: 'vehicle_sales',
        recordId: dealId,
        recordLabel: `Transferência Frota → Seminovos: ${vehicle.plate} (${dealNumber})`,
        action: 'create',
        vehiclePlate: vehicle.plate,
        reason: params.reason.trim(),
        after: dealPayload as Record<string, unknown>,
      });

      return { ok: true, dealId };
    },
    [
      uid,
      isSuperAdmin,
      hasPermission,
      rawVehicles,
      rawContracts,
      rawInspections,
      rawVehicleSales,
      activeCompanyId,
      actorStamp,
      writeAuditLog,
    ]
  );

  const transferOrLoanVehicleBetweenCompanies = useCallback(
    async (params: {
      vehicleId: string;
      mode: 'loan' | 'transfer';
      targetCompanyId: string;
      date: string;
      expectedReturnDate?: string;
      kmAtTransfer?: number;
      keepOriginalOwner?: boolean;
      reason: string;
      notes?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      if (!isSuperAdmin && !hasPermission('vehicles', 'edit')) {
        return { ok: false, error: 'Sem permissão para transferir ou emprestar viaturas.' };
      }
      const vehicle = rawVehicles.find((v) => v.id === params.vehicleId && !v.deletedAt);
      if (!vehicle) return { ok: false, error: 'Viatura não encontrada na frota.' };

      const targetCompany = visibleCompanies.find((c) => c.id === params.targetCompanyId);
      if (!targetCompany) {
        return { ok: false, error: 'Empresa de destino não encontrada ou sem acesso autorizado.' };
      }

      const sourceCompanyId = vehicle.companyId || primaryCompanyId;
      const sourceCompany =
        visibleCompanies.find((c) => c.id === sourceCompanyId) || activeCompany;

      if (sourceCompany.id === targetCompany.id && vehicle.custodyStatus !== 'loaned') {
        return { ok: false, error: 'Selecione uma empresa de destino diferente da empresa atual.' };
      }

      const currentOwnerCompanyId =
        vehicle.ownerCompanyId || (vehicle.ownerType !== 'external_partner' && vehicle.ownerType !== 'private_owner' ? sourceCompany.id : undefined);
      const currentOwnerCompanyName =
        vehicle.ownerCompanyName || sourceCompany.companyName || sourceCompany.tradeName;
      const currentOwnerCompanyNif = vehicle.ownerCompanyNif || sourceCompany.taxId;

      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      const transferDate = (params.date || nowIso.slice(0, 10)).slice(0, 32);
      const kmVal =
        typeof params.kmAtTransfer === 'number' && Number.isFinite(params.kmAtTransfer) && params.kmAtTransfer >= 0
          ? Math.round(params.kmAtTransfer)
          : Math.max(0, Math.round(Number(vehicle.currentKm) || 0));

      const entry: VehicleInterCompanyTransfer = {
        id: generateId('vtrf'),
        type: params.mode,
        fromCompanyId: sourceCompany.id,
        fromCompanyName: (sourceCompany.companyName || sourceCompany.tradeName).slice(0, 160),
        toCompanyId: targetCompany.id,
        toCompanyName: (targetCompany.companyName || targetCompany.tradeName).slice(0, 160),
        ownerCompanyId:
          params.mode === 'transfer' && !params.keepOriginalOwner
            ? targetCompany.id
            : currentOwnerCompanyId,
        ownerCompanyName: (
          params.mode === 'transfer' && !params.keepOriginalOwner
            ? targetCompany.companyName || targetCompany.tradeName
            : currentOwnerCompanyName
        ).slice(0, 160),
        date: transferDate,
        expectedReturnDate: params.mode === 'loan' ? params.expectedReturnDate?.slice(0, 32) : undefined,
        kmAtTransfer: kmVal,
        reason: (params.reason || (params.mode === 'loan' ? 'Empréstimo entre empresas do grupo' : 'Transferência entre empresas do grupo')).trim().slice(0, 260),
        notes: params.notes?.trim().slice(0, 300) || undefined,
        actorUid: uid,
        actorName: stamp.updatedByName,
        timestamp: nowIso,
      };

      const nextTransfers = [
        ...(vehicle.interCompanyTransfers || []),
        cleanUndefined(entry as unknown as Record<string, unknown>) as unknown as VehicleInterCompanyTransfer,
      ].slice(-40);
      let nextMileageHistory = vehicle.mileageHistory || [];
      let nextCurrentKm = vehicle.currentKm;
      if (kmVal > vehicle.currentKm) {
        const kmRes = recordVehicleMileageReading({
          vehicle: {
            currentKm: vehicle.currentKm,
            initialKm: vehicle.initialKm,
            odometerOffsetKm: vehicle.odometerOffsetKm,
            mileageHistory: nextMileageHistory,
          },
          km: kmVal,
          source: 'manual',
          recordedBy: stamp.updatedByName,
          recordedByUid: uid,
          notes:
            params.mode === 'loan'
              ? `Empréstimo para ${targetCompany.companyName || targetCompany.tradeName}`
              : `Transferência para ${targetCompany.companyName || targetCompany.tradeName}`,
          idGenerator: () => generateId('km'),
        });
        nextMileageHistory = kmRes.nextHistory;
        nextCurrentKm = kmRes.nextCurrentKm;
      }

      const mergedFields: Record<string, unknown> = {
        interCompanyTransfers: nextTransfers.slice(-40),
        currentKm: Math.max(0, Number(nextCurrentKm) || 0),
        mileageHistory: nextMileageHistory.slice(-200),
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
      };

      const validOwnerType =
        vehicle.ownerType && ['group_company', 'external_partner', 'private_owner'].includes(vehicle.ownerType)
          ? vehicle.ownerType
          : 'group_company';
      const safeOwnerName = (currentOwnerCompanyName || '').trim().slice(0, 160);
      const safeOwnerNif = (currentOwnerCompanyNif || '').trim().slice(0, 32);

      if (params.mode === 'loan') {
        mergedFields.ownerType = validOwnerType;
        if (currentOwnerCompanyId?.trim()) {
          mergedFields.ownerCompanyId = currentOwnerCompanyId.trim().slice(0, 128);
        }
        if (safeOwnerName) mergedFields.ownerCompanyName = safeOwnerName;
        if (safeOwnerNif) mergedFields.ownerCompanyNif = safeOwnerNif;
        mergedFields.custodyStatus = 'loaned';
        mergedFields.loanedToCompanyId = targetCompany.id.slice(0, 128);
        mergedFields.loanedToCompanyName = (targetCompany.companyName || targetCompany.tradeName).trim().slice(0, 160);
        mergedFields.loanStartDate = transferDate;
        mergedFields.loanExpectedReturnDate = params.expectedReturnDate?.trim()
          ? params.expectedReturnDate.trim().slice(0, 32)
          : null;
        mergedFields.loanReason = entry.reason.slice(0, 300);
      } else {
        // Permanent operational transfer to destination company
        mergedFields.companyId = targetCompany.id.slice(0, 128);
        mergedFields.branchId = targetCompany.branches?.[0]?.id?.trim()
          ? targetCompany.branches[0].id.trim().slice(0, 128)
          : null;
        mergedFields.custodyStatus = 'transferred';
        mergedFields.loanedToCompanyId = null;
        mergedFields.loanedToCompanyName = null;
        mergedFields.loanStartDate = null;
        mergedFields.loanExpectedReturnDate = null;
        mergedFields.loanReason = null;

        if (!params.keepOriginalOwner) {
          mergedFields.ownerType = 'group_company';
          mergedFields.ownerCompanyId = targetCompany.id.slice(0, 128);
          mergedFields.ownerCompanyName = (targetCompany.companyName || targetCompany.tradeName).trim().slice(0, 160);
          mergedFields.ownerCompanyNif = targetCompany.taxId?.trim()
            ? targetCompany.taxId.trim().slice(0, 32)
            : null;
        } else {
          mergedFields.ownerType = validOwnerType;
          if (currentOwnerCompanyId?.trim()) {
            mergedFields.ownerCompanyId = currentOwnerCompanyId.trim().slice(0, 128);
          }
          if (safeOwnerName) mergedFields.ownerCompanyName = safeOwnerName;
          if (safeOwnerNif) mergedFields.ownerCompanyNif = safeOwnerNif;
        }
      }

      const vehRef = doc(db, 'vehicles', vehicle.id);
      let existingRaw: Record<string, unknown> | undefined;
      let sanitizedDoc: Record<string, unknown> | undefined;
      let patchKeys: string[] = [];
      let step: 'read' | 'update' | 'set' = 'read';
      try {
        let vehSnap;
        try {
          vehSnap = await getDocFromServer(vehRef);
        } catch {
          vehSnap = await getDoc(vehRef);
        }
        existingRaw = vehSnap.exists()
          ? (vehSnap.data() as Record<string, unknown>)
          : undefined;
        if (existingRaw) {
          step = 'update';
          const { patch, sanitizedPreview } = buildVehicleUpdatePatch({
            existingRaw,
            mergedFields,
            fallbackUid: uid,
          });
          sanitizedDoc = sanitizedPreview;
          patchKeys = Object.keys(patch);
          await updateDoc(vehRef, patch);
        } else {
          step = 'set';
          sanitizedDoc = sanitizeVehicleDocForFirestore({
            mergedFields: { ...(vehicle as unknown as Record<string, unknown>), ...mergedFields },
            fallbackUid: uid,
          });
          patchKeys = Object.keys(sanitizedDoc);
          await setDoc(vehRef, sanitizedDoc);
        }
        await writeAuditLog({
          module: 'vehicles',
          recordId: vehicle.id,
          recordLabel: `${vehicle.plate} (${vehicle.brand} ${vehicle.model})`.slice(0, 180),
          action: 'update',
          origin: 'user',
          outcome: 'success',
          details: (
            params.mode === 'loan'
              ? `Empréstimo de viatura de ${sourceCompany.companyName || sourceCompany.tradeName} para ${targetCompany.companyName || targetCompany.tradeName} (Proprietário mantido: ${currentOwnerCompanyName})`
              : `Transferência de viatura de ${sourceCompany.companyName || sourceCompany.tradeName} para ${targetCompany.companyName || targetCompany.tradeName} (Proprietário: ${params.keepOriginalOwner ? currentOwnerCompanyName : targetCompany.companyName || targetCompany.tradeName})`
          ).slice(0, 600),
        });
        return { ok: true };
      } catch (err) {
        const violations = sanitizedDoc ? diagnoseVehicleRuleViolations(sanitizedDoc) : [];
        console.error('Transfer/Loan Vehicle Firestore error:', err, {
          vehicleId: vehicle.id,
          step,
          authUid: uid,
          authEmail: auth.currentUser?.email || null,
          emailVerified: auth.currentUser?.emailVerified ?? null,
          patchKeys,
          violations,
          hasOwnerId: Boolean(existingRaw?.ownerId),
          createdAtType: existingRaw?.createdAt ? typeof existingRaw.createdAt : 'missing',
        });
        return {
          ok: false,
          error: formatSaveError(err, 'Erro ao registar operação entre empresas.'),
        };
      }
    },
    [
      uid,
      isSuperAdmin,
      hasPermission,
      rawVehicles,
      visibleCompanies,
      primaryCompanyId,
      activeCompany,
      actorStamp,
      writeAuditLog,
    ]
  );

  const returnLoanedVehicleToOwner = useCallback(
    async (params: {
      vehicleId: string;
      returnDate: string;
      kmAtReturn?: number;
      notes?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      if (!isSuperAdmin && !hasPermission('vehicles', 'edit')) {
        return { ok: false, error: 'Sem permissão para devolver viaturas emprestadas.' };
      }
      const vehicle = rawVehicles.find((v) => v.id === params.vehicleId && !v.deletedAt);
      if (!vehicle) return { ok: false, error: 'Viatura não encontrada.' };
      if (vehicle.custodyStatus !== 'loaned' || !vehicle.loanedToCompanyId) {
        return { ok: false, error: 'Esta viatura não se encontra atualmente emprestada.' };
      }

      const ownerCompanyId = vehicle.ownerCompanyId || vehicle.companyId || primaryCompanyId;
      const ownerCompany = visibleCompanies.find((c) => c.id === ownerCompanyId);
      const ownerName = (
        vehicle.ownerCompanyName ||
        ownerCompany?.companyName ||
        ownerCompany?.tradeName ||
        activeCompany.companyName ||
        'Empresa Proprietária'
      ).slice(0, 160);
      const borrowerName = (vehicle.loanedToCompanyName || 'Empresa Destino').slice(0, 160);

      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      const returnDate = (params.returnDate || nowIso.slice(0, 10)).slice(0, 32);
      const kmVal =
        typeof params.kmAtReturn === 'number' && params.kmAtReturn >= 0
          ? params.kmAtReturn
          : vehicle.currentKm;

      const entry: VehicleInterCompanyTransfer = {
        id: generateId('vtrf'),
        type: 'return',
        fromCompanyId: vehicle.loanedToCompanyId,
        fromCompanyName: borrowerName,
        toCompanyId: ownerCompanyId,
        toCompanyName: ownerName,
        ownerCompanyId,
        ownerCompanyName: ownerName,
        date: returnDate,
        kmAtTransfer: kmVal,
        reason: 'Devolução de viatura emprestada à empresa proprietária',
        notes: params.notes?.trim().slice(0, 300) || undefined,
        actorUid: uid,
        actorName: stamp.updatedByName,
        timestamp: nowIso,
      };

      const nextTransfers = [
        ...(vehicle.interCompanyTransfers || []),
        cleanUndefined(entry as unknown as Record<string, unknown>) as unknown as VehicleInterCompanyTransfer,
      ].slice(-40);
      let nextMileageHistory = vehicle.mileageHistory || [];
      let nextCurrentKm = vehicle.currentKm;
      if (kmVal > vehicle.currentKm) {
        const kmRes = recordVehicleMileageReading({
          vehicle: {
            currentKm: vehicle.currentKm,
            initialKm: vehicle.initialKm,
            odometerOffsetKm: vehicle.odometerOffsetKm,
            mileageHistory: nextMileageHistory,
          },
          km: kmVal,
          source: 'manual',
          recordedBy: stamp.updatedByName,
          recordedByUid: uid,
          notes: `Devolução de empréstimo (${borrowerName} → ${ownerName})`,
          idGenerator: () => generateId('km'),
        });
        nextMileageHistory = kmRes.nextHistory;
        nextCurrentKm = kmRes.nextCurrentKm;
      }

      const vehRef = doc(db, 'vehicles', vehicle.id);
      let existingRaw: Record<string, unknown> | undefined;
      let sanitizedDoc: Record<string, unknown> | undefined;
      let patchKeys: string[] = [];
      let step: 'read' | 'update' | 'set' = 'read';
      try {
        let vehSnap;
        try {
          vehSnap = await getDocFromServer(vehRef);
        } catch {
          vehSnap = await getDoc(vehRef);
        }
        existingRaw = vehSnap.exists()
          ? (vehSnap.data() as Record<string, unknown>)
          : undefined;
        const returnMergedFields: Record<string, unknown> = {
          custodyStatus: 'own',
          loanedToCompanyId: null,
          loanedToCompanyName: null,
          loanStartDate: null,
          loanExpectedReturnDate: null,
          loanReason: null,
          interCompanyTransfers: nextTransfers.slice(-40),
          currentKm: Math.max(0, Number(nextCurrentKm) || 0),
          mileageHistory: nextMileageHistory.slice(-200),
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
        };
        if (existingRaw) {
          step = 'update';
          const { patch, sanitizedPreview } = buildVehicleUpdatePatch({
            existingRaw,
            mergedFields: returnMergedFields,
            fallbackUid: uid,
          });
          sanitizedDoc = sanitizedPreview;
          patchKeys = Object.keys(patch);
          await updateDoc(vehRef, patch);
        } else {
          step = 'set';
          sanitizedDoc = sanitizeVehicleDocForFirestore({
            mergedFields: { ...(vehicle as unknown as Record<string, unknown>), ...returnMergedFields },
            fallbackUid: uid,
          });
          patchKeys = Object.keys(sanitizedDoc);
          await setDoc(vehRef, sanitizedDoc);
        }
        await writeAuditLog({
          module: 'vehicles',
          recordId: vehicle.id,
          recordLabel: `${vehicle.plate} (${vehicle.brand} ${vehicle.model})`.slice(0, 180),
          action: 'update',
          origin: 'user',
          outcome: 'success',
          details: `Viatura devolvida de ${borrowerName} à empresa proprietária ${ownerName}`.slice(0, 600),
        });
        return { ok: true };
      } catch (err) {
        const violations = sanitizedDoc ? diagnoseVehicleRuleViolations(sanitizedDoc) : [];
        console.error('Return Loaned Vehicle Firestore error:', err, {
          vehicleId: vehicle.id,
          step,
          authUid: uid,
          authEmail: auth.currentUser?.email || null,
          patchKeys,
          violations,
        });
        return {
          ok: false,
          error: formatSaveError(err, 'Erro ao devolver viatura à proprietária.'),
        };
      }
    },
    [
      uid,
      isSuperAdmin,
      hasPermission,
      rawVehicles,
      visibleCompanies,
      primaryCompanyId,
      activeCompany,
      actorStamp,
      writeAuditLog,
    ]
  );

  const returnVehicleFromSeminovosToFleet = useCallback(
    async (params: {
      dealId: string;
      reason: string;
    }): Promise<{ ok: boolean; error?: string; websiteUnpublished?: boolean }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      if (!isSuperAdmin && !hasPermission('vehicle_sales', 'approve')) {
        return { ok: false, error: 'Sem permissão para devolver viaturas de Seminovos à frota.' };
      }
      const deal = rawVehicleSales.find((d) => d.id === params.dealId);
      if (!deal) return { ok: false, error: 'Ficha de Seminovos não encontrada.' };
      const vehicle = rawVehicles.find((v) => v.id === deal.vehicleId);
      if (!vehicle) return { ok: false, error: 'Viatura associada não encontrada.' };

      const check = validateReturnToFleet({ deal, reason: params.reason });
      if (!check.allowed) {
        return { ok: false, error: check.reason };
      }

      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      const today = nowIso.slice(0, 10);
      const historyEntry = buildTransferHistoryEntry({
        origin: 'seminovos',
        destination: 'fleet',
        transferDate: today,
        reason: params.reason,
        actorUid: uid,
        actorName: stamp.updatedByName,
        dealId: deal.id,
        websiteUnpublished: true,
      });

      const batch = writeBatch(db);
      batch.update(doc(db, 'vehicles', vehicle.id), {
        status: 'available',
        transferHistory: [...(vehicle.transferHistory || []), historyEntry],
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'vehicle_sales', deal.id), {
        status: 'cancelled',
        publishedOnWebsite: false,
        returnedToFleetAt: nowIso,
        returnedToFleetReason: params.reason.trim(),
        returnedToFleetBy: stamp.updatedByName,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      // Automatically remove Website Seminovos sale ad
      const hadWebsiteListing = websiteConfig?.listings?.some((l) => l.vehicleId === vehicle.id);
      if (hadWebsiteListing) {
        const nextListings = websiteConfig.listings.map((l) =>
          l.vehicleId === vehicle.id
            ? { ...l, published: false, categories: l.categories.filter((c) => c !== 'sale') }
            : l
        );
        batch.set(
          doc(db, 'website_config', websiteConfig.id || 'default'),
          {
            ...cleanUndefined({ ...websiteConfig, listings: nextListings, ...stamp }),
            ownerId: uid,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      await batch.commit();
      await writeAuditLog({
        module: 'vehicle_sales',
        recordId: deal.id,
        recordLabel: `Regresso Seminovos → Frota: ${vehicle.plate} (${deal.dealNumber})`,
        action: 'update',
        vehiclePlate: vehicle.plate,
        reason: params.reason.trim(),
        details: 'Viatura devolvida à frota de aluguer e anúncio de venda removido do website.',
      });

      return { ok: true, websiteUnpublished: true };
    },
    [uid, isSuperAdmin, hasPermission, rawVehicleSales, rawVehicles, websiteConfig, actorStamp, writeAuditLog]
  );

  const confirmSeminovosSaleIdempotent = useCallback(
    async (dealId: string): Promise<{
      ok: boolean;
      alreadyConfirmed?: boolean;
      createdReceivablesCount?: number;
      depositAppliedAmount?: number;
      error?: string;
    }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      if (!isSuperAdmin && !hasPermission('vehicle_sales', 'approve')) {
        return { ok: false, error: 'Sem permissão para confirmar a conclusão da venda.' };
      }
      const deal = rawVehicleSales.find((d) => d.id === dealId);
      if (!deal) return { ok: false, error: 'Ficha de Seminovos não encontrada.' };
      const vehicle = rawVehicles.find((v) => v.id === deal.vehicleId);
      if (!vehicle) return { ok: false, error: 'Viatura associada não encontrada.' };

      const res = prepareIdempotentSaleConfirmation({
        deal,
        vehicle,
        existingTransactions: rawTransactions,
        ownerId: uid,
        companyId: deal.companyId || activeCompanyId,
        branchId: deal.branchId,
      });

      if (res.alreadyConfirmed) {
        return {
          ok: true,
          alreadyConfirmed: true,
          createdReceivablesCount: 0,
          depositAppliedAmount: 0,
        };
      }

      const stamp = actorStamp();
      const batch = writeBatch(db);
      let firstTxId: string | undefined;

      for (const tx of res.transactionsToCreate) {
        const txId = generateId('tx');
        if (!firstTxId) firstTxId = txId;
        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({ ...tx, ...stamp }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
      }

      batch.update(doc(db, 'vehicles', vehicle.id), {
        status: 'sold',
        salePrice: res.updatedVehicle.salePrice,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'vehicle_sales', deal.id), {
        ...cleanUndefined({
          status: 'sold',
          depositAppliedOnce: res.updatedDeal.depositAppliedOnce,
          saleConfirmedAt: res.updatedDeal.saleConfirmedAt,
          stockExitedAt: res.updatedDeal.stockExitedAt,
          linkedSaleTxId: firstTxId || deal.linkedSaleTxId,
          publishedOnWebsite: false,
          ...stamp,
        }),
        updatedAt: serverTimestamp(),
      });

      if (websiteConfig?.listings?.some((l) => l.vehicleId === vehicle.id && l.published)) {
        const nextListings = websiteConfig.listings.map((l) =>
          l.vehicleId === vehicle.id
            ? { ...l, published: false, categories: l.categories.filter((c) => c !== 'sale') }
            : l
        );
        batch.set(
          doc(db, 'website_config', websiteConfig.id || 'default'),
          {
            ...cleanUndefined({ ...websiteConfig, listings: nextListings, ...stamp }),
            ownerId: uid,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      await batch.commit();
      await writeAuditLog({
        module: 'vehicle_sales',
        recordId: deal.id,
        recordLabel: `Venda Concluída Seminovos: ${vehicle.plate} (${deal.dealNumber})`,
        action: 'approve',
        vehiclePlate: vehicle.plate,
        details: `Saída única de stock · ${res.transactionsToCreate.length} conta(s) a receber gerada(s) · Sinal aplicado: ${res.depositAppliedAmount.toFixed(2)} € · Website despublicado.`,
      });

      return {
        ok: true,
        alreadyConfirmed: false,
        createdReceivablesCount: res.transactionsToCreate.length,
        depositAppliedAmount: res.depositAppliedAmount,
      };
    },
    [
      uid,
      isSuperAdmin,
      hasPermission,
      rawVehicleSales,
      rawVehicles,
      rawTransactions,
      activeCompanyId,
      websiteConfig,
      actorStamp,
      writeAuditLog,
    ]
  );

  const toggleSeminovosWebsiteListing = useCallback(
    async (params: {
      dealId: string;
      publish: boolean;
      publicPrice?: number;
      description?: string;
      photoUrls?: string[];
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!uid) return { ok: false, error: 'Sessão inválida.' };
      if (!isSuperAdmin && !hasPermission('website', 'edit')) {
        return { ok: false, error: 'Sem permissão para publicar viaturas na página Seminovos do website.' };
      }
      const deal = rawVehicleSales.find((d) => d.id === params.dealId);
      if (!deal) return { ok: false, error: 'Ficha de Seminovos não encontrada.' };
      const stamp = actorStamp();

      const existingIdx = (websiteConfig.listings || []).findIndex((l) => l.vehicleId === deal.vehicleId);
      const nextListings = [...(websiteConfig.listings || [])];
      if (existingIdx >= 0) {
        const cur = nextListings[existingIdx];
        nextListings[existingIdx] = {
          ...cur,
          published: params.publish,
          categories: params.publish
            ? Array.from(new Set([...(cur.categories || []), 'sale' as const]))
            : (cur.categories || []).filter((c) => c !== 'sale'),
          publicPrice: params.publicPrice ?? cur.publicPrice ?? deal.askingPrice,
          salePrice: params.publicPrice ?? cur.salePrice ?? deal.askingPrice,
          publicPriceUnit: 'venda',
          customDescription: params.description ?? cur.customDescription,
          publishedPhotoUrls: params.photoUrls ?? cur.publishedPhotoUrls,
        };
      } else if (params.publish) {
        nextListings.push({
          vehicleId: deal.vehicleId,
          published: true,
          categories: ['sale'],
          customTitle: deal.vehicleLabel,
          customDescription: params.description || deal.notes || '',
          publicPrice: params.publicPrice ?? deal.askingPrice,
          salePrice: params.publicPrice ?? deal.askingPrice,
          publicPriceUnit: 'venda',
          showMileage: true,
          publishedPhotoUrls: params.photoUrls || [],
        });
      }

      const batch = writeBatch(db);
      batch.set(
        doc(db, 'website_config', websiteConfig.id || 'default'),
        {
          ...cleanUndefined({ ...websiteConfig, listings: nextListings, ...stamp }),
          ownerId: uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.update(doc(db, 'vehicle_sales', deal.id), {
        publishedOnWebsite: params.publish,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await writeAuditLog({
        module: 'website',
        recordId: deal.id,
        recordLabel: `${params.publish ? 'Publicação' : 'Remoção'} Seminovos Website: ${deal.vehiclePlate}`,
        action: 'update',
        vehiclePlate: deal.vehiclePlate,
      });
      return { ok: true };
    },
    [uid, isSuperAdmin, hasPermission, rawVehicleSales, websiteConfig, actorStamp, writeAuditLog]
  );

  const saveVehiclePreventivePlans = useCallback(
    async (vehicleId: string, plans: Vehicle['preventivePlans']) => {
      if (!uid) return;
      const v = rawVehicles.find((veh) => veh.id === vehicleId);
      if (!v) return;
      const stamp = actorStamp();
      await updateDoc(doc(db, 'vehicles', vehicleId), {
        preventivePlans: plans || [],
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        module: 'maintenance',
        recordId: vehicleId,
        recordLabel: `Planos Preventivos: ${v.plate}`,
        action: 'update',
        vehiclePlate: v.plate,
        details: `${(plans || []).length} plano(s) preventivo(s) configurado(s).`,
      });
    },
    [uid, rawVehicles, actorStamp, writeAuditLog]
  );

  const recordVehicleSaleInstallmentPayment = useCallback(
    async (
      deal: VehicleSaleDeal,
      installmentId: string,
      params: { paidDate: string; method: PaymentMethod; bankAccountId?: string }
    ) => {
      if (!uid) return;
      const stamp = actorStamp();
      const target = (deal.installments || []).find((i) => i.id === installmentId);
      if (!target || target.paid) return;

      const batch = writeBatch(db);
      const txId = generateId('tx');
      const amt = Math.round((Number(target.amount) || 0) * 100) / 100;

      try {
        batch.set(doc(db, 'transactions', txId), {
          ...cleanUndefined({
            reference: `PREST-${deal.dealNumber}-${target.number}`.slice(0, 50),
            type: 'income',
            category: 'vehicle_sale',
            description: `Prestação #${target.number} venda ${deal.vehiclePlate} — ${deal.buyerName || 'Comprador'}`.slice(0, 240),
            amount: amt,
            paidAmount: amt,
            date: params.paidDate,
            competenceDate: target.dueDate,
            dueDate: target.dueDate,
            paidDate: params.paidDate,
            status: 'paid',
            paymentMethod: params.method,
            bankAccountId: params.bankAccountId || undefined,
            vehicleId: deal.vehicleId || undefined,
            vehiclePlate: deal.vehiclePlate,
            clientId: deal.buyerClientId || undefined,
            clientName: deal.buyerName || undefined,
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        if (params.bankAccountId) {
          const bank = rawBankAccounts.find((b) => b.id === params.bankAccountId);
          if (bank) {
            batch.update(doc(db, 'bank_accounts', bank.id), {
              currentBalance: Math.round((bank.currentBalance + amt) * 100) / 100,
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
          }
        }

        const nextInstallments = (deal.installments || []).map((inst) =>
          inst.id === installmentId
            ? {
                ...inst,
                paid: true,
                paidDate: params.paidDate,
                paymentMethod: params.method,
                linkedTransactionId: txId,
              }
            : inst
        );

        batch.update(doc(db, 'vehicle_sales', deal.id), {
          installments: nextInstallments,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        await writeAuditLog({
          module: 'vehicle_sales',
          recordId: deal.id,
          recordLabel: `Prestação #${target.number} paga (${deal.vehiclePlate})`,
          action: 'update',
          after: { installmentId, amount: amt, paidDate: params.paidDate, txId },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `vehicle_sales/${deal.id}`);
      }
    },
    [uid, rawBankAccounts, actorStamp, writeAuditLog]
  );

  const generateSaleContractFromDeal = useCallback(
    async (
      deal: VehicleSaleDeal
    ): Promise<{ ok: boolean; contractNumber?: string; message: string }> => {
      if (!uid) return { ok: false, message: 'Sessão não autenticada.' };
      if (deal.contractId && deal.contractNumber) {
        return {
          ok: true,
          contractNumber: deal.contractNumber,
          message: `Contrato ${deal.contractNumber} já associado a este processo.`,
        };
      }
      const stamp = actorStamp();
      const todayIso = new Date().toISOString().slice(0, 10);
      try {
        // Resolve or create buyer Client record so Contract foreign keys exist
        let clientId = deal.buyerClientId || '';
        const buyerName = (deal.buyerName || 'Comprador Viatura').trim();
        if (!clientId) {
          const matchedClient = rawClients.find(
            (c) =>
              (deal.buyerNif && (c.nif === deal.buyerNif || c.cpfCnpj === deal.buyerNif)) ||
              (deal.buyerEmail && c.email?.toLowerCase() === deal.buyerEmail.toLowerCase())
          );
          if (matchedClient) {
            clientId = matchedClient.id;
          } else {
            const newClientId = generateId('cli');
            await setDoc(doc(db, 'clients', newClientId), {
              ...cleanUndefined({
                clientCode: `CLI-${String(rawClients.length + 1).padStart(4, '0')}`,
                entityKind: 'individual',
                name: buyerName.slice(0, 160),
                type: 'client',
                nif: deal.buyerNif?.trim() || undefined,
                email: deal.buyerEmail?.trim() || undefined,
                phone: deal.buyerPhone?.trim() || undefined,
                status: 'active',
                notes: `Criado automaticamente via processo de venda ${deal.dealNumber}.`,
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            clientId = newClientId;
          }
        }

        const contractType: Contract['type'] =
          deal.paymentMode === 'installments' || deal.paymentMode === 'mixed'
            ? 'installment_sale'
            : deal.warrantyType === 'b2b_no_warranty'
              ? 'sale_b2b'
              : deal.warrantyType === 'damaged_as_is'
                ? 'sale_damaged'
                : deal.hasTradeIn
                  ? 'trade_in'
                  : 'sale_warranty';

        const contractId = generateId('ctr');
        const contractNumber = `CVDA-${new Date().getFullYear()}-${String(rawContracts.length + 1).padStart(4, '0')}`;
        const salePrice = Number(deal.agreedSalePrice) || Number(deal.askingPrice) || 0;
        const deliveryDate = deal.deliveryDate || todayIso;
        const endDate =
          deal.warrantyEndDate ||
          (() => {
            const d = new Date(deliveryDate);
            d.setMonth(d.getMonth() + (deal.warrantyMonths || 18));
            return d.toISOString().slice(0, 10);
          })();
        const amountPaid =
          deal.paymentMode === 'cash_transfer'
            ? salePrice
            : Math.min(salePrice, (Number(deal.financingDownPayment) || 0) + (Number(deal.reservationDeposit) || 0));

        const clauseBody = [
          `CONTRATO DE COMPRA E VENDA DE VIATURA USADA (${contractNumber})`,
          `Vendedor: ${activeCompany.companyName} (NIF ${activeCompany.taxId || 'N/D'}), sede em ${activeCompany.city || 'Braga'}.`,
          `Comprador: ${buyerName}${deal.buyerNif ? ` (NIF ${deal.buyerNif})` : ''}.`,
          `Objeto: Viatura ${deal.vehicleLabel}, Matrícula ${deal.vehiclePlate}${deal.vin ? `, VIN ${deal.vin}` : ''}, entregue com ${deal.deliveryKm || 0} km.`,
          `Preço Acordado: ${salePrice.toFixed(2)} ${activeCompany.currency || 'EUR'} · Modalidade: ${deal.paymentMode}.`,
          deal.hasTradeIn
            ? `Retoma incluída: ${deal.tradeInModel || 'Viatura'} (${deal.tradeInPlate || 'N/D'}) valorizada em ${(deal.tradeInValue || 0).toFixed(2)} ${activeCompany.currency || 'EUR'}.`
            : '',
          `Garantia: ${deal.warrantyType} (${deal.warrantyMonths} meses, até ${endDate}) nos termos do Decreto-Lei n.º 84/2021.`,
          `Transferência de Propriedade (IRN): ${deal.ownershipTransferStatus} ${deal.ownershipTransferRef ? `(Ref. ${deal.ownershipTransferRef})` : ''}.`,
        ]
          .filter(Boolean)
          .join('\n\n');

        await setDoc(doc(db, 'contracts', contractId), {
          ...cleanUndefined({
            contractNumber,
            vehicleId: deal.vehicleId,
            vehiclePlate: deal.vehiclePlate,
            clientId,
            clientName: buyerName,
            type: contractType,
            startDate: deliveryDate,
            endDate,
            billingCycle: 'monthly',
            rateAmount: salePrice,
            totalValue: salePrice,
            amountPaid,
            amountPending: Math.max(0, Math.round((salePrice - amountPaid) * 100) / 100),
            depositAmount: Number(deal.reservationDeposit) || 0,
            depositStatus: (Number(deal.reservationDeposit) || 0) > 0 ? 'held' : 'pending',
            startKm: Number(deal.deliveryKm) || 0,
            clauseBody,
            version: 1,
            status: deal.status === 'delivered' || deal.status === 'sold' ? 'completed' : 'active',
            notes: `Gerado automaticamente a partir do processo de venda ${deal.dealNumber}.`,
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'vehicle_sales', deal.id), {
          contractId,
          contractNumber,
          buyerClientId: clientId,
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });

        await writeAuditLog({
          module: 'vehicle_sales',
          recordId: deal.id,
          recordLabel: `Contrato Digital ${contractNumber} gerado p/ ${deal.vehiclePlate}`,
          action: 'update',
          after: { contractId, contractNumber, contractType },
        });

        return {
          ok: true,
          contractNumber,
          message: `Contrato ${contractNumber} gerado com sucesso no módulo Contratos e vinculado ao processo ${deal.dealNumber}.`,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contracts/sale_${deal.id}`);
        return { ok: false, message: 'Não foi possível gerar o contrato de venda.' };
      }
    },
    [uid, rawClients, rawContracts.length, activeCompany, actorStamp, writeAuditLog]
  );

  const deleteVehicleSaleDeal = useCallback(
    async (id: string) => {
      const prev = rawVehicleSales.find((s) => s.id === id);
      await softDeleteHelper(
        'vehicle_sales',
        id,
        prev ? `${prev.dealNumber} (${prev.vehiclePlate})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawVehicleSales, softDeleteHelper]
  );

  // ==================== SECTION 23: SIDÃO EM AÇÃO PROPOSALS ====================

  const saveAiActionProposal = useCallback(
    async (
      data: Omit<AiActionProposal, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
    ): Promise<string> => {
      if (!uid) return '';
      const stamp = actorStamp();
      const id = generateId('aiprop');
      const payload = cleanUndefined({
        ...data,
        status: data.status || 'pending_approval',
        requestedBy: data.requestedBy || stamp.updatedByName,
        ...stamp,
      });
      try {
        await setDoc(doc(db, 'ai_proposals', id), {
          ...payload,
          ownerId: uid,
          createdAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: 'sidao_ai',
          recordId: id,
          recordLabel: `Proposta IA: ${data.title}`,
          action: 'create',
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `ai_proposals/${id}`);
        return id;
      }
    },
    [uid, actorStamp, writeAuditLog]
  );

  const reviewAiActionProposal = useCallback(
    async (
      id: string,
      decision: 'approved' | 'rejected',
      reviewNotes?: string,
      executeAction = false
    ): Promise<string | null> => {
      if (!uid) return null;
      const stamp = actorStamp();
      const prev = rawAiProposals.find((p) => p.id === id);
      let executionSummary: string | null = null;
      try {
        if (decision === 'approved' && executeAction && prev) {
          const textBlob = `${prev.title} ${prev.summary} ${prev.proposedChanges}`.toUpperCase();
          const matchedVehicle = rawVehicles.find((v) =>
            textBlob.includes(v.plate.toUpperCase())
          );
          if (prev.category === 'maintenance' && matchedVehicle) {
            const mId = generateId('mnt');
            const orderNumber = `OS-IA-${String(rawMaintenances.length + 1).padStart(4, '0')}`;
            await setDoc(doc(db, 'maintenances', mId), {
              ...cleanUndefined({
                orderNumber,
                vehicleId: matchedVehicle.id,
                vehiclePlate: matchedVehicle.plate,
                type: 'preventive',
                categoryMode: 'preventive',
                description: `[SIDÃO IA] ${prev.title}`.slice(0, 240),
                entryDate: new Date().toISOString().slice(0, 10),
                kmAtService: matchedVehicle.currentKm || 0,
                cost: Number(prev.estimatedImpactAmount) || 0,
                status: 'scheduled',
                notes: `${prev.summary}\n${prev.proposedChanges}`.slice(0, 1200),
                ...stamp,
              }),
              ownerId: uid,
              createdAt: serverTimestamp(),
            });
            executionSummary = `Ordem de Serviço preventiva ${orderNumber} criada para ${matchedVehicle.plate}.`;
          } else if (prev.category === 'pricing' && textBlob.includes('VENDA') && matchedVehicle) {
            await updateDoc(doc(db, 'vehicles', matchedVehicle.id), {
              status: 'for_sale',
              updatedBy: stamp.updatedBy,
              updatedByName: stamp.updatedByName,
              updatedAt: serverTimestamp(),
            });
            executionSummary = `Viatura ${matchedVehicle.plate} marcada como "Para Venda" na Frota.`;
          } else {
            executionSummary = `Proposta aprovada e registada em auditoria para execução pela equipa responsável.`;
          }
        }

        const combinedNotes = [reviewNotes?.trim(), executionSummary].filter(Boolean).join(' · ').slice(0, 600);

        await updateDoc(doc(db, 'ai_proposals', id), {
          ...cleanUndefined({
            status: decision,
            reviewedBy: stamp.updatedByName,
            reviewedAt: new Date().toISOString(),
            reviewNotes: combinedNotes || undefined,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          }),
        });
        await writeAuditLog({
          module: 'sidao_ai',
          recordId: id,
          recordLabel: `Proposta IA ${decision === 'approved' ? 'Aprovada' : 'Rejeitada'}: ${prev?.title || id}`,
          action: 'update',
          before: { status: prev?.status },
          after: { status: decision, reviewNotes: combinedNotes, executed: executeAction },
        });
        return executionSummary;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `ai_proposals/${id}`);
        return null;
      }
    },
    [uid, rawAiProposals, rawVehicles, rawMaintenances.length, actorStamp, writeAuditLog]
  );

  const deleteAiActionProposal = useCallback(
    async (id: string) => {
      const prev = rawAiProposals.find((p) => p.id === id);
      await softDeleteHelper(
        'ai_proposals',
        id,
        prev ? prev.title : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawAiProposals, softDeleteHelper]
  );

  // ==================== SECTION 24: PORTAL REQUESTS ====================

  const savePortalRequest = useCallback(
    async (
      data: Omit<PortalRequest, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const stamp = actorStamp();
      const id = existingId || generateId('preq');
      const prev = existingId ? rawPortalRequests.find((r) => r.id === existingId) : undefined;
      const payload = cleanUndefined({
        ...data,
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'portal_requests', id), { ...payload, updatedAt: serverTimestamp() });
        } else {
          await setDoc(doc(db, 'portal_requests', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'portal',
          recordId: id,
          recordLabel: `Portal (${data.requesterRole}): ${data.subject}`,
          action: existingId ? 'update' : 'create',
          before: prev as unknown as Record<string, unknown> | undefined,
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `portal_requests/${id}`);
        return id;
      }
    },
    [uid, rawPortalRequests, actorStamp, writeAuditLog]
  );

  const replyPortalRequest = useCallback(
    async (id: string, reply: string, status: PortalRequest['status']) => {
      if (!uid) return;
      const stamp = actorStamp();
      try {
        await updateDoc(doc(db, 'portal_requests', id), {
          ...cleanUndefined({
            adminReply: reply.trim().slice(0, 1500),
            repliedBy: stamp.updatedByName,
            repliedAt: new Date().toISOString(),
            status,
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          }),
        });
        await writeAuditLog({
          module: 'portal',
          recordId: id,
          recordLabel: `Resposta Portal → ${status}`,
          action: 'update',
          after: { status, adminReply: reply.slice(0, 200) },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `portal_requests/${id}`);
      }
    },
    [uid, actorStamp, writeAuditLog]
  );

  const escalatePortalRequestToErp = useCallback(
    async (
      requestId: string,
      target: 'maintenance' | 'insurance_claim'
    ): Promise<{ ok: boolean; recordRef?: string; message: string }> => {
      if (!uid) return { ok: false, message: 'Sessão não autenticada.' };
      const req = rawPortalRequests.find((r) => r.id === requestId);
      if (!req) return { ok: false, message: 'Pedido do portal não encontrado.' };

      const vehicle =
        (req.vehicleId && rawVehicles.find((v) => v.id === req.vehicleId)) ||
        (req.vehiclePlate &&
          rawVehicles.find((v) => v.plate.toUpperCase() === req.vehiclePlate!.toUpperCase())) ||
        rawVehicles[0];

      if (!vehicle) {
        return {
          ok: false,
          message: 'Nenhuma viatura disponível na frota para associar esta ocorrência.',
        };
      }

      const stamp = actorStamp();
      const todayIso = new Date().toISOString().slice(0, 10);

      try {
        if (target === 'maintenance') {
          const mId = generateId('mnt');
          const orderNumber = `OS-PRT-${String(rawMaintenances.length + 1).padStart(4, '0')}`;
          await setDoc(doc(db, 'maintenances', mId), {
            ...cleanUndefined({
              orderNumber,
              vehicleId: vehicle.id,
              vehiclePlate: vehicle.plate,
              type: 'corrective',
              categoryMode: 'corrective',
              description: `[Portal ${req.requesterName}] ${req.subject}`.slice(0, 240),
              entryDate: todayIso,
              kmAtService: vehicle.currentKm || 0,
              cost: 0,
              status: 'scheduled',
              notes: `${req.message}${req.locationText ? `\nLocalização: ${req.locationText}` : ''}`.slice(0, 1200),
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });

          await updateDoc(doc(db, 'portal_requests', req.id), {
            adminReply: `Ordem de Serviço ${orderNumber} aberta na Oficina para a viatura ${vehicle.plate}. Equipa técnica notificada.`,
            repliedBy: stamp.updatedByName,
            repliedAt: new Date().toISOString(),
            status: 'in_progress',
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });

          await writeAuditLog({
            module: 'portal',
            recordId: req.id,
            recordLabel: `Portal escalado p/ Oficina (${orderNumber})`,
            action: 'update',
            after: { target: 'maintenance', maintenanceId: mId, orderNumber },
          });

          return {
            ok: true,
            recordRef: orderNumber,
            message: `Ordem de Serviço ${orderNumber} aberta na Oficina para ${vehicle.plate}.`,
          };
        }

        // target === 'insurance_claim'
        const activePolicy = rawInsurancePolicies.find(
          (p) => p.vehicleId === vehicle.id && p.status !== 'expired' && p.status !== 'cancelled'
        );
        const claimId = generateId('clm');
        const claimNumber = `SIN-PRT-${new Date().getFullYear()}-${String(rawInsuranceClaims.length + 1).padStart(4, '0')}`;
        await setDoc(doc(db, 'insurance_claims', claimId), {
          ...cleanUndefined({
            claimNumber,
            policyId: activePolicy?.id || undefined,
            policyNumber: activePolicy?.policyNumber || undefined,
            insurerName: activePolicy?.insurerName || vehicle.insuranceProvider || 'Seguradora a confirmar',
            vehicleId: vehicle.id,
            vehiclePlate: vehicle.plate,
            driverOrClientId: req.linkedClientId || undefined,
            driverOrClientName: req.requesterName,
            accidentDateTime: new Date().toISOString().slice(0, 16),
            location: (req.locationText || 'Local reportado via Portal').slice(0, 200),
            description: `${req.subject} — ${req.message}`.slice(0, 1500),
            faultStatus: 'pending',
            estimatedRepairCost: 0,
            approvedIndemnity: 0,
            deductibleCharged: Number(activePolicy?.deductibleAmount) || 0,
            status: 'reported',
            notes: `Participação gerada a partir do pedido do Portal (${req.id}).`,
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'portal_requests', req.id), {
          adminReply: `Processo de Sinistro ${claimNumber} aberto para a viatura ${vehicle.plate}. A equipa de seguros entrará em contacto.`,
          repliedBy: stamp.updatedByName,
          repliedAt: new Date().toISOString(),
          status: 'in_progress',
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });

        await writeAuditLog({
          module: 'portal',
          recordId: req.id,
          recordLabel: `Portal escalado p/ Sinistros (${claimNumber})`,
          action: 'update',
          after: { target: 'insurance_claim', claimId, claimNumber },
        });

        return {
          ok: true,
          recordRef: claimNumber,
          message: `Processo de Sinistro ${claimNumber} aberto no módulo Seguros & Sinistros para ${vehicle.plate}.`,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `portal_escalate/${requestId}`);
        return { ok: false, message: 'Não foi possível escalar o pedido para o módulo de destino.' };
      }
    },
    [
      uid,
      rawPortalRequests,
      rawVehicles,
      rawMaintenances.length,
      rawInsurancePolicies,
      rawInsuranceClaims.length,
      actorStamp,
      writeAuditLog,
    ]
  );

  const deletePortalRequest = useCallback(
    async (id: string) => {
      const prev = rawPortalRequests.find((r) => r.id === id);
      await softDeleteHelper(
        'portal_requests',
        id,
        prev ? prev.subject : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawPortalRequests, softDeleteHelper]
  );

  // ==================== SECTION 25: WEBSITE CONFIG & INQUIRIES ====================

  const saveWebsiteConfig = useCallback(
    async (data: Partial<Omit<WebsiteConfig, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>) => {
      if (!uid) return;
      const isTogglingPublish =
        data.isExternallyPublished !== undefined &&
        Boolean(data.isExternallyPublished) !== Boolean(websiteConfig.isExternallyPublished);
      const requiredAction = isTogglingPublish ? 'publish_website' : 'edit_content';

      // Enforce website management permission on the server before persisting
      const idToken = await getIdToken();
      if (idToken) {
        const authResp = await fetch('/api/website/authorize', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            roleId: userProfile?.role || currentRole.id,
            active: userProfile?.active ?? true,
            customRoles,
            action: requiredAction,
          }),
        });
        if (!authResp.ok) {
          const errBody = (await authResp.json().catch(() => ({}))) as { reason?: string; error?: string };
          throw new Error(
            errBody.reason ||
              errBody.error ||
              'Sem permissão no servidor para alterar ou publicar o Website Comercial.'
          );
        }
      }

      const stamp = actorStamp();
      const id = `web_${activeCompany.id}`;
      const existsInDb = rawWebsiteConfigs.some((w) => w.id === id);
      const merged = {
        ...websiteConfig,
        ...data,
        companyId: activeCompany.id,
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
      };
      const { id: _ignoreId, ownerId: _ignoreOwner, createdAt: _c, updatedAt: _u, ...rest } = merged;
      const cleanBody = {
        ...cleanUndefined(rest as Record<string, unknown>),
        isExternallyPublished: Boolean(merged.isExternallyPublished),
        announcements: merged.announcements || [],
        listings: merged.listings || [],
        updatedAt: serverTimestamp(),
      };
      try {
        if (existsInDb) {
          await updateDoc(doc(db, 'website_config', id), cleanBody);
        } else {
          await setDoc(doc(db, 'website_config', id), {
            ...cleanBody,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        // Sync strictly sanitized public catalog snapshot to the server public API
        if (idToken) {
          await fetch('/api/website/sync-snapshot', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              roleId: userProfile?.role || currentRole.id,
              active: userProfile?.active ?? true,
              customRoles,
              config: merged,
              vehicles: rawVehicles.filter((v) => !v.deletedAt && (!v.companyId || v.companyId === activeCompany.id)),
              contracts: rawContracts.filter((c) => !c.deletedAt && (!c.companyId || c.companyId === activeCompany.id)),
              brandName: `${activeCompany.tradeName || 'SAF Rent a Car'} | ${activeCompany.city || 'Braga'}`,
            }),
          }).catch(() => undefined);
        }

        await writeAuditLog({
          module: 'website',
          recordId: id,
          recordLabel: `Website Comercial (${merged.isExternallyPublished ? 'Publicado' : 'Pré-visualização privada'})`,
          action: existsInDb ? 'update' : 'create',
          after: {
            isExternallyPublished: merged.isExternallyPublished,
            listingsCount: (merged.listings || []).length,
            announcementsCount: (merged.announcements || []).length,
          },
        });
      } catch (err) {
        handleFirestoreError(err, existsInDb ? OperationType.UPDATE : OperationType.CREATE, `website_config/${id}`);
        throw err;
      }
    },
    [
      uid,
      activeCompany.id,
      activeCompany.tradeName,
      activeCompany.city,
      rawWebsiteConfigs,
      websiteConfig,
      rawVehicles,
      rawContracts,
      userProfile?.role,
      userProfile?.active,
      currentRole.id,
      customRoles,
      getIdToken,
      actorStamp,
      writeAuditLog,
    ]
  );

  const saveWebsiteInquiry = useCallback(
    async (
      data: Omit<WebsiteInquiry, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<string> => {
      if (!uid) return '';
      const stamp = actorStamp();
      const id = existingId || generateId('winq');
      const {
        id: _stripId,
        ownerId: _stripOwner,
        createdAt: _stripCreated,
        updatedAt: _stripUpdated,
        ...cleanInput
      } = data as Record<string, unknown>;
      const payload = cleanUndefined({
        ...cleanInput,
        ...stamp,
      });
      try {
        if (existingId) {
          await updateDoc(doc(db, 'website_inquiries', id), { ...payload, updatedAt: serverTimestamp() });
        } else {
          await setDoc(doc(db, 'website_inquiries', id), { ...payload, ownerId: uid, createdAt: serverTimestamp() });
        }
        await writeAuditLog({
          module: 'website',
          recordId: id,
          recordLabel: `Pedido Website: ${data.customerName} (${data.inquiryType})`,
          action: existingId ? 'update' : 'create',
          after: payload as Record<string, unknown>,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, `website_inquiries/${id}`);
        return id;
      }
    },
    [uid, actorStamp, writeAuditLog]
  );

  const convertWebsiteInquiryToReservation = useCallback(
    async (
      inquiryId: string
    ): Promise<{ ok: boolean; refNumber?: string; message: string }> => {
      if (!uid) return { ok: false, message: 'Sessão não autenticada.' };
      const inq = rawWebsiteInquiries.find((item) => item.id === inquiryId);
      if (!inq) return { ok: false, message: 'Lead do website não encontrado.' };
      const stamp = actorStamp();
      const todayIso = new Date().toISOString().slice(0, 10);

      try {
        // 1. Resolve or create Client
        let clientId = '';
        const existingClient = rawClients.find(
          (c) =>
            (c.email && c.email.toLowerCase() === inq.customerEmail.toLowerCase()) ||
            (c.phone && c.phone.replace(/\D/g, '') === inq.customerPhone.replace(/\D/g, ''))
        );
        if (existingClient) {
          clientId = existingClient.id;
        } else {
          clientId = generateId('cli');
          await setDoc(doc(db, 'clients', clientId), {
            ...cleanUndefined({
              clientCode: `CLI-${String(rawClients.length + 1).padStart(4, '0')}`,
              entityKind: 'individual',
              name: inq.customerName.trim().slice(0, 160),
              type: inq.inquiryType === 'booking_tvde' || inq.inquiryType === 'booking_uber_eats' ? 'driver' : 'client',
              email: inq.customerEmail.trim(),
              phone: inq.customerPhone.trim(),
              whatsapp: inq.customerPhone.trim(),
              status: 'active',
              notes: `Lead convertido automaticamente do Website Comercial (${inq.inquiryType}). Consentimento RGPD: ${inq.consentTimestamp}.`,
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }

        // 2. Resolve vehicle
        const vehicle =
          (inq.vehicleId && rawVehicles.find((v) => v.id === inq.vehicleId)) ||
          (inq.vehiclePlate &&
            rawVehicles.find((v) => v.plate.toUpperCase() === inq.vehiclePlate!.toUpperCase())) ||
          rawVehicles.find((v) => v.status === 'available') ||
          rawVehicles[0];

        if (!vehicle) {
          return {
            ok: false,
            message: 'Cliente registado, mas não existe nenhuma viatura na frota para gerar reserva.',
          };
        }

        // 3. Purchase inquiry -> VehicleSaleDeal proposal; Rental inquiry -> Reserved Contract with overlap guard
        if (inq.inquiryType === 'vehicle_purchase') {
          const dealNum = `VDA-${new Date().getFullYear()}-${String(rawVehicleSales.length + 1).padStart(3, '0')}`;
          const salePrice = Number(inq.estimatedTotal) || Number(vehicle.salePrice) || Number(vehicle.marketValue) || 0;
          const purchasePrice = Number(vehicle.purchasePrice) || 0;
          const grossProfit = Math.round((salePrice - purchasePrice) * 100) / 100;
          const dealId = generateId('vsale');
          await setDoc(doc(db, 'vehicle_sales', dealId), {
            ...cleanUndefined({
              dealNumber: dealNum,
              vehicleId: vehicle.id,
              vehiclePlate: vehicle.plate,
              vehicleLabel: `${vehicle.brand} ${vehicle.model} (${vehicle.year})`,
              vin: vehicle.vin || undefined,
              stockEntryDate: todayIso,
              purchasePrice,
              preparationCost: 0,
              repairsCost: 0,
              transportCost: 0,
              legalizationCost: 0,
              otherCosts: 0,
              totalCost: purchasePrice,
              targetMarginPct: 18,
              askingPrice: salePrice,
              agreedSalePrice: salePrice,
              buyerClientId: clientId,
              buyerName: inq.customerName,
              buyerPhone: inq.customerPhone,
              buyerEmail: inq.customerEmail,
              hasTradeIn: false,
              tradeInValue: 0,
              proposals: [
                {
                  id: generateId('prop'),
                  date: todayIso,
                  buyerName: inq.customerName,
                  offeredPrice: salePrice,
                  status: 'open',
                  notes: inq.message || 'Proposta originada no Website Comercial',
                },
              ],
              reservationDeposit: 0,
              paymentMode: 'cash_transfer',
              warrantyType: 'legal_18m',
              warrantyMonths: 18,
              ownershipTransferStatus: 'pending',
              commissionRatePct: 2,
              commissionAmount: 0,
              grossProfit,
              netProfit: grossProfit,
              marginRealizedPct: salePrice > 0 ? Math.round((grossProfit / salePrice) * 1000) / 10 : 0,
              status: 'proposal',
              notes: `Convertido do pedido Website ${inq.id}. ${inq.message || ''}`.trim(),
              ...stamp,
            }),
            ownerId: uid,
            createdAt: serverTimestamp(),
          });

          await updateDoc(doc(db, 'website_inquiries', inq.id), {
            status: 'converted',
            updatedBy: stamp.updatedBy,
            updatedByName: stamp.updatedByName,
            updatedAt: serverTimestamp(),
          });

          return {
            ok: true,
            refNumber: dealNum,
            message: `Cliente registado e proposta de venda ${dealNum} criada em Compra & Venda (${vehicle.plate}).`,
          };
        }

        const startDate = inq.startDate || todayIso;
        const endDate =
          inq.endDate ||
          (() => {
            const d = new Date(startDate);
            d.setDate(d.getDate() + 5);
            return d.toISOString().slice(0, 10);
          })();

        const overlap = findContractOverlap(vehicle.id, startDate, endDate);
        if (overlap) {
          return {
            ok: false,
            message: `Conflito de reserva detetado para ${vehicle.plate}: já existe o contrato ${overlap.contractNumber} (${overlap.startDate} → ${overlap.endDate}).`,
          };
        }

        const contractId = generateId('ctr');
        const contractNumber = `RES-${new Date().getFullYear()}-${String(rawContracts.length + 1).padStart(4, '0')}`;
        const contractType: Contract['type'] =
          inq.inquiryType === 'booking_tvde'
            ? 'tvde'
            : inq.inquiryType === 'booking_slot'
              ? 'slot'
              : inq.inquiryType === 'booking_uber_eats'
                ? 'uber_eats'
                : 'rental';
        const billingCycle: Contract['billingCycle'] =
          contractType === 'tvde' || contractType === 'slot' || contractType === 'uber_eats'
            ? 'weekly'
            : 'daily';
        const totalValue = Number(inq.estimatedTotal) || Number(vehicle.dailyRate) || 38;

        await setDoc(doc(db, 'contracts', contractId), {
          ...cleanUndefined({
            contractNumber,
            vehicleId: vehicle.id,
            vehiclePlate: vehicle.plate,
            clientId,
            clientName: inq.customerName,
            type: contractType,
            startDate,
            endDate,
            billingCycle,
            rateAmount:
              billingCycle === 'weekly'
                ? Number(vehicle.weeklyRate) || 240
                : Number(vehicle.dailyRate) || 38,
            totalValue,
            amountPaid: 0,
            amountPending: totalValue,
            depositAmount: 250,
            depositStatus: 'pending',
            status: 'reserved',
            notes: `Reserva convertida do Website Comercial (${inq.id}). ${inq.message || ''}`.trim(),
            ...stamp,
          }),
          ownerId: uid,
          createdAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'website_inquiries', inq.id), {
          status: 'converted',
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });

        await writeAuditLog({
          module: 'website',
          recordId: inq.id,
          recordLabel: `Lead convertido em Reserva ${contractNumber} (${vehicle.plate})`,
          action: 'update',
          after: { clientId, contractId, contractNumber, vehiclePlate: vehicle.plate },
        });

        return {
          ok: true,
          refNumber: contractNumber,
          message: `Cliente associado e reserva ${contractNumber} criada nos Contratos (${vehicle.plate} · ${startDate} → ${endDate}).`,
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `website_convert/${inquiryId}`);
        return { ok: false, message: 'Não foi possível converter o pedido em reserva.' };
      }
    },
    [
      uid,
      rawWebsiteInquiries,
      rawClients,
      rawVehicles,
      rawVehicleSales.length,
      rawContracts.length,
      findContractOverlap,
      actorStamp,
      writeAuditLog,
    ]
  );

  const deleteWebsiteInquiry = useCallback(
    async (id: string) => {
      const prev = rawWebsiteInquiries.find((i) => i.id === id);
      await softDeleteHelper(
        'website_inquiries',
        id,
        prev ? `${prev.customerName} (${prev.inquiryType})` : id,
        prev as unknown as Record<string, unknown> | undefined
      );
    },
    [rawWebsiteInquiries, softDeleteHelper]
  );

  // ==================== SECTION 26: BACKUP, RESTORE & RGPD ====================

  const createBackupSnapshot = useCallback(
    async (
      triggerType: BackupSnapshot['triggerType'],
      retentionDays = 90,
      notes?: string
    ): Promise<{ snapshot: BackupSnapshot; bundleJson: string }> => {
      if (!uid) {
        throw new Error('Sessão inválida para criar backup.');
      }
      const stamp = actorStamp();
      const nowIso = new Date().toISOString();
      const id = generateId('bkp');

      const datasets: Record<string, unknown[]> = {
        vehicles,
        clients,
        contracts,
        bank_accounts: bankAccounts,
        transactions,
        tvde_earnings: tvdeEarnings,
        driver_assignments: driverAssignments,
        driver_settlements: driverSettlements,
        inspections,
        deposits,
        cash_sessions: cashSessions,
        bank_transfers: bankTransfers,
        chart_of_accounts: sncAccounts,
        cost_centers: costCenters,
        journal_entries: journalEntries,
        accounting_closures: accountingClosures,
        invoices,
        suppliers,
        purchase_quotes: purchaseQuotes,
        purchase_orders: purchaseOrders,
        supplier_invoices: supplierInvoices,
        stock_parts: stockParts,
        stock_movements: stockMovements,
        maintenances,
        documents,
        insurance_policies: insurancePolicies,
        insurance_claims: insuranceClaims,
        traffic_fines_tolls: trafficFinesTolls,
        vehicle_sales: vehicleSales,
        ai_proposals: aiProposals,
        portal_requests: portalRequests,
        website_inquiries: websiteInquiries,
      };

      let totalRecords = 0;
      let totalCollections = 0;
      for (const arr of Object.values(datasets)) {
        totalCollections += 1;
        totalRecords += arr.length;
      }

      const mediaReferences: string[] = [];
      for (const v of vehicles) {
        for (const m of v.media || []) {
          if (m.url) mediaReferences.push(m.url);
        }
      }
      for (const c of clients) {
        for (const att of c.attachments || []) {
          if (att.dataUrl) mediaReferences.push(`client:${c.id}:${att.title}`);
        }
      }
      const inspectionMediaManifest = collectInspectionMediaForBackup(inspections);
      for (const im of inspectionMediaManifest) {
        mediaReferences.push(
          `inspection:${im.inspectionNumber}:${im.kind}:${im.zone}:${im.mediaKey || im.name}`
        );
      }

      const bundleObj = {
        format: 'SAF_ERP_BACKUP_V1',
        version: '10.0',
        backupId: id,
        companyId: activeCompany.id,
        companyName: activeCompany.companyName,
        exportedAt: nowIso,
        exportedBy: stamp.updatedByName,
        triggerType,
        retentionDays,
        mediaManifestCount: mediaReferences.length,
        mediaManifest: mediaReferences.slice(0, 1000),
        inspectionMediaCount: inspectionMediaManifest.length,
        inspectionMediaManifest: inspectionMediaManifest.slice(0, 1000),
        websiteConfig,
        data: datasets,
      };

      const bundleJson = JSON.stringify(bundleObj, null, 2);
      const encoded = new TextEncoder().encode(bundleJson);
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
      const checksumSha256 = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      const versionTag = `v10.0-${nowIso.slice(0, 10).replace(/-/g, '')}-${id.slice(-4).toUpperCase()}`;
      const snapshotData: Omit<BackupSnapshot, 'id' | 'createdAt' | 'updatedAt'> = {
        companyId: activeCompany.id,
        snapshotName: `Backup ${triggerType === 'pre_update' ? 'Pré-Atualização' : triggerType === 'automatic_daily' ? 'Automático Diário' : 'Manual'} · ${nowIso.slice(0, 16).replace('T', ' ')}`,
        triggerType,
        versionTag,
        totalCollections,
        totalRecords,
        includesMediaManifest: true,
        mediaCount: mediaReferences.length,
        retentionDays,
        checksumSha256,
        sizeBytes: encoded.byteLength,
        createdByName: stamp.updatedByName,
        notes: notes?.trim().slice(0, 400) || `Integridade verificada SHA-256 (${totalRecords} registos).`,
        ownerId: uid,
      };

      await setDoc(doc(db, 'backup_snapshots', id), {
        ...cleanUndefined(snapshotData as Record<string, unknown>),
        updatedBy: stamp.updatedBy,
        updatedByName: stamp.updatedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog({
        module: 'security_backup',
        recordId: id,
        recordLabel: `Backup ${versionTag} (${totalRecords} registos)`,
        action: 'create',
        after: { triggerType, totalRecords, sizeBytes: encoded.byteLength, checksumSha256: checksumSha256.slice(0, 16) },
      });

      return { snapshot: { id, ...snapshotData }, bundleJson };
    },
    [
      uid,
      actorStamp,
      activeCompany,
      vehicles,
      clients,
      contracts,
      bankAccounts,
      transactions,
      tvdeEarnings,
      driverAssignments,
      driverSettlements,
      inspections,
      deposits,
      cashSessions,
      bankTransfers,
      sncAccounts,
      costCenters,
      journalEntries,
      accountingClosures,
      invoices,
      suppliers,
      purchaseQuotes,
      purchaseOrders,
      supplierInvoices,
      stockParts,
      stockMovements,
      maintenances,
      documents,
      insurancePolicies,
      insuranceClaims,
      trafficFinesTolls,
      vehicleSales,
      aiProposals,
      portalRequests,
      websiteInquiries,
      websiteConfig,
      writeAuditLog,
    ]
  );

  const restoreBackupBundle = useCallback(
    async (bundleJson: string): Promise<{ ok: boolean; restoredCount: number; message: string }> => {
      if (!uid) return { ok: false, restoredCount: 0, message: 'Sessão não autenticada.' };
      let parsed: { format?: string; data?: Record<string, Array<Record<string, unknown>>> };
      try {
        parsed = JSON.parse(bundleJson);
      } catch {
        return { ok: false, restoredCount: 0, message: 'Ficheiro JSON de backup inválido ou corrompido.' };
      }
      if (parsed.format !== 'SAF_ERP_BACKUP_V1' || !parsed.data || typeof parsed.data !== 'object') {
        return { ok: false, restoredCount: 0, message: 'Formato de backup não reconhecido (esperado SAF_ERP_BACKUP_V1).' };
      }

      const restorableCollections: Record<string, string> = {
        vehicles: 'vehicles',
        clients: 'clients',
        contracts: 'contracts',
        bank_accounts: 'bank_accounts',
        transactions: 'transactions',
        tvde_earnings: 'tvde_earnings',
        driver_settlements: 'driver_settlements',
        inspections: 'inspections',
        deposits: 'deposits',
        invoices: 'invoices',
        suppliers: 'suppliers',
        stock_parts: 'stock_parts',
        maintenances: 'maintenances',
        insurance_policies: 'insurance_policies',
        insurance_claims: 'insurance_claims',
        traffic_fines_tolls: 'traffic_fines_tolls',
        vehicle_sales: 'vehicle_sales',
      };

      const existingIdsByCol: Record<string, Set<string>> = {
        vehicles: new Set(rawVehicles.map((x) => x.id)),
        clients: new Set(rawClients.map((x) => x.id)),
        contracts: new Set(rawContracts.map((x) => x.id)),
        bank_accounts: new Set(rawBankAccounts.map((x) => x.id)),
        transactions: new Set(rawTransactions.map((x) => x.id)),
        tvde_earnings: new Set(rawTvdeEarnings.map((x) => x.id)),
        driver_settlements: new Set(rawDriverSettlements.map((x) => x.id)),
        inspections: new Set(rawInspections.map((x) => x.id)),
        deposits: new Set(rawDeposits.map((x) => x.id)),
        invoices: new Set(rawInvoices.map((x) => x.id)),
        suppliers: new Set(rawSuppliers.map((x) => x.id)),
        stock_parts: new Set(rawStockParts.map((x) => x.id)),
        maintenances: new Set(rawMaintenances.map((x) => x.id)),
        insurance_policies: new Set(rawInsurancePolicies.map((x) => x.id)),
        insurance_claims: new Set(rawInsuranceClaims.map((x) => x.id)),
        traffic_fines_tolls: new Set(rawTrafficFinesTolls.map((x) => x.id)),
        vehicle_sales: new Set(rawVehicleSales.map((x) => x.id)),
      };

      const stamp = actorStamp();
      let restoredCount = 0;

      try {
        let batch = writeBatch(db);
        let opsInBatch = 0;

        for (const [key, colName] of Object.entries(restorableCollections)) {
          const rows = parsed.data[key];
          if (!Array.isArray(rows)) continue;
          const existingSet = existingIdsByCol[colName] || new Set<string>();
          for (const row of rows) {
            if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id) continue;
            const { id, ownerId: existingOwner, createdAt: _c, updatedAt: _u, ...rest } = row;
            const cleanedRest = cleanUndefined(rest as Record<string, unknown>);
            if (existingSet.has(id)) {
              batch.update(doc(db, colName, id), {
                ...cleanedRest,
                companyId: (rest.companyId as string) || activeCompany.id,
                updatedBy: stamp.updatedBy,
                updatedByName: stamp.updatedByName,
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.set(doc(db, colName, id), {
                ...cleanedRest,
                companyId: (rest.companyId as string) || activeCompany.id,
                ownerId: (existingOwner as string) || uid,
                updatedBy: stamp.updatedBy,
                updatedByName: stamp.updatedByName,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            opsInBatch += 1;
            restoredCount += 1;
            if (opsInBatch >= 350) {
              await batch.commit();
              batch = writeBatch(db);
              opsInBatch = 0;
            }
          }
        }
        if (opsInBatch > 0) {
          await batch.commit();
        }

        await writeAuditLog({
          module: 'security_backup',
          recordId: generateId('rst'),
          recordLabel: `Restauro de Backup (${restoredCount} registos)`,
          action: 'restore',
          after: { restoredCount },
        });

        return {
          ok: true,
          restoredCount,
          message: `Restauro concluído com sucesso: ${restoredCount} registos sincronizados sem perda de integridade.`,
        };
      } catch (err) {
        return {
          ok: false,
          restoredCount,
          message: err instanceof Error ? err.message : 'Falha durante o restauro do backup.',
        };
      }
    },
    [
      uid,
      activeCompany.id,
      rawVehicles,
      rawClients,
      rawContracts,
      rawBankAccounts,
      rawTransactions,
      rawTvdeEarnings,
      rawDriverSettlements,
      rawInspections,
      rawDeposits,
      rawInvoices,
      rawSuppliers,
      rawStockParts,
      rawMaintenances,
      rawInsurancePolicies,
      rawInsuranceClaims,
      rawTrafficFinesTolls,
      rawVehicleSales,
      actorStamp,
      writeAuditLog,
    ]
  );

  const anonymizeClientGdpr = useCallback(
    async (clientId: string) => {
      if (!uid) return;
      const stamp = actorStamp();
      const target = rawClients.find((c) => c.id === clientId);
      if (!target) return;
      try {
        await updateDoc(doc(db, 'clients', clientId), {
          name: `Titular Anonimizado RGPD (${target.clientCode || clientId.slice(-6)})`,
          email: `anon-${clientId.slice(-6)}@rgpd.local`,
          phone: 'ANONIMIZADO',
          whatsapp: '',
          address: 'Dados eliminados ao abrigo do Art. 17.º RGPD',
          postalCode: '',
          nif: 'ANONIMIZADO',
          cpfCnpj: '',
          iban: '',
          emergencyContactName: '',
          emergencyContactPhone: '',
          photoUrl: '',
          notes: `Anonimizado via RGPD em ${new Date().toISOString().slice(0, 10)} por ${stamp.updatedByName}. Registos fiscais/contabilísticos preservados por obrigação legal.`,
          idDocument: deleteField(),
          drivingLicense: deleteField(),
          updatedBy: stamp.updatedBy,
          updatedByName: stamp.updatedByName,
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog({
          module: 'security_backup',
          recordId: clientId,
          recordLabel: `Anonimização RGPD — ${target.clientCode || clientId}`,
          action: 'update',
          before: { name: target.name, email: target.email },
          after: { gdprAnonymized: true, date: new Date().toISOString() },
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `clients/${clientId}`);
      }
    },
    [uid, rawClients, actorStamp, writeAuditLog]
  );

  return (
    <ErpContext.Provider
      value={{
        user,
        authReady,
        profileReady,
        loadingData,
        userProfile,
        isSuperAdmin,
        isAdmin,
        isPendingApproval,
        isBlocked,
        authorizedPanels,
        activePanel: activePanelState,
        setActivePanel,
        canWrite,
        mfaConfig,
        mfaRequired,
        mfaVerified,
        sessionRevokedNotice,
        companies,
        companiesLoaded,
        visibleCompanies,
        activeCompany,
        activeCompanyId: activeCompany.id,
        setActiveCompanyId,
        activeBranchId,
        setActiveBranchId,
        companySettings,
        allRoles,
        customRoles,
        currentRole,
        hasPermission,
        verifyBackendPermission,
        getIdToken,
        users,
        vehicles,
        vehicleAttachments,
        parties,
        legacyDuplicateGroups,
        partyAttachments,
        clients,
        contracts,
        bankAccounts,
        transactions,
        tvdeEarnings,
        documents,
        maintenances,
        clientEvents,
        driverAssignments,
        driverSettlements,
        driverWorkLogs,
        vehicleMovements,
        inspections,
        deposits,
        cashSessions,
        bankTransfers,
        bankStatementLines,
        sncAccounts,
        costCenters,
        journalEntries,
        accountingClosures,
        invoices,
        suppliers,
        purchaseQuotes,
        purchaseOrders,
        supplierInvoices,
        stockParts,
        stockMovements,
        integrationConfigs,
        integrationSyncLogs,
        integrationRecords,
        fleetCardAssignments,
        groupClients,
        groupParties,
        groupVehicles,
        groupIntegrationRecords,
        groupFleetCardAssignments,
        groupContracts,
        groupTrafficFinesTolls,
        groupTransactions,
        groupDriverAssignments,
        groupDriverSettlements,
        insurancePolicies,
        insuranceClaims,
        trafficFinesTolls,
        vehicleSales,
        aiProposals,
        portalRequests,
        websiteConfig,
        websiteInquiries,
        backupSnapshots,
        sessions,
        currentSessionId,
        accessLogs,
        auditLogs,
        deletedRecords,
        language,
        setLanguage,
        theme,
        toggleTheme,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendPasswordReset,
        signOut,
        setup2FA,
        confirmEnable2FA,
        verify2FALogin,
        disable2FA,
        revokeSession,
        getNextAutoNumber,
        getNextClientCode,
        saveCompany,
        deleteCompany,
        saveCompanySettings,
        saveRole,
        deleteRole,
        createManagedUser,
        updateUserAccess,
        approvePendingUser,
        archiveOrDeleteUser,
        bindAdminFirebaseUid,
        updateUserRole,
        logAuditExport,
        logAccessDenied,
        logSensitiveAccess,
        saveVehicle,
        recordVehicleMileage,
        resolveVehicleMileageDiscrepancy,
        saveVehicleAttachment,
        openVehicleAttachmentSecure,
        deleteVehicle,
        saveParty,
        addProfileToExistingParty,
        mergeLegacyDuplicates,
        archiveParty,
        savePartyAttachment,
        openPartyAttachmentSecure,
        validatePartyDocument,
        checkDriverDocumentsForHandover,
        saveClient,
        deleteClient,
        saveContract,
        toggleArchiveContract,
        confirmRentalContract,
        authorizeContractServerAction,
        deleteContract,
        saveBankAccount,
        deleteBankAccount,
        saveTransaction,
        authorizeFinanceServerAction,
        recordTransactionSettlement,
        reverseOrAdjustTransaction,
        reopenSettledTransaction,
        consolidateSupplierFuelInvoice,
        deleteTransaction,
        saveTvdeEarning,
        deleteTvdeEarning,
        saveDocument,
        deleteDocument,
        saveMaintenance,
        deleteMaintenance,
        saveClientEvent,
        deleteClientEvent,
        assignDriverVehicle,
        endDriverVehicleAssignment,
        deleteDriverVehicleAssignment,
        saveDriverSettlement,
        approveDriverSettlement,
        recordDriverSettlementPayment,
        closeDriverSettlementWeek,
        reopenDriverSettlementWeek,
        deleteDriverSettlement,
        findContractOverlap,
        saveVehicleMovement,
        deleteVehicleMovement,
        saveInspection,
        authorizeInspectionServerAction,
        createInspectionCorrectionVersion,
        postApprovedInspectionCharge,
        deleteInspection,
        saveDeposit,
        deleteDeposit,
        saveCashSession,
        deleteCashSession,
        createBankTransfer,
        deleteBankTransfer,
        importBankStatementLines,
        reconcileBankStatementLine,
        reconcileBankStatementMulti,
        ignoreBankStatementLine,
        deleteBankStatementLine,
        seedDefaultSncPlan,
        syncVehicleCostCenters,
        saveSncAccount,
        deleteSncAccount,
        saveCostCenter,
        deleteCostCenter,
        saveJournalEntry,
        reverseJournalEntry,
        deleteJournalEntry,
        saveAccountingClosure,
        deleteAccountingClosure,
        saveInvoice,
        recordInvoicePayment,
        deleteInvoice,
        saveSupplier,
        deleteSupplier,
        savePurchaseQuote,
        deletePurchaseQuote,
        savePurchaseOrder,
        receivePurchaseOrder,
        deletePurchaseOrder,
        authorizePurchasingServerAction,
        saveSupplierInvoice,
        approveSupplierInvoice,
        settleSupplierInvoicePayment,
        createCreditNoteOrReturnForInvoice,
        deleteSupplierInvoice,
        saveStockPart,
        deleteStockPart,
        recordStockMovement,
        saveIntegrationConfig,
        importIntegrationBatch,
        cleanupDuplicateIntegrationRecords,
        getAuthorizedCompanyRecords,
        updateIntegrationRecord,
        postIntegrationRecordToErp,
        deleteIntegrationRecord,
        deleteIntegrationSyncLog,
        resetCompanyIntegrations,
        saveFleetCardAssignment,
        deleteFleetCardAssignment,
        checkVehicleInsuranceCoverage,
        saveInsurancePolicy,
        deleteInsurancePolicy,
        saveInsuranceClaim,
        deleteInsuranceClaim,
        identifyResponsibleDriver,
        saveTrafficFineToll,
        payTrafficFineToll,
        authorizeChargeTrafficFineToll,
        deleteTrafficFineToll,
        transferVehicleToSeminovos,
        returnVehicleFromSeminovosToFleet,
        transferOrLoanVehicleBetweenCompanies,
        returnLoanedVehicleToOwner,
        vehicleCatalog,
        saveVehicleCatalogOption,
        removeVehicleCatalogOption,
        confirmSeminovosSaleIdempotent,
        toggleSeminovosWebsiteListing,
        saveVehiclePreventivePlans,
        saveVehicleSaleDeal,
        recordVehicleSaleInstallmentPayment,
        generateSaleContractFromDeal,
        deleteVehicleSaleDeal,
        saveAiActionProposal,
        reviewAiActionProposal,
        deleteAiActionProposal,
        savePortalRequest,
        replyPortalRequest,
        escalatePortalRequestToErp,
        deletePortalRequest,
        startDriverWorkActivity,
        stopDriverWorkActivity,
        saveManualDriverWorkLog,
        deleteDriverWorkLog,
        saveWebsiteConfig,
        saveWebsiteInquiry,
        convertWebsiteInquiryToReservation,
        deleteWebsiteInquiry,
        createBackupSnapshot,
        restoreBackupBundle,
        anonymizeClientGdpr,
        restoreRecord,
        permanentDeleteRecord,
      }}
    >
      {children}
    </ErpContext.Provider>
  );
};

export function useErp() {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used inside ErpProvider');
  return ctx;
}
