import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { evaluatePartyServerPermission } from './src/lib/partyServerAuth.ts';
import { evaluateVehicleServerPermission } from './src/lib/vehicleServerAuth.ts';
import {
  evaluateContractServerPermission,
  type ContractServerAction,
} from './src/lib/contractServerAuth.ts';
import {
  evaluateInspectionServerPermission,
  type InspectionAttachmentAction,
} from './src/lib/inspectionServerAuth.ts';
import {
  evaluateFinanceServerPermission,
  VALID_FINANCE_ACTIONS,
  type FinanceServerAction,
} from './src/lib/financeServerAuth.ts';
import {
  evaluatePurchasingActionPermission,
  type PurchasingAction,
} from './src/lib/purchasingServerAuth.ts';
import {
  evaluatePrivateFileAccess,
  evaluateServerAuditAccess,
  evaluateServerRbacAccess,
  evaluateServerRoleMutation,
  evaluateServerUserAccessMutation,
} from './src/lib/rbacServerAuth.ts';
import {
  evaluateWebsiteServerPermission,
  type WebsiteServerAction,
} from './src/lib/websiteServerAuth.ts';
import {
  evaluateReportServerPermission,
  executeAuthorizedReportQuery,
  VALID_REPORT_ACTIONS,
  type ReportServerAction,
} from './src/lib/reportsServerAuth.ts';
import type {
  ReportDataBundle,
  ReportFilterState,
  ReportId,
} from './src/lib/reportsEngine.ts';
import {
  evaluateSeminovosServerPermission,
  VALID_SEMINOVOS_ACTIONS,
  type SeminovosServerAction,
} from './src/lib/seminovosServerAuth.ts';
import {
  evaluateWorkshopServerPermission,
  VALID_WORKSHOP_ACTIONS,
  type WorkshopServerAction,
} from './src/lib/workshopServerAuth.ts';
import {
  evaluateDriverPortalStatementAccess,
  evaluateTvdeConnectorPermission,
  type TvdeConnectorAction,
} from './src/lib/fleetConnectorsServerAuth.ts';
import { parseVehicleDocumentText } from './src/lib/checkViaturaEngine.ts';
import {
  buildPublicWebsiteCatalog,
  DEFAULT_WEBSITE_SERVICES,
  OFFICIAL_SAF_CONTACTS,
  projectPublicWebsiteConfig,
  validatePublicAvailabilityRequest,
  type PublicWebsiteConfig,
  type PublicWebsiteVehicle,
} from './src/lib/websiteEngine.ts';
import { hasModulePermission, resolveRole } from './src/lib/rbac.ts';
import type {
  Contract,
  ModuleId,
  ModulePermissionsMap,
  PermissionKey,
  RoleDefinition,
  ScopedPermissionsMap,
  UserAccountStatus,
  UserProfile,
  Vehicle,
  WebsiteConfig,
  WebsiteModality,
} from './src/types/erp.ts';

import {
  buildCartrackCandidateUrls,
  buildOutboundAuthHeaders,
  buildVaultDocId,
  decryptSecretPayload,
  deriveVaultMasterKey,
  encryptSecretPayload,
  fromFirestoreVaultDocument,
  isValidCustomHeaderName,
  maskSecretValue,
  sanitizeVaultIdSegment,
  toFirestoreVaultFields,
  type IntegrationAuthType,
  type IntegrationSecretPayload,
  type PublicIntegrationVaultSummary,
  type StoredIntegrationVaultDoc,
} from './src/lib/integrationVault.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOOTSTRAPPED_SUPERADMIN_EMAIL = 'sidneiaraujo2014@gmail.com';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): { projectId: string; databaseId: string } {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return {
      projectId: parsed.projectId || process.env.FIREBASE_PROJECT_ID || '',
      databaseId: parsed.firestoreDatabaseId || '(default)',
    };
  } catch {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID || '',
      databaseId: '(default)',
    };
  }
}

const { projectId: FIREBASE_PROJECT_ID, databaseId: FIRESTORE_DATABASE_ID } = loadFirebaseAppletConfig();
const VAULT_MASTER_KEY = deriveVaultMasterKey(
  process.env.INTEGRATION_VAULT_KEY ||
    process.env.ADMIN_LINK_SECRET ||
    `${FIREBASE_PROJECT_ID}:${FIRESTORE_DATABASE_ID}`
);
const integrationVaultCache = new Map<string, StoredIntegrationVaultDoc>();

// ==================== GOOGLE X.509 CERT CACHE & JWT VERIFICATION ====================

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = match ? Number(match[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(60, maxAgeSec - 30) * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  isBootstrappedSuperAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedFirebaseUser;
      authToken?: string;
    }
  }
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm or missing key id');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlToBuffer(signatureB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }
  if (FIREBASE_PROJECT_ID) {
    if (payload.aud !== FIREBASE_PROJECT_ID) {
      throw new Error('Token audience mismatch');
    }
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
      throw new Error('Token issuer mismatch');
    }
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing token subject');
  }

  const email = (payload.email || '').toLowerCase();
  const emailVerified = Boolean(payload.email_verified);
  return {
    uid: payload.sub,
    email,
    emailVerified,
    isBootstrappedSuperAdmin:
      email === BOOTSTRAPPED_SUPERADMIN_EMAIL && emailVerified,
  };
}

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação obrigatória (Bearer token em falta).' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação inválido.' });
    return;
  }

  try {
    req.authUser = await verifyFirebaseIdToken(token);
    req.authToken = token;
    next();
  } catch (err) {
    res.status(401).json({
      error: 'Sessão inválida ou expirada.',
      detail: err instanceof Error ? err.message : 'Unauthorized',
    });
  }
}

function firestoreRestDocUrl(collectionName: string, docId?: string): string {
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents/${encodeURIComponent(collectionName)}`;
  return docId ? `${base}/${encodeURIComponent(docId)}` : base;
}

// ==================== SAFE PUBLIC HTTPS VALIDATOR (SSRF GUARD) ====================
function isSafePublicHttpsUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function verifyCallerIsServerAdmin(req: Request): Promise<boolean> {
  if (!req.authUser) return false;
  if (req.authUser.isBootstrappedSuperAdmin) return true;
  if (!req.authToken || !FIREBASE_PROJECT_ID) return false;
  try {
    const resp = await fetch(firestoreRestDocUrl('admins', req.authUser.uid), {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${req.authToken}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function loadVaultDocsFromFirestore(token?: string): Promise<void> {
  if (!token || !FIREBASE_PROJECT_ID) return;
  try {
    let pageToken = '';
    let fetchedAnyPage = false;
    const freshDocs = new Map<string, StoredIntegrationVaultDoc>();
    for (let page = 0; page < 3; page++) {
      const url = `${firestoreRestDocUrl('integration_secrets')}?pageSize=100${
        pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''
      }`;
      const resp = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) break;
      fetchedAnyPage = true;
      const json = (await resp.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> }>;
        nextPageToken?: string;
      };
      const docs = json.documents || [];
      for (const raw of docs) {
        const parsed = fromFirestoreVaultDocument(raw);
        if (parsed && parsed.id) {
          freshDocs.set(parsed.id, parsed);
        }
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    }
    if (fetchedAnyPage) {
      integrationVaultCache.clear();
      for (const [k, v] of freshDocs.entries()) {
        integrationVaultCache.set(k, v);
      }
    }
  } catch {
    // Keep existing cache on transient network errors
  }
}

async function getVaultDocForPlatform(
  platform: string,
  companyId: string,
  token?: string,
  opts?: { exactOnly?: boolean; refreshFromFirestore?: boolean }
): Promise<StoredIntegrationVaultDoc | null> {
  const scopedId = buildVaultDocId(companyId, platform);
  const defaultId = buildVaultDocId('default', platform);

  if (!opts?.refreshFromFirestore && integrationVaultCache.has(scopedId)) {
    return integrationVaultCache.get(scopedId) || null;
  }
  if (token && FIREBASE_PROJECT_ID) {
    try {
      const resp = await fetch(firestoreRestDocUrl('integration_secrets', scopedId), {
        method: 'GET',
        signal: AbortSignal.timeout(7000),
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const raw = (await resp.json()) as {
          name?: string;
          fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
        };
        const parsed = fromFirestoreVaultDocument(raw);
        if (parsed) {
          integrationVaultCache.set(scopedId, parsed);
          return parsed;
        }
      } else if (resp.status === 404) {
        integrationVaultCache.delete(scopedId);
      }
    } catch {
      // Fall back to in-memory cache if Firestore is momentarily unreachable
      if (integrationVaultCache.has(scopedId)) {
        return integrationVaultCache.get(scopedId) || null;
      }
    }
  }
  if (!opts?.exactOnly && scopedId !== defaultId) {
    if (integrationVaultCache.has(defaultId)) {
      return integrationVaultCache.get(defaultId) || null;
    }
    if (token && FIREBASE_PROJECT_ID) {
      try {
        const resp = await fetch(firestoreRestDocUrl('integration_secrets', defaultId), {
          method: 'GET',
          signal: AbortSignal.timeout(5000),
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          const raw = (await resp.json()) as {
            name?: string;
            fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
          };
          const parsed = fromFirestoreVaultDocument(raw);
          if (parsed) {
            integrationVaultCache.set(defaultId, parsed);
            return parsed;
          }
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

async function saveVaultDocToFirestore(doc: StoredIntegrationVaultDoc, token: string): Promise<void> {
  const payload = JSON.stringify({ fields: toFirestoreVaultFields(doc) });
  let lastStatus = 0;
  let lastErrText = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await fetch(firestoreRestDocUrl('integration_secrets', doc.id), {
      method: 'PATCH',
      signal: AbortSignal.timeout(9000),
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: payload,
    });
    if (resp.ok) {
      integrationVaultCache.set(doc.id, doc);
      return;
    }
    lastStatus = resp.status;
    lastErrText = (await resp.text().catch(() => '')).slice(0, 180);
    if (resp.status < 500 && resp.status !== 429) {
      break;
    }
  }
  if (lastStatus === 401 || lastStatus === 403) {
    throw new Error(
      `Permissão recusada ao gravar no cofre Firestore (HTTP ${lastStatus}). Confirme que iniciou sessão como Administrador.`
    );
  }
  throw new Error(`Falha ao gravar no cofre seguro do servidor (HTTP ${lastStatus}): ${lastErrText}`);
}

async function deleteVaultDocFromFirestore(docId: string, token: string): Promise<void> {
  const resp = await fetch(firestoreRestDocUrl('integration_secrets', docId), {
    method: 'DELETE',
    signal: AbortSignal.timeout(7000),
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok && resp.status !== 404) {
    throw new Error(`Falha ao remover credenciais do cofre (HTTP ${resp.status}).`);
  }
  integrationVaultCache.delete(docId);
}

// ==================== RFC 6238 TOTP 2FA IMPLEMENTATION ====================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpCode(secretBase32: string, stepOffset = 0, period = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / period) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyTotpToken(secretBase32: string, submittedCode: string): boolean {
  const clean = submittedCode.replace(/\s|-/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, offset);
    if (timingSafeStringEqual(expected, clean)) {
      return true;
    }
  }
  return false;
}

function generateBackupCodes(count = 6): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

// ==================== FORECAST ENGINE ====================

interface ForecastContractInput {
  id: string;
  contractNumber: string;
  status: string;
  startDate: string;
  endDate: string;
  billingCycle: 'daily' | 'weekly' | 'monthly';
  rateAmount: number;
  vehiclePlate: string;
  clientName: string;
}

interface ForecastTransactionInput {
  id: string;
  type: 'income' | 'expense';
  status: string;
  amount: number;
  dueDate: string;
  description: string;
  category: string;
}

function computeHorizonProjection(
  horizonDays: number,
  currentBankBalance: number,
  contracts: ForecastContractInput[],
  transactions: ForecastTransactionInput[]
) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const horizonEnd = new Date(now);
  horizonEnd.setDate(horizonEnd.getDate() + horizonDays);

  let scheduledReceivables = 0;
  let scheduledPayables = 0;
  const contributingTxIds: string[] = [];

  for (const tx of transactions) {
    if (tx.status !== 'pending' && tx.status !== 'overdue') continue;
    const due = new Date(tx.dueDate);
    if (Number.isNaN(due.getTime())) continue;
    if (due <= horizonEnd) {
      if (tx.type === 'income') {
        scheduledReceivables += Number(tx.amount) || 0;
      } else {
        scheduledPayables += Number(tx.amount) || 0;
      }
      contributingTxIds.push(tx.id);
    }
  }

  let recurringContractRevenue = 0;
  const contributingContractIds: string[] = [];

  for (const c of contracts) {
    if (c.status !== 'active' && c.status !== 'reserved') continue;
    const start = new Date(c.startDate);
    const end = new Date(c.endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    const overlapStart = start > now ? start : now;
    const overlapEnd = end < horizonEnd ? end : horizonEnd;
    if (overlapEnd < overlapStart) continue;

    const overlapDays = Math.max(
      1,
      Math.ceil((overlapEnd.getTime() - overlapStart.getTime()) / (1000 * 60 * 60 * 24)) + 1
    );
    const dailyEquivalent =
      c.billingCycle === 'daily'
        ? c.rateAmount
        : c.billingCycle === 'weekly'
          ? c.rateAmount / 7
          : c.rateAmount / 30;
    recurringContractRevenue += dailyEquivalent * overlapDays;
    contributingContractIds.push(c.id);
  }

  const totalProjectedInflow = scheduledReceivables + recurringContractRevenue;
  const totalProjectedOutflow = scheduledPayables;
  const netDelta = totalProjectedInflow - totalProjectedOutflow;
  const projectedBalance = currentBankBalance + netDelta;

  return {
    horizonDays,
    scheduledReceivables: Math.round(scheduledReceivables * 100) / 100,
    recurringContractRevenue: Math.round(recurringContractRevenue * 100) / 100,
    totalProjectedInflow: Math.round(totalProjectedInflow * 100) / 100,
    totalProjectedOutflow: Math.round(totalProjectedOutflow * 100) / 100,
    netDelta: Math.round(netDelta * 100) / 100,
    projectedBalance: Math.round(projectedBalance * 100) / 100,
    contributingTxIds,
    contributingContractIds,
  };
}

// ==================== SERVER BOOTSTRAP ====================

async function startServer() {
  const app = express();
  const portFlagIdx = process.argv.indexOf('--port');
  const cliPort = portFlagIdx >= 0 ? Number(process.argv[portFlagIdx + 1]) : NaN;
  const PORT = Number(process.env.PORT) || (Number.isFinite(cliPort) && cliPort > 0 ? cliPort : 3000);

  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'SAF RENT A CAR ERP 10.0 API',
      company: 'Sidnei Faria Unipessoal Lda.',
      location: 'Braga, Portugal',
      timestamp: new Date().toISOString(),
    });
  });

  // Backend RBAC Authorization Check (enforces active/pending status, scoped permissions, company & branch scope)
  app.post('/api/rbac/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      roleId,
      customRoles = [],
      moduleId,
      permission,
      companyId,
      allowedCompanyIds,
      branchId,
      allowedBranchIds,
      active = true,
      accountStatus,
      archived = false,
      scopedPermissions,
    } = (req.body ?? {}) as {
      roleId?: string;
      customRoles?: RoleDefinition[];
      moduleId?: ModuleId;
      permission?: PermissionKey;
      companyId?: string;
      allowedCompanyIds?: string[];
      branchId?: string;
      allowedBranchIds?: string[];
      active?: boolean;
      accountStatus?: UserAccountStatus;
      archived?: boolean;
      scopedPermissions?: ScopedPermissionsMap;
    };

    if (!moduleId || !permission) {
      res.status(400).json({ allowed: false, reason: 'Módulo ou permissão não especificados.' });
      return;
    }

    const result = evaluateServerRbacAccess({
      actorUid: authUser.uid,
      actorEmail: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      accountStatus,
      archived,
      scopedPermissions,
      moduleId,
      permission,
      companyId,
      allowedCompanyIds,
      branchId,
      allowedBranchIds,
    });
    res.status(result.statusCode).json(result);
  });

  // Server-side Role Permission Validation (Anti-Privilege Escalation & Permission Diff)
  app.post('/api/rbac/roles/validate', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      actorRoleId,
      active = true,
      accountStatus,
      customRoles = [],
      targetRoleId,
      previousPermissions,
      targetPermissions,
      targetIsGlobalSuperAdmin,
    } = (req.body ?? {}) as {
      actorRoleId?: string;
      active?: boolean;
      accountStatus?: UserAccountStatus;
      customRoles?: RoleDefinition[];
      targetRoleId?: string;
      previousPermissions?: ModulePermissionsMap;
      targetPermissions?: ModulePermissionsMap;
      targetIsGlobalSuperAdmin?: boolean;
    };

    if (!targetRoleId || !targetPermissions || typeof targetPermissions !== 'object') {
      res.status(400).json({ allowed: false, reason: 'Perfil alvo e permissões são obrigatórios.' });
      return;
    }

    const result = evaluateServerRoleMutation({
      actorUid: authUser.uid,
      actorRoleId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      active,
      accountStatus,
      customRoles,
      targetRoleId,
      previousPermissions,
      targetPermissions,
      targetIsGlobalSuperAdmin,
    });
    res.status(result.statusCode).json({
      ...result,
      verifiedUid: authUser.uid,
      verifiedEmail: authUser.email,
      utcTimestamp: new Date().toISOString(),
    });
  });

  // Server-side User Access / Role Assignment Validation (Blocks Self-Escalation, Last-Admin Removal & Exceeding Privileges)
  app.post('/api/users/manage/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      actorRoleId,
      actorActive = true,
      actorAccountStatus,
      customRoles = [],
      targetUid,
      previousTargetRoleId,
      nextTargetRoleId,
      nextActive,
      nextArchived,
      nextAccountStatus,
      isDeleting,
      usersSnapshot,
    } = (req.body ?? {}) as {
      actorRoleId?: string;
      actorActive?: boolean;
      actorAccountStatus?: UserAccountStatus;
      customRoles?: RoleDefinition[];
      targetUid?: string;
      previousTargetRoleId?: string;
      nextTargetRoleId?: string;
      nextActive?: boolean;
      nextArchived?: boolean;
      nextAccountStatus?: UserAccountStatus;
      isDeleting?: boolean;
      usersSnapshot?: Pick<UserProfile, 'uid' | 'id' | 'role' | 'active' | 'accountStatus' | 'archived'>[];
    };

    if (!targetUid || !nextTargetRoleId) {
      res.status(400).json({ allowed: false, reason: 'Utilizador alvo e perfil são obrigatórios.' });
      return;
    }

    const result = evaluateServerUserAccessMutation({
      actorUid: authUser.uid,
      actorRoleId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      actorActive,
      actorAccountStatus,
      customRoles,
      targetUid,
      previousTargetRoleId,
      nextTargetRoleId,
      nextActive,
      nextArchived,
      nextAccountStatus,
      isDeleting,
      usersSnapshot,
    });
    res.status(result.statusCode).json({
      ...result,
      verifiedUid: authUser.uid,
      verifiedEmail: authUser.email,
      utcTimestamp: new Date().toISOString(),
    });
  });

  // Privileged Operation: Validate binding an existing confirmed Firebase Auth UID to an Admin/SuperAdmin account
  app.post('/api/admin/bind-uid', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      confirmedFirebaseUid,
      email,
      displayName,
      role = 'admin',
      actorRoleId,
      actorActive = true,
      adminLinkSecret,
    } = (req.body ?? {}) as {
      confirmedFirebaseUid?: string;
      email?: string;
      displayName?: string;
      role?: 'admin' | 'superadmin';
      actorRoleId?: string;
      actorActive?: boolean;
      adminLinkSecret?: string;
    };

    const cleanUid = String(confirmedFirebaseUid || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanUid || cleanUid.length < 16 || !/^[A-Za-z0-9_-]+$/.test(cleanUid)) {
      res.status(400).json({
        ok: false,
        error: 'UID Firebase inválido. Confirme o UID exato na Consola Firebase Authentication.',
      });
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ ok: false, error: 'E-mail associado ao UID é obrigatório.' });
      return;
    }
    if (role !== 'admin' && role !== 'superadmin') {
      res.status(400).json({ ok: false, error: 'Perfil administrativo inválido.' });
      return;
    }

    const envSecret = (process.env.ADMIN_LINK_SECRET || '').trim();
    let secretVerified = false;
    if (envSecret && typeof adminLinkSecret === 'string' && adminLinkSecret.trim()) {
      const a = Buffer.from(envSecret, 'utf8');
      const b = Buffer.from(adminLinkSecret.trim(), 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        secretVerified = true;
      }
    }

    const isAuthorizedAdmin =
      authUser.isBootstrappedSuperAdmin ||
      secretVerified ||
      (actorActive !== false && (actorRoleId === 'superadmin' || (actorRoleId === 'admin' && role === 'admin')));

    if (!isAuthorizedAdmin) {
      res.status(403).json({
        ok: false,
        error:
          'Operação privilegiada negada: apenas o Superadministrador, um Administrador autorizado ou uma credencial ADMIN_LINK_SECRET válida podem vincular UIDs administrativos.',
      });
      return;
    }

    if (role === 'superadmin' && !authUser.isBootstrappedSuperAdmin && !secretVerified && actorRoleId !== 'superadmin') {
      res.status(403).json({
        ok: false,
        error: 'Apenas o Superadministrador ou ADMIN_LINK_SECRET podem atribuir o perfil Superadministrador.',
      });
      return;
    }

    res.json({
      ok: true,
      confirmedFirebaseUid: cleanUid,
      email: cleanEmail,
      displayName: String(displayName || '').trim(),
      role,
      authorizedByUid: authUser.uid,
      authorizedByEmail: authUser.email,
      method: secretVerified ? 'server_secret' : authUser.isBootstrappedSuperAdmin ? 'bootstrapped_superadmin' : 'verified_admin',
      utcTimestamp: new Date().toISOString(),
    });
  });

  // Server-side System Audit Access & Export Authorization
  app.post('/api/audit/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      roleId,
      active = true,
      customRoles = [],
      operation = 'view',
    } = (req.body ?? {}) as {
      roleId?: string;
      active?: boolean;
      customRoles?: RoleDefinition[];
      operation?: 'view' | 'export' | 'update' | 'delete';
    };

    const result = evaluateServerAuditAccess({
      actorUid: authUser.uid,
      actorEmail: authUser.email,
      actorRoleId: roleId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      active,
      customRoles,
      operation,
    });
    res.status(result.statusCode).json({
      ...result,
      verifiedUid: authUser.uid,
      utcTimestamp: new Date().toISOString(),
    });
  });

  // Immutable Audit Protection: Block ANY edit or delete attempt via API, even for Admin / Superadmin
  const rejectAuditTampering = (req: Request, res: Response) => {
    const guard = evaluateServerAuditAccess({
      actorUid: req.authUser?.uid || 'unknown',
      operation: req.method === 'DELETE' ? 'delete' : 'update',
    });
    res.status(403).json({
      allowed: false,
      immutable: true,
      reason: guard.reason,
      utcTimestamp: new Date().toISOString(),
    });
  };
  app.put('/api/audit/:id', requireAuth, rejectAuditTampering);
  app.patch('/api/audit/:id', requireAuth, rejectAuditTampering);
  app.delete('/api/audit/:id', requireAuth, rejectAuditTampering);

  // RFC 6238 2FA Setup
  app.post('/api/auth/2fa/setup', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const secret = base32Encode(crypto.randomBytes(20));
    const issuer = 'SAF Rent a Car ERP';
    const accountLabel = encodeURIComponent(authUser.email || authUser.uid);
    const otpauthUrl = `otpauth://totp/${encodeURIComponent(issuer)}:${accountLabel}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
    const backupCodes = generateBackupCodes(6);

    res.json({
      secret,
      otpauthUrl,
      backupCodes,
      issuer,
      account: authUser.email || authUser.uid,
    });
  });

  // RFC 6238 2FA Verification
  app.post('/api/auth/2fa/verify', requireAuth, (req, res) => {
    const { secret, code, backupCodes = [] } = (req.body ?? {}) as {
      secret?: string;
      code?: string;
      backupCodes?: string[];
    };

    if (!secret || typeof secret !== 'string' || !code || typeof code !== 'string') {
      res.status(400).json({ valid: false, error: 'Código ou chave 2FA inválidos.' });
      return;
    }

    const trimmedCode = code.trim().toUpperCase();
    if (verifyTotpToken(secret, trimmedCode)) {
      res.json({ valid: true, method: 'totp' });
      return;
    }

    if (Array.isArray(backupCodes)) {
      for (const candidate of backupCodes) {
        if (typeof candidate === 'string' && timingSafeStringEqual(candidate.toUpperCase(), trimmedCode)) {
          res.json({ valid: true, method: 'backup_code', usedBackupCode: candidate });
          return;
        }
      }
    }

    res.status(400).json({ valid: false, error: 'Código 2FA inválido ou expirado.' });
  });

  // Authenticated & RBAC-Protected Financial Forecast
  app.post('/api/analytics/forecast', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      currentBankBalance = 0,
      contracts = [],
      transactions = [],
      roleId,
      customRoles = [],
    } = (req.body ?? {}) as {
      currentBankBalance?: number;
      contracts?: ForecastContractInput[];
      transactions?: ForecastTransactionInput[];
      roleId?: string;
      customRoles?: RoleDefinition[];
    };

    const roleDef = resolveRole(
      authUser.isBootstrappedSuperAdmin ? 'superadmin' : roleId || 'employee',
      Array.isArray(customRoles) ? customRoles : []
    );
    const canViewFinancials = hasModulePermission(
      roleDef,
      'dashboard',
      'view_financials',
      authUser.isBootstrappedSuperAdmin
    );
    if (!canViewFinancials) {
      res.status(403).json({
        error: 'Sem permissão para consultar previsões financeiras.',
      });
      return;
    }

    if (!Array.isArray(contracts) || !Array.isArray(transactions)) {
      res.status(400).json({ error: 'Invalid contracts or transactions payload' });
      return;
    }

    const numericBalance = Number(currentBankBalance) || 0;
    const horizons = [30, 60, 90].map((days) =>
      computeHorizonProjection(days, numericBalance, contracts, transactions)
    );

    res.json({
      generatedAt: new Date().toISOString(),
      currentBankBalance: numericBalance,
      horizons,
    });
  });

  // ==================== OCR DOCUMENT EXTRACTION (SERVER-SIDE GEMINI VISION) ====================
  const ALLOWED_OCR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const ALLOWED_DOC_KINDS = new Set(['id_document', 'driving_license', 'tvde_certificate', 'criminal_record', 'general']);

  app.post('/api/ocr/extract', requireAuth, async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Serviço OCR indisponível: GEMINI_API_KEY não configurada no servidor.',
      });
      return;
    }

    const {
      documentKind = 'general',
      mimeType,
      imageBase64,
      backMimeType,
      backImageBase64,
    } = (req.body ?? {}) as {
      documentKind?: string;
      mimeType?: string;
      imageBase64?: string;
      backMimeType?: string;
      backImageBase64?: string;
    };

    if (!ALLOWED_DOC_KINDS.has(documentKind)) {
      res.status(400).json({ error: 'Tipo de documento inválido para leitura OCR.' });
      return;
    }
    if (!mimeType || !ALLOWED_OCR_MIMES.has(mimeType) || !imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Imagem inválida. Envie um ficheiro JPG, PNG ou WebP.' });
      return;
    }
    if (imageBase64.length > 6_000_000 || (backImageBase64 && backImageBase64.length > 6_000_000)) {
      res.status(413).json({ error: 'Imagem demasiado grande para processamento OCR.' });
      return;
    }
    if (backImageBase64 && (!backMimeType || !ALLOWED_OCR_MIMES.has(backMimeType))) {
      res.status(400).json({ error: 'Formato inválido na imagem do verso.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const promptByKind: Record<string, string> = {
        id_document:
          'Extrai todos os dados legíveis deste documento de identificação (Cartão de Cidadão, BI, Passaporte, Título de Residência ou RG). Devolve datas estritamente no formato YYYY-MM-DD. Deixa strings vazias para campos não visíveis. Nunca inventes dados.',
        driving_license:
          'Extrai todos os dados legíveis desta Carta de Condução / CNH (nome completo, número da carta, país emissor, categorias, data de emissão, data de validade, restrições/códigos, data de nascimento). Devolve datas no formato YYYY-MM-DD. Nunca inventes dados.',
        tvde_certificate:
          'Extrai todos os dados legíveis deste Certificado de Motorista TVDE (IMT Portugal): nome completo, número do certificado TVDE, data de emissão, data de validade, NIF se presente. Datas em YYYY-MM-DD. Nunca inventes dados.',
        criminal_record:
          'Extrai os dados legíveis deste Certificado de Registo Criminal: nome completo, código de acesso/referência, data de emissão, NIF/documento se presente. Datas em YYYY-MM-DD. Nunca inventes dados.',
        general:
          'Extrai todos os campos de identificação pessoal, fiscal, morada, carta de condução ou certificado TVDE visíveis nas imagens. Datas em YYYY-MM-DD. Nunca inventes dados.',
      };

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
        { inlineData: { mimeType, data: imageBase64 } },
      ];
      if (backImageBase64 && backMimeType) {
        parts.push({ inlineData: { mimeType: backMimeType, data: backImageBase64 } });
      }
      parts.push({ text: promptByKind[documentKind] || promptByKind.general });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              fullName: { type: Type.STRING },
              taxId: { type: Type.STRING },
              cpfCnpj: { type: Type.STRING },
              nationality: { type: Type.STRING },
              birthDate: { type: Type.STRING },
              address: { type: Type.STRING },
              postalCode: { type: Type.STRING },
              idDocType: { type: Type.STRING },
              idDocNumber: { type: Type.STRING },
              idIssuingCountry: { type: Type.STRING },
              idIssueDate: { type: Type.STRING },
              idExpiryDate: { type: Type.STRING },
              licenseNumber: { type: Type.STRING },
              licenseIssuingCountry: { type: Type.STRING },
              licenseCategories: { type: Type.STRING },
              licenseIssueDate: { type: Type.STRING },
              licenseExpiryDate: { type: Type.STRING },
              licenseRestrictions: { type: Type.STRING },
              tvdeCertificateNumber: { type: Type.STRING },
              tvdeCertificateExpiry: { type: Type.STRING },
              criminalRecordRef: { type: Type.STRING },
              criminalRecordIssueDate: { type: Type.STRING },
            },
          },
        },
      });

      const rawText = response.text || '{}';
      const extracted = JSON.parse(rawText) as Record<string, string>;
      res.json({
        ok: true,
        documentKind,
        extracted,
      });
    } catch (err) {
      res.status(502).json({
        error: 'Não foi possível concluir a leitura OCR do documento.',
        detail: err instanceof Error ? err.message : 'Upstream OCR error',
      });
    }
  });

  // ==================== AUTHORIZED EXTERNAL SERVICES LOOKUP (SSRF-HARDENED) ====================
  app.post('/api/lookup/authorized', requireAuth, async (req, res) => {
    const { type, query: rawQuery } = (req.body ?? {}) as {
      type?: 'br_cnpj' | 'br_cep' | 'pt_cp';
      query?: string;
    };

    if (!type || !rawQuery || typeof rawQuery !== 'string') {
      res.status(400).json({ error: 'Tipo de consulta ou código em falta.' });
      return;
    }

    try {
      if (type === 'br_cnpj') {
        const digits = rawQuery.replace(/\D/g, '');
        if (!/^\d{14}$/.test(digits)) {
          res.status(400).json({ error: 'CNPJ inválido. Introduza exatamente 14 dígitos.' });
          return;
        }
        const resp = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`, {
          signal: AbortSignal.timeout(6000),
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) {
          res.status(resp.status === 404 ? 404 : 502).json({
            error: resp.status === 404 ? 'CNPJ não encontrado na Receita Federal / BrasilAPI.' : 'Serviço BrasilAPI temporariamente indisponível.',
          });
          return;
        }
        const d = (await resp.json()) as Record<string, unknown>;
        const street = [d.descricao_tipo_de_logradouro, d.logradouro, d.numero, d.complemento, d.bairro]
          .filter((x) => typeof x === 'string' && x.trim())
          .join(', ');
        res.json({
          ok: true,
          source: 'BrasilAPI / Receita Federal',
          data: {
            name: String(d.razao_social || d.nome_fantasia || ''),
            companyLabel: String(d.nome_fantasia || d.razao_social || ''),
            address: [street, d.municipio, d.uf].filter(Boolean).join(' — '),
            postalCode: String(d.cep || ''),
            phone: String(d.ddd_telefone_1 || ''),
            email: String(d.email || ''),
            profession: String(d.cnae_fiscal_descricao || ''),
          },
        });
        return;
      }

      if (type === 'br_cep') {
        const digits = rawQuery.replace(/\D/g, '');
        if (!/^\d{8}$/.test(digits)) {
          res.status(400).json({ error: 'CEP inválido. Introduza exatamente 8 dígitos.' });
          return;
        }
        const resp = await fetch(`https://brasilapi.com.br/api/cep/v2/${digits}`, {
          signal: AbortSignal.timeout(6000),
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) {
          res.status(resp.status === 404 ? 404 : 502).json({
            error: resp.status === 404 ? 'CEP não encontrado.' : 'Serviço de consulta CEP indisponível.',
          });
          return;
        }
        const d = (await resp.json()) as Record<string, unknown>;
        const address = [d.street, d.neighborhood, d.city, d.state].filter(Boolean).join(', ');
        res.json({
          ok: true,
          source: 'BrasilAPI / Correios',
          data: {
            address,
            postalCode: `${digits.slice(0, 5)}-${digits.slice(5)}`,
          },
        });
        return;
      }

      if (type === 'pt_cp') {
        const digits = rawQuery.replace(/\D/g, '');
        if (!/^\d{7}$/.test(digits)) {
          res.status(400).json({ error: 'Código postal português inválido (formato XXXX-XXX).' });
          return;
        }
        const formatted = `${digits.slice(0, 4)}-${digits.slice(4)}`;
        const resp = await fetch(`https://json.geoapi.pt/cp/${formatted}`, {
          signal: AbortSignal.timeout(6000),
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) {
          res.status(resp.status === 404 ? 404 : 502).json({
            error: resp.status === 404 ? 'Código postal não encontrado na base oficial PT.' : 'Serviço GeoAPI.pt temporariamente indisponível.',
          });
          return;
        }
        const d = (await resp.json()) as Record<string, unknown>;
        const ruas = Array.isArray(d.partes) && d.partes.length > 0
          ? String((d.partes[0] as Record<string, unknown>)?.Arteria || '')
          : '';
        const address = [ruas, d.Localidade, d.Concelho, d.Distrito].filter(Boolean).join(', ');
        res.json({
          ok: true,
          source: 'GeoAPI.pt / CTT',
          data: {
            address,
            postalCode: formatted,
          },
        });
        return;
      }

      res.status(400).json({ error: 'Serviço de consulta não suportado.' });
    } catch (err) {
      res.status(502).json({
        error: 'Falha ao consultar serviço autorizado.',
        detail: err instanceof Error ? err.message : 'Lookup timeout or network error',
      });
    }
  });

  // ==================== VEHICLE INTEGRATIONS & AUTHORIZED LOOKUPS (SECTION 07) ====================
  app.get('/api/vehicles/integrations/status', requireAuth, async (req, res) => {
    const companyId = sanitizeVaultIdSegment(String(req.query.companyId || 'default'), 'default');
    const canReadVault = await verifyCallerIsServerAdmin(req);
    if (canReadVault) {
      await loadVaultDocsFromFirestore(req.authToken);
    }
    const hasVaultFor = (platformKey: string) => {
      const doc =
        integrationVaultCache.get(buildVaultDocId(companyId, platformKey)) ||
        integrationVaultCache.get(buildVaultDocId('default', platformKey));
      return Boolean(doc && doc.baseUrl && (doc.hasApiKey || doc.hasPassword || doc.hasClientSecret));
    };

    res.json({
      connectors: [
        {
          id: 'vin_nhtsa',
          name: 'Consulta por VIN (vPIC / NHTSA)',
          configured: true,
          mode: 'live_public',
          description: 'Descodificação oficial de VIN/Chassis (Marca, Modelo, Ano, Cilindrada, Combustível, Caixa).',
        },
        {
          id: 'pt_plate',
          name: 'Consulta por Matrícula (Autorizada)',
          configured:
            hasVaultFor('vehicle_lookup') ||
            Boolean(process.env.PLATE_LOOKUP_API_KEY && process.env.PLATE_LOOKUP_API_URL) ||
            Boolean(process.env.VEHICLE_LOOKUP_API_KEY && process.env.VEHICLE_LOOKUP_API_URL),
          mode: 'authorized_partner',
          requiredEnv: ['PLATE_LOOKUP_API_URL', 'PLATE_LOOKUP_API_KEY'],
          description: 'Consulta técnica por matrícula através de parceiro oficial autorizado.',
        },
        {
          id: 'cartrack',
          name: 'Cartrack (Telemetria & GPS)',
          configured:
            hasVaultFor('cartrack') ||
            Boolean(process.env.CARTRACK_API_KEY && process.env.CARTRACK_API_URL) ||
            Boolean(process.env.CARTRACK_USERNAME && (process.env.CARTRACK_PASSWORD || process.env.CARTRACK_API_KEY)),
          mode: 'authorized_partner',
          requiredEnv: ['CARTRACK_API_URL', 'CARTRACK_API_KEY'],
          description: 'Sincronização de localização GPS, quilometragem e alertas Cartrack.',
        },
        {
          id: 'drive360',
          name: 'Drive360 (Gestão & Telemetria)',
          configured:
            hasVaultFor('drive360') ||
            Boolean(process.env.DRIVE360_API_KEY && process.env.DRIVE360_API_URL),
          mode: 'authorized_partner',
          requiredEnv: ['DRIVE360_API_URL', 'DRIVE360_API_KEY'],
          description: 'Integração operacional e dados técnicos via API autorizada Drive360.',
        },
        {
          id: 'tecdoc',
          name: 'TecDoc (Catálogo Técnico & Peças)',
          configured: Boolean(process.env.TECDOC_API_KEY && process.env.TECDOC_API_URL),
          mode: 'authorized_partner',
          requiredEnv: ['TECDOC_API_URL', 'TECDOC_API_KEY'],
          description: 'Identificação técnica K-Type, planos de revisão e peças compatíveis TecDoc.',
        },
      ],
    });
  });

  app.post('/api/vehicles/lookup', requireAuth, async (req, res) => {
    const { provider, query: rawQuery } = (req.body ?? {}) as {
      provider?: 'vin_nhtsa' | 'pt_plate' | 'cartrack' | 'drive360' | 'tecdoc';
      query?: string;
    };

    if (!provider || !rawQuery || typeof rawQuery !== 'string') {
      res.status(400).json({ error: 'Fornecedor ou código de pesquisa (VIN/Matrícula) em falta.' });
      return;
    }

    const cleaned = rawQuery.trim().toUpperCase();

    try {
      if (provider === 'vin_nhtsa') {
        const vin = cleaned.replace(/[^A-Z0-9]/g, '');
        if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) {
          res.status(400).json({
            error: 'VIN inválido. Introduza exatamente 17 caracteres alfanuméricos (sem I, O ou Q).',
          });
          return;
        }
        const resp = await fetch(
          `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`,
          {
            signal: AbortSignal.timeout(7000),
            headers: { Accept: 'application/json' },
          }
        );
        if (!resp.ok) {
          res.status(502).json({ error: 'Serviço oficial vPIC/NHTSA temporariamente indisponível.' });
          return;
        }
        const json = (await resp.json()) as { Results?: Record<string, string>[] };
        const row = json.Results?.[0];
        if (!row || (!row.Make && !row.Model)) {
          res.status(404).json({ error: 'VIN não identificado na base internacional vPIC.' });
          return;
        }
        const fuelRaw = `${row.FuelTypePrimary || ''} ${row.ElectrificationLevel || ''}`.toLowerCase();
        let fuelType: 'diesel' | 'petrol' | 'hybrid' | 'electric' | 'lpg' = 'petrol';
        if (fuelRaw.includes('diesel')) fuelType = 'diesel';
        else if (fuelRaw.includes('hybrid') || fuelRaw.includes('phev')) fuelType = 'hybrid';
        else if (fuelRaw.includes('electric') || fuelRaw.includes('bev')) fuelType = 'electric';
        else if (fuelRaw.includes('lpg') || fuelRaw.includes('propane')) fuelType = 'lpg';

        const transRaw = (row.TransmissionStyle || '').toLowerCase();
        const transmission = transRaw.includes('auto')
          ? 'automatic'
          : transRaw.includes('dual') || transRaw.includes('semi')
            ? 'semi_automatic'
            : 'manual';

        const yearNum = Number(row.ModelYear);
        const powerNum = Number(row.EngineHP);
        const seatsNum = Number(row.Seats);
        const ccRaw = row.DisplacementCC ? `${Math.round(Number(row.DisplacementCC))} cc` : '';

        res.json({
          ok: true,
          source: 'NHTSA vPIC (VIN Oficial)',
          data: {
            vin,
            brand: row.Make || '',
            model: row.Model || '',
            version: [row.Trim, row.Series, row.BodyClass].filter(Boolean).join(' · ').slice(0, 80),
            year: Number.isFinite(yearNum) && yearNum >= 1950 ? yearNum : undefined,
            fuelType,
            engineDisplacement: ccRaw,
            powerHp: Number.isFinite(powerNum) && powerNum > 0 ? Math.round(powerNum) : undefined,
            transmission,
            seats: Number.isFinite(seatsNum) && seatsNum > 0 ? seatsNum : undefined,
            category: row.BodyClass || '',
          },
        });
        return;
      }

      const partnerMap: Record<
        string,
        { label: string; urlEnv: string; keyEnv: string; vaultPlatform?: string }
      > = {
        pt_plate: {
          label: 'Consulta por Matrícula',
          urlEnv: 'PLATE_LOOKUP_API_URL',
          keyEnv: 'PLATE_LOOKUP_API_KEY',
          vaultPlatform: 'vehicle_lookup',
        },
        cartrack: {
          label: 'Cartrack',
          urlEnv: 'CARTRACK_API_URL',
          keyEnv: 'CARTRACK_API_KEY',
          vaultPlatform: 'cartrack',
        },
        drive360: {
          label: 'Drive360',
          urlEnv: 'DRIVE360_API_URL',
          keyEnv: 'DRIVE360_API_KEY',
          vaultPlatform: 'drive360',
        },
        tecdoc: { label: 'TecDoc', urlEnv: 'TECDOC_API_URL', keyEnv: 'TECDOC_API_KEY' },
      };

      const cfg = partnerMap[provider];
      if (!cfg) {
        res.status(400).json({ error: 'Conector de viaturas não reconhecido.' });
        return;
      }

      const rawCompanyId = (req.body as { companyId?: string })?.companyId || 'default';
      const rawFallbacks = Array.isArray((req.body as { fallbackCompanyIds?: unknown })?.fallbackCompanyIds)
        ? ((req.body as { fallbackCompanyIds?: unknown[] }).fallbackCompanyIds || [])
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 12)
        : [];
      const companyCandidates = Array.from(
        new Set([
          sanitizeVaultIdSegment(rawCompanyId, 'default'),
          ...rawFallbacks.map((id) => sanitizeVaultIdSegment(id, 'default')),
          'default',
        ])
      );
      let resolvedBaseUrl = process.env[cfg.urlEnv]?.trim() || '';
      let resolvedHeaders: Record<string, string> = { Accept: 'application/json' };
      let resolvedVaultCompanyId: string | undefined;
      const envApiKey = process.env[cfg.keyEnv]?.trim();
      if (envApiKey) {
        resolvedHeaders.Authorization = `Bearer ${envApiKey}`;
      }

      if (cfg.vaultPlatform) {
        for (const candidateCompanyId of companyCandidates) {
          const vaultDoc = await getVaultDocForPlatform(cfg.vaultPlatform, candidateCompanyId, req.authToken);
          if (vaultDoc && vaultDoc.baseUrl && (vaultDoc.hasApiKey || vaultDoc.hasPassword || vaultDoc.hasClientSecret)) {
            try {
              const decrypted = decryptSecretPayload(vaultDoc, VAULT_MASTER_KEY);
              const hdrs = await buildOutboundAuthHeaders({
                authType: vaultDoc.authType,
                secrets: decrypted,
                validateHttpsUrl: isSafePublicHttpsUrl,
              });
              if (hdrs.ok) {
                resolvedBaseUrl = vaultDoc.baseUrl;
                resolvedHeaders = hdrs.headers;
                resolvedVaultCompanyId = candidateCompanyId;
                break;
              }
            } catch {
              // try next company candidate
            }
          }
        }
      }

      if (!resolvedBaseUrl || (!resolvedHeaders.Authorization && !Object.keys(resolvedHeaders).some((k) => k.toLowerCase().includes('key')))) {
        res.status(501).json({
          error: `Integração ${cfg.label} pronta mas ainda não credenciada. Guarde as chaves em Integrações → Conectores Oficiais ou configure ${cfg.urlEnv} e ${cfg.keyEnv}.`,
          missingEnv: [cfg.urlEnv, cfg.keyEnv],
        });
        return;
      }

      const parsedBase = isSafePublicHttpsUrl(resolvedBaseUrl);
      if (!parsedBase) {
        res.status(500).json({ error: `URL de integração inválido para ${cfg.label} (apenas HTTPS público permitido).` });
        return;
      }

      if (provider === 'cartrack') {
        const candidates = buildCartrackCandidateUrls(parsedBase);
        const queryNorm = cleaned.replace(/[^A-Z0-9]/g, '');
        let lastStatus = 502;
        let matchedRecord: Record<string, unknown> | null = null;

        for (const baseCandidate of candidates) {
          const urlsToTry: string[] = [];
          const withFilter = new URL(baseCandidate.toString());
          withFilter.searchParams.set('filter[registration]', cleaned);
          urlsToTry.push(withFilter.toString());
          if (queryNorm && queryNorm !== cleaned) {
            const withNormFilter = new URL(baseCandidate.toString());
            withNormFilter.searchParams.set('filter[registration]', queryNorm);
            urlsToTry.push(withNormFilter.toString());
          }
          urlsToTry.push(baseCandidate.toString());

          for (const urlStr of urlsToTry) {
            try {
              const r = await fetch(urlStr, {
                signal: AbortSignal.timeout(7000),
                headers: resolvedHeaders,
              });
              lastStatus = r.status;
              if (!r.ok) continue;
              const payload = (await r.json()) as Record<string, unknown>;
              const list = Array.isArray(payload)
                ? payload
                : Array.isArray(payload.data)
                  ? payload.data
                  : Array.isArray(payload.vehicles)
                    ? payload.vehicles
                    : payload && typeof payload === 'object' && ('registration' in payload || 'vehicle_id' in payload)
                      ? [payload]
                      : [];
              const found = (list as Array<Record<string, unknown>>).find((item) => {
                const reg = String(item.registration || item.plate || item.license_plate || '')
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '');
                const cid = String(item.vehicle_id || item.id || '').toUpperCase();
                const vinVal = String(item.chassis_number || item.vin || '').toUpperCase();
                return (
                  (reg && reg === queryNorm) ||
                  (cid && cid === cleaned) ||
                  (vinVal && vinVal === queryNorm)
                );
              });
              if (found) {
                matchedRecord = found;
                break;
              }
            } catch {
              // try next candidate
            }
          }
          if (matchedRecord) break;
        }

        if (!matchedRecord) {
          res.status(lastStatus === 200 ? 404 : lastStatus === 404 ? 404 : 502).json({
            error:
              lastStatus === 200
                ? `Viatura "${cleaned}" não encontrada na frota Cartrack configurada.`
                : `O serviço autorizado Cartrack devolveu erro HTTP ${lastStatus}. Verifique as credenciais em Central de Integrações.`,
          });
          return;
        }

        const telemetryObj =
          matchedRecord.telemetry && typeof matchedRecord.telemetry === 'object'
            ? (matchedRecord.telemetry as Record<string, unknown>)
            : null;
        const posObj =
          matchedRecord.position && typeof matchedRecord.position === 'object'
            ? (matchedRecord.position as Record<string, unknown>)
            : null;
        const rawOdo = Number(
          matchedRecord.odometer ??
            matchedRecord.odometer_km ??
            matchedRecord.mileage ??
            matchedRecord.current_odometer ??
            matchedRecord.last_odometer ??
            matchedRecord.total_distance ??
            telemetryObj?.odometer ??
            posObj?.odometer ??
            0
        );
        const odometerKm =
          Number.isFinite(rawOdo) && rawOdo > 0
            ? rawOdo > 1_000_000
              ? Math.round(rawOdo / 1000)
              : Math.round(rawOdo)
            : undefined;
        const yearVal = Number(matchedRecord.year || matchedRecord.model_year || 0);
        const locObj =
          matchedRecord.location && typeof matchedRecord.location === 'object'
            ? (matchedRecord.location as Record<string, unknown>)
            : null;
        const readingAt = String(
          matchedRecord.event_ts ||
            matchedRecord.updated_at ||
            matchedRecord.timestamp ||
            locObj?.updated ||
            posObj?.timestamp ||
            ''
        ).trim();

        res.json({
          ok: true,
          source: 'Cartrack (Telemetria & GPS)',
          data: {
            plate: String(matchedRecord.registration || matchedRecord.plate || cleaned).toUpperCase(),
            brand: String(matchedRecord.make || matchedRecord.manufacturer || matchedRecord.brand || '').trim(),
            model: String(matchedRecord.model || matchedRecord.vehicle_model || '').trim(),
            version: String(matchedRecord.description || matchedRecord.variant || '').trim(),
            year: Number.isFinite(yearVal) && yearVal >= 1950 && yearVal <= 2035 ? yearVal : undefined,
            vin: String(matchedRecord.chassis_number || matchedRecord.vin || '').trim().toUpperCase(),
            color: String(matchedRecord.colour || matchedRecord.color || '').trim(),
            odometerKm,
            readingAt: readingAt || undefined,
            sourceCompanyId: resolvedVaultCompanyId,
            cartrackId: String(matchedRecord.vehicle_id || matchedRecord.id || '').trim() || undefined,
            gpsAddress: String(
              locObj?.position_description ||
                locObj?.address ||
                matchedRecord.position_description ||
                ''
            ).trim(),
          },
        });
        return;
      }

      const targetUrl = new URL(parsedBase.toString());
      targetUrl.searchParams.set('query', cleaned);

      const partnerResp = await fetch(targetUrl.toString(), {
        signal: AbortSignal.timeout(7000),
        headers: resolvedHeaders,
      });

      if (!partnerResp.ok) {
        res.status(partnerResp.status === 404 ? 404 : 502).json({
          error: `O serviço autorizado ${cfg.label} devolveu erro HTTP ${partnerResp.status}.`,
        });
        return;
      }
      const partnerData = (await partnerResp.json()) as Record<string, unknown>;
      res.json({
        ok: true,
        source: cfg.label,
        data: partnerData,
      });
    } catch (err) {
      res.status(502).json({
        error: 'Falha ao consultar serviço externo de viaturas.',
        detail: err instanceof Error ? err.message : 'Vehicle lookup error',
      });
    }
  });

  // ==================== INSPECTION ATTACHMENTS RBAC & RESUMABLE MEDIA VAULT ====================
  const INSPECTION_MEDIA_DIR = path.resolve(__dirname, 'data', 'inspection-media');
  const INSPECTION_CHUNKS_DIR = path.resolve(INSPECTION_MEDIA_DIR, 'chunks');
  const SAFE_MEDIA_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
  const ALLOWED_INSPECTION_MEDIA_MIMES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-matroska',
    'application/pdf',
  ]);

  const ensureMediaDirs = () => {
    fs.mkdirSync(INSPECTION_MEDIA_DIR, { recursive: true });
    fs.mkdirSync(INSPECTION_CHUNKS_DIR, { recursive: true });
  };

  const resolveConfinedPath = (baseDir: string, fileName: string): string | null => {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(resolvedBase, fileName);
    if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
    return resolvedTarget;
  };

  app.post('/api/inspections/attachments/authorize', requireAuth, (req, res) => {
    const user = req.authUser!;
    const {
      action = 'view',
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: InspectionAttachmentAction;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    const allowedActions: InspectionAttachmentAction[] = ['view', 'add', 'export', 'approve_charges'];
    if (!allowedActions.includes(action)) {
      res.status(400).json({ error: 'Ação de vistoria inválida.' });
      return;
    }

    const decision = evaluateInspectionServerPermission({
      uid: user.uid,
      email: user.email,
      isBootstrappedSuperAdmin: user.isBootstrappedSuperAdmin,
      roleId,
      customRoles: Array.isArray(customRoles) ? customRoles : [],
      active,
      action,
      enforceRoleForTest,
    });
    res.status(decision.status).json(decision);
  });

  app.get('/api/inspections/media/upload-status/:uploadId', requireAuth, (req, res) => {
    const uploadId = String(req.params.uploadId || '');
    if (!SAFE_MEDIA_ID_RE.test(uploadId)) {
      res.status(400).json({ error: 'Identificador de envio inválido.' });
      return;
    }
    ensureMediaDirs();
    const uploadDir = resolveConfinedPath(INSPECTION_CHUNKS_DIR, uploadId);
    if (!uploadDir || !fs.existsSync(uploadDir)) {
      res.json({ uploadId, uploadedChunks: [] });
      return;
    }
    const entries = fs.readdirSync(uploadDir);
    const uploadedChunks = entries
      .map((f) => /^chunk_(\d+)\.bin$/.exec(f))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
    res.json({ uploadId, uploadedChunks });
  });

  app.post('/api/inspections/media/upload', requireAuth, (req, res) => {
    const user = req.authUser!;
    const {
      uploadId = '',
      chunkIndex = 0,
      totalChunks = 1,
      chunkBase64 = '',
      mimeType = '',
      fileName = 'anexo.bin',
      inspectionId = '',
      zone = 'walkaround_video',
      kind = 'video',
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      uploadId?: string;
      chunkIndex?: number;
      totalChunks?: number;
      chunkBase64?: string;
      mimeType?: string;
      fileName?: string;
      inspectionId?: string;
      zone?: string;
      kind?: 'photo' | 'video';
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    const authDecision = evaluateInspectionServerPermission({
      uid: user.uid,
      email: user.email,
      isBootstrappedSuperAdmin: user.isBootstrappedSuperAdmin,
      roleId,
      customRoles: Array.isArray(customRoles) ? customRoles : [],
      active,
      action: 'add',
      enforceRoleForTest,
    });
    if (!authDecision.allowed) {
      res.status(403).json(authDecision);
      return;
    }

    if (!SAFE_MEDIA_ID_RE.test(uploadId)) {
      res.status(400).json({ error: 'Identificador de envio inválido.' });
      return;
    }
    if (!ALLOWED_INSPECTION_MEDIA_MIMES.has(String(mimeType).toLowerCase())) {
      res.status(400).json({ error: 'Tipo de ficheiro não permitido para anexos de vistoria.' });
      return;
    }
    const idx = Number(chunkIndex);
    const total = Number(totalChunks);
    if (!Number.isInteger(idx) || !Number.isInteger(total) || idx < 0 || total < 1 || total > 120 || idx >= total) {
      res.status(400).json({ error: 'Parâmetros de bloco de envio inválidos.' });
      return;
    }
    if (typeof chunkBase64 !== 'string' || chunkBase64.length === 0 || chunkBase64.length > 2_000_000) {
      res.status(400).json({ error: 'Bloco de ficheiro inválido ou acima do limite permitido.' });
      return;
    }

    try {
      ensureMediaDirs();
      const uploadDir = resolveConfinedPath(INSPECTION_CHUNKS_DIR, uploadId);
      if (!uploadDir) {
        res.status(400).json({ error: 'Caminho de envio inválido.' });
        return;
      }
      fs.mkdirSync(uploadDir, { recursive: true });
      const chunkFile = resolveConfinedPath(uploadDir, `chunk_${idx}.bin`);
      if (!chunkFile) {
        res.status(400).json({ error: 'Bloco inválido.' });
        return;
      }
      const chunkBuf = Buffer.from(chunkBase64, 'base64');
      fs.writeFileSync(chunkFile, chunkBuf);

      const presentChunks: number[] = [];
      for (let i = 0; i < total; i += 1) {
        const p = resolveConfinedPath(uploadDir, `chunk_${i}.bin`);
        if (p && fs.existsSync(p)) presentChunks.push(i);
      }

      if (presentChunks.length < total) {
        res.json({
          ok: true,
          completed: false,
          uploadId,
          uploadedChunks: presentChunks.length,
          totalChunks: total,
        });
        return;
      }

      // Assemble complete media file into confined vault
      const mediaKey = `med_${uploadId}`;
      const finalBinPath = resolveConfinedPath(INSPECTION_MEDIA_DIR, `${mediaKey}.bin`);
      const finalMetaPath = resolveConfinedPath(INSPECTION_MEDIA_DIR, `${mediaKey}.meta.json`);
      if (!finalBinPath || !finalMetaPath) {
        res.status(400).json({ error: 'Destino de armazenamento inválido.' });
        return;
      }

      const buffers: Buffer[] = [];
      for (let i = 0; i < total; i += 1) {
        const p = resolveConfinedPath(uploadDir, `chunk_${i}.bin`);
        if (!p) throw new Error('Bloco em falta na montagem.');
        buffers.push(fs.readFileSync(p));
      }
      const fullBuffer = Buffer.concat(buffers);
      const checksum = crypto.createHash('sha256').update(fullBuffer).digest('hex');
      fs.writeFileSync(finalBinPath, fullBuffer);
      fs.writeFileSync(
        finalMetaPath,
        JSON.stringify({
          mediaKey,
          uploadId,
          inspectionId: String(inspectionId).slice(0, 128),
          zone: String(zone).slice(0, 40),
          kind,
          fileName: String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120),
          mimeType: String(mimeType).toLowerCase(),
          sizeBytes: fullBuffer.byteLength,
          checksum,
          ownerUid: user.uid,
          uploadedAt: new Date().toISOString(),
        })
      );
      fs.rmSync(uploadDir, { recursive: true, force: true });

      res.json({
        ok: true,
        completed: true,
        mediaKey,
        sizeBytes: fullBuffer.byteLength,
        checksum,
        url: `/api/inspections/media/${mediaKey}`,
      });
    } catch (err) {
      res.status(500).json({
        error: 'Falha ao guardar bloco de anexo de vistoria.',
        detail: err instanceof Error ? err.message : 'Upload error',
      });
    }
  });

  app.get('/api/inspections/media/:mediaKey', requireAuth, (req, res) => {
    const user = req.authUser!;
    const mediaKey = String(req.params.mediaKey || '');
    const roleId = String(req.headers['x-erp-role'] || req.query.roleId || 'employee');
    const activeHeader = String(req.headers['x-erp-active'] ?? req.query.active ?? 'true').toLowerCase();
    const isActive = activeHeader !== 'false' && activeHeader !== '0';
    const accountStatus = (req.headers['x-erp-account-status'] || req.query.accountStatus || undefined) as
      | UserAccountStatus
      | undefined;
    const companyId = String(req.headers['x-erp-company-id'] || req.query.companyId || '') || undefined;
    const allowedCompaniesRaw = String(req.headers['x-erp-allowed-companies'] || '').trim();
    const allowedCompanyIds = allowedCompaniesRaw ? allowedCompaniesRaw.split(',').filter(Boolean) : undefined;
    const action: InspectionAttachmentAction =
      String(req.query.download || '') === '1' ? 'export' : 'view';

    const privateAccess = evaluatePrivateFileAccess({
      actorUid: user.uid,
      actorEmail: user.email,
      roleId,
      isBootstrappedSuperAdmin: user.isBootstrappedSuperAdmin,
      active: isActive,
      accountStatus,
      companyId,
      allowedCompanyIds,
      moduleId: 'inspections',
      linkedClientId: String(req.headers['x-erp-linked-client-id'] || '') || undefined,
      linkedDriverId: String(req.headers['x-erp-linked-driver-id'] || '') || undefined,
      resourceOwnerClientId: String(req.query.ownerClientId || '') || undefined,
      resourceOwnerDriverId: String(req.query.ownerDriverId || '') || undefined,
    });
    if (!privateAccess.allowed) {
      res.status(403).json(privateAccess);
      return;
    }

    const authDecision = evaluateInspectionServerPermission({
      uid: user.uid,
      email: user.email,
      isBootstrappedSuperAdmin: user.isBootstrappedSuperAdmin,
      roleId,
      active: isActive,
      action,
    });
    if (!authDecision.allowed) {
      res.status(403).json(authDecision);
      return;
    }

    if (!SAFE_MEDIA_ID_RE.test(mediaKey)) {
      res.status(400).json({ error: 'Referência de anexo inválida.' });
      return;
    }
    ensureMediaDirs();
    const binPath = resolveConfinedPath(INSPECTION_MEDIA_DIR, `${mediaKey}.bin`);
    const metaPath = resolveConfinedPath(INSPECTION_MEDIA_DIR, `${mediaKey}.meta.json`);
    if (!binPath || !metaPath || !fs.existsSync(binPath) || !fs.existsSync(metaPath)) {
      res.status(404).json({ error: 'Anexo de vistoria não encontrado.' });
      return;
    }
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
      mimeType: string;
      fileName: string;
    };
    res.setHeader('Content-Type', meta.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (action === 'export') {
      res.setHeader('Content-Disposition', `attachment; filename="${meta.fileName || mediaKey}"`);
    }
    fs.createReadStream(binPath).pipe(res);
  });

  // ==================== AI INSPECTION DAMAGE COMPARISON (SECTION 09 - GEMINI VISION) ====================
  app.post('/api/inspections/compare-ai', requireAuth, async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Análise de danos por IA indisponível: GEMINI_API_KEY não configurada no servidor.',
      });
      return;
    }

    interface IncomingPhoto {
      view?: string;
      zone?: string;
      mimeType?: string;
      base64?: string;
      dataUrl?: string;
    }

    const {
      vehiclePlate = '',
      vehicleLabel = '',
      deliveryPhotos = [],
      returnPhotos = [],
      existingDamagesSummary = '',
    } = (req.body ?? {}) as {
      vehiclePlate?: string;
      vehicleLabel?: string;
      deliveryPhotos?: IncomingPhoto[];
      returnPhotos?: IncomingPhoto[];
      existingDamagesSummary?: string;
    };

    const normalizeIncomingPhoto = (p: IncomingPhoto) => {
      let mimeType = p.mimeType || '';
      let base64 = p.base64 || '';
      if (!base64 && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:')) {
        const m = /^data:([^;]+);base64,(.+)$/.exec(p.dataUrl);
        if (m) {
          mimeType = m[1];
          base64 = m[2];
        }
      }
      return {
        view: String(p.view || 'front'),
        zone: String(p.zone || p.view || 'front'),
        mimeType: mimeType.toLowerCase(),
        base64,
      };
    };

    const validDelivery = (Array.isArray(deliveryPhotos) ? deliveryPhotos : [])
      .slice(0, 8)
      .map(normalizeIncomingPhoto)
      .filter((p) => p.base64.length > 0);
    const validReturn = (Array.isArray(returnPhotos) ? returnPhotos : [])
      .slice(0, 8)
      .map(normalizeIncomingPhoto)
      .filter((p) => p.base64.length > 0);

    if (validDelivery.length === 0 || validReturn.length === 0) {
      res.status(400).json({
        error: 'Envie pelo menos uma fotografia da vistoria de entrega e uma da vistoria de devolução para comparação por IA.',
      });
      return;
    }

    for (const p of [...validDelivery, ...validReturn]) {
      if (!p.mimeType || !ALLOWED_OCR_MIMES.has(p.mimeType)) {
        res.status(400).json({ error: 'Formato de imagem inválido para comparação (apenas JPG, PNG ou WebP).' });
        return;
      }
      if (p.base64.length > 3_500_000) {
        res.status(413).json({ error: 'Fotografia demasiado grande para análise IA.' });
        return;
      }
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const plateText = vehiclePlate || vehicleLabel || 'Viatura';
      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [
        {
          text: `És um perito de vistorias automóveis da SAF Rent a Car. Compara cuidadosamente as fotografias da VISTORIA DE ENTREGA com as fotografias da VISTORIA DE DEVOLUÇÃO da viatura ${plateText}.
Danos já registados previamente na entrega: ${existingDamagesSummary || 'Nenhum registado'}.

REGRAS OBRIGATÓRIAS:
1. Identifica APENAS possíveis danos NOVOS que aparecem na devolução e NÃO existiam na entrega (riscos, amolgadelas, peças partidas, manchas, avarias visíveis, peças em falta ou danos graves). Ignora danos pré-existentes já presentes na entrega.
2. Avalia a qualidade comparativa das fotos: sinaliza em "qualityWarnings" sempre que iluminação fraca/reflexos ("lighting"), ângulos muito diferentes ("angle"), falta de fotos de alguma zona ("missing_photos"), desfoque ("blur") ou obstruções ("obstruction") impeçam uma comparação fiável.
3. Define "reliableComparison" = false se existirem limitações sérias de luz, ângulo ou falta de cobertura fotográfica.
4. Se não houver indícios claros de novos danos, devolve suggestions vazia. Todas as sugestões serão revistas, editadas, confirmadas ou descartadas manualmente por um funcionário.
5. Usa view em ['front','rear','right','left','top','interior'], zone em ['front','rear','left','right','interior','dashboard','tires_rims'], damageType em ['scratch','dent','broken','stained','malfunction','missing_part','severe'], severity em ['low','medium','high'], confidence de 0 a 100, e coordenadas aproximadas x,y entre 10 e 90.`,
        },
      ];

      parts.push({ text: '--- FOTOGRAFIAS DA VISTORIA DE ENTREGA (ESTADO INICIAL) ---' });
      for (const photo of validDelivery) {
        parts.push({ text: `Entrega — Zona: ${photo.zone} (vista: ${photo.view})` });
        parts.push({ inlineData: { mimeType: photo.mimeType, data: photo.base64 } });
      }

      parts.push({ text: '--- FOTOGRAFIAS DA VISTORIA DE DEVOLUÇÃO (ESTADO FINAL) ---' });
      for (const photo of validReturn) {
        parts.push({ text: `Devolução — Zona: ${photo.zone} (vista: ${photo.view})` });
        parts.push({ inlineData: { mimeType: photo.mimeType, data: photo.base64 } });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              reliableComparison: { type: Type.BOOLEAN },
              qualityWarnings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    zone: { type: Type.STRING },
                    issue: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    message: { type: Type.STRING },
                  },
                },
              },
              suggestions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    view: { type: Type.STRING },
                    zone: { type: Type.STRING },
                    damageType: { type: Type.STRING },
                    severity: { type: Type.STRING },
                    description: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    x: { type: Type.NUMBER },
                    y: { type: Type.NUMBER },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse(
        response.text || '{"summary":"","reliableComparison":true,"qualityWarnings":[],"suggestions":[]}'
      ) as {
        summary?: string;
        reliableComparison?: boolean;
        qualityWarnings?: Array<Record<string, unknown>>;
        suggestions?: Array<Record<string, unknown>>;
      };

      const allowedViews = new Set(['front', 'rear', 'right', 'left', 'top', 'interior']);
      const allowedTypes = new Set(['scratch', 'dent', 'broken', 'stained', 'malfunction', 'missing_part', 'severe']);
      const allowedSeverity = new Set(['low', 'medium', 'high']);
      const allowedIssues = new Set(['lighting', 'angle', 'missing_photos', 'blur', 'obstruction']);

      const normalizedSuggestions = (parsed.suggestions || []).slice(0, 15).map((s, idx) => ({
        id: `aisug_${Date.now().toString(36)}_${idx}`,
        view: allowedViews.has(String(s.view)) ? String(s.view) : 'front',
        zone: String(s.zone || s.view || 'front').slice(0, 32),
        damageType: allowedTypes.has(String(s.damageType)) ? String(s.damageType) : 'scratch',
        severity: allowedSeverity.has(String(s.severity)) ? String(s.severity) : 'medium',
        description: String(s.description || 'Possível dano detetado na comparação visual').slice(0, 260),
        confidence: Math.min(100, Math.max(0, Math.round(Number(s.confidence) || 65))),
        x: Math.min(92, Math.max(8, Number(s.x) || 50)),
        y: Math.min(92, Math.max(8, Number(s.y) || 50)),
        reviewStatus: 'pending_review',
      }));

      const normalizedWarnings = (parsed.qualityWarnings || []).slice(0, 10).map((w, idx) => ({
        id: `aiwarn_${Date.now().toString(36)}_${idx}`,
        zone: String(w.zone || 'geral').slice(0, 32),
        issue: allowedIssues.has(String(w.issue)) ? String(w.issue) : 'lighting',
        severity: String(w.severity) === 'info' ? 'info' : 'warning',
        message: String(w.message || 'Condições fotográficas limitam a fiabilidade da comparação.').slice(0, 260),
      }));

      res.json({
        ok: true,
        reliableComparison: parsed.reliableComparison !== false && normalizedWarnings.length === 0,
        summary: String(
          parsed.summary || 'Análise concluída. Todas as sugestões carecem de confirmação humana.'
        ).slice(0, 400),
        qualityWarnings: normalizedWarnings,
        suggestions: normalizedSuggestions,
      });
    } catch (err) {
      res.status(502).json({
        error: 'Não foi possível concluir a comparação fotográfica por IA.',
        detail: err instanceof Error ? err.message : 'AI comparison error',
      });
    }
  });

  // ==================== PORTUGUESE CERTIFIED INVOICING CONNECTORS (SECTION 15) ====================
  app.get('/api/invoicing/providers/status', requireAuth, (_req, res) => {
    const moloniConfigured = Boolean(process.env.MOLONI_ACCESS_TOKEN && process.env.MOLONI_COMPANY_ID);
    const ixConfigured = Boolean(process.env.INVOICEXPRESS_ACCOUNT_NAME && process.env.INVOICEXPRESS_API_KEY);
    const vendusConfigured = Boolean(process.env.VENDUS_API_KEY);
    const jasminConfigured = Boolean(
      process.env.JASMIN_CLIENT_ID &&
        process.env.JASMIN_CLIENT_SECRET &&
        process.env.JASMIN_TENANT &&
        process.env.JASMIN_ORGANIZATION
    );
    const emailConfigured = Boolean(process.env.INVOICE_EMAIL_WEBHOOK_URL && process.env.INVOICE_EMAIL_API_KEY);
    const anyCertified = moloniConfigured || ixConfigured || vendusConfigured || jasminConfigured;

    res.json({
      fiscalMode: anyCertified ? 'certified_api' : 'demo_test',
      emailConfigured,
      providers: [
        {
          id: 'moloni',
          name: 'Moloni (Certificado AT Portugal)',
          configured: moloniConfigured,
          requiredEnv: ['MOLONI_ACCESS_TOKEN', 'MOLONI_COMPANY_ID'],
          endpoint: 'https://api.moloni.pt/v1/',
          supports: ['ATCUD', 'QR Code AT', 'SAF-T PT', 'Comunicação AT / Séries'],
        },
        {
          id: 'invoicexpress',
          name: 'InvoiceXpress (Certificado AT Portugal)',
          configured: ixConfigured,
          requiredEnv: ['INVOICEXPRESS_ACCOUNT_NAME', 'INVOICEXPRESS_API_KEY'],
          endpoint: 'https://<conta>.app.invoicexpress.com/',
          supports: ['ATCUD', 'QR Code AT', 'SAF-T PT', 'Comunicação AT / Guias'],
        },
        {
          id: 'vendus',
          name: 'Vendus (Certificado AT Portugal)',
          configured: vendusConfigured,
          requiredEnv: ['VENDUS_API_KEY'],
          endpoint: 'https://www.vendus.pt/ws/v1.1/',
          supports: ['ATCUD', 'QR Code AT', 'SAF-T PT', 'Comunicação AT'],
        },
        {
          id: 'jasmin',
          name: 'Jasmin / Primavera (Certificado AT Portugal)',
          configured: jasminConfigured,
          requiredEnv: ['JASMIN_CLIENT_ID', 'JASMIN_CLIENT_SECRET', 'JASMIN_TENANT', 'JASMIN_ORGANIZATION'],
          endpoint: 'https://my.jasminsoftware.com/api/',
          supports: ['ATCUD', 'QR Code AT', 'SAF-T PT', 'Comunicação AT'],
        },
      ],
    });
  });

  app.post('/api/invoicing/dispatch', requireAuth, async (req, res) => {
    const { provider, document } = (req.body ?? {}) as {
      provider?: 'moloni' | 'invoicexpress' | 'vendus' | 'jasmin';
      document?: Record<string, unknown>;
    };

    const allowedProviders = new Set(['moloni', 'invoicexpress', 'vendus', 'jasmin']);
    if (!provider || !allowedProviders.has(provider) || !document || typeof document !== 'object') {
      res.status(400).json({ error: 'Fornecedor de faturação ou documento inválido.' });
      return;
    }

    try {
      if (provider === 'vendus') {
        const apiKey = process.env.VENDUS_API_KEY?.trim();
        if (!apiKey) {
          res.status(200).json({
            ok: false,
            fiscalMode: 'demo_test',
            atCommunicationStatus: 'demo_not_sent',
            message: 'Vendus não credenciado (VENDUS_API_KEY em falta). Documento mantido em Modo de Testes sem validade fiscal.',
          });
          return;
        }
        const basicAuth = Buffer.from(`${apiKey}:`).toString('base64');
        const resp = await fetch('https://www.vendus.pt/ws/v1.1/documents/', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Basic ${basicAuth}`,
          },
          body: JSON.stringify({
            type: String(document.saftType || 'FT'),
            date: String(document.issueDate || ''),
            date_due: String(document.dueDate || ''),
            client: {
              name: String(document.clientName || 'Consumidor Final'),
              fiscal_id: String(document.clientTaxId || ''),
            },
            items: Array.isArray(document.items) ? document.items : [],
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!resp.ok) {
          res.status(502).json({
            ok: false,
            fiscalMode: 'demo_test',
            atCommunicationStatus: 'error',
            error: `Vendus devolveu HTTP ${resp.status}`,
            detail: body,
          });
          return;
        }
        res.json({
          ok: true,
          fiscalMode: 'certified_api',
          atCommunicationStatus: 'communicated',
          externalDocId: String(body.id || ''),
          atcud: String(body.atcud || ''),
          qrPayload: String(body.qrcode || ''),
          message: 'Documento comunicado com sucesso via Vendus (AT).',
        });
        return;
      }

      if (provider === 'invoicexpress') {
        const accountName = process.env.INVOICEXPRESS_ACCOUNT_NAME?.trim() || '';
        const apiKey = process.env.INVOICEXPRESS_API_KEY?.trim() || '';
        if (!accountName || !apiKey || !/^[a-zA-Z0-9_-]{2,64}$/.test(accountName)) {
          res.status(200).json({
            ok: false,
            fiscalMode: 'demo_test',
            atCommunicationStatus: 'demo_not_sent',
            message: 'InvoiceXpress não credenciado (INVOICEXPRESS_ACCOUNT_NAME / INVOICEXPRESS_API_KEY em falta). Documento mantido em Modo de Testes sem validade fiscal.',
          });
          return;
        }
        const endpoint = `https://${accountName}.app.invoicexpress.com/invoices.json?api_key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            invoice: {
              date: String(document.issueDate || ''),
              due_date: String(document.dueDate || ''),
              client: {
                name: String(document.clientName || 'Consumidor Final'),
                fiscal_id: String(document.clientTaxId || ''),
              },
              items: Array.isArray(document.items) ? document.items : [],
            },
          }),
        });
        const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!resp.ok) {
          res.status(502).json({
            ok: false,
            fiscalMode: 'demo_test',
            atCommunicationStatus: 'error',
            error: `InvoiceXpress devolveu HTTP ${resp.status}`,
            detail: body,
          });
          return;
        }
        const inv = (body.invoice || {}) as Record<string, unknown>;
        res.json({
          ok: true,
          fiscalMode: 'certified_api',
          atCommunicationStatus: 'communicated',
          externalDocId: String(inv.id || ''),
          atcud: String(inv.atcud || ''),
          qrPayload: String(inv.qr_code || ''),
          message: 'Documento emitido e comunicado via InvoiceXpress (AT).',
        });
        return;
      }

      if (provider === 'moloni') {
        const accessToken = process.env.MOLONI_ACCESS_TOKEN?.trim();
        const companyId = process.env.MOLONI_COMPANY_ID?.trim();
        if (!accessToken || !companyId) {
          res.status(200).json({
            ok: false,
            fiscalMode: 'demo_test',
            atCommunicationStatus: 'demo_not_sent',
            message: 'Moloni não credenciado (MOLONI_ACCESS_TOKEN / MOLONI_COMPANY_ID em falta). Documento mantido em Modo de Testes sem validade fiscal.',
          });
          return;
        }
        const resp = await fetch(
          `https://api.moloni.pt/v1/invoices/insert/?access_token=${encodeURIComponent(accessToken)}`,
          {
            method: 'POST',
            signal: AbortSignal.timeout(8000),
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({
              company_id: Number(companyId),
              date: String(document.issueDate || ''),
              expiration_date: String(document.dueDate || ''),
              notes: String(document.notes || ''),
            }),
          }
        );
        const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!resp.ok) {
          res.status(502).json({
            ok: false,
            fiscalMode: 'demo_test',
            atCommunicationStatus: 'error',
            error: `Moloni devolveu HTTP ${resp.status}`,
            detail: body,
          });
          return;
        }
        res.json({
          ok: true,
          fiscalMode: 'certified_api',
          atCommunicationStatus: 'communicated',
          externalDocId: String(body.document_id || ''),
          atcud: String(body.atcud || ''),
          message: 'Documento comunicado via Moloni (AT).',
        });
        return;
      }

      // Jasmin
      const jasminTenant = process.env.JASMIN_TENANT?.trim() || '';
      const jasminOrg = process.env.JASMIN_ORGANIZATION?.trim() || '';
      const jasminClient = process.env.JASMIN_CLIENT_ID?.trim() || '';
      const jasminSecret = process.env.JASMIN_CLIENT_SECRET?.trim() || '';
      if (!jasminTenant || !jasminOrg || !jasminClient || !jasminSecret) {
        res.status(200).json({
          ok: false,
          fiscalMode: 'demo_test',
          atCommunicationStatus: 'demo_not_sent',
          message: 'Jasmin não credenciado (variáveis JASMIN_* em falta). Documento mantido em Modo de Testes sem validade fiscal.',
        });
        return;
      }
      res.status(200).json({
        ok: false,
        fiscalMode: 'demo_test',
        atCommunicationStatus: 'pending',
        message: 'Credenciais Jasmin detetadas. A aguardar validação de token OAuth2 Primavera/Jasmin para emissão certificada.',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        fiscalMode: 'demo_test',
        atCommunicationStatus: 'error',
        error: 'Falha de comunicação com a API do fornecedor de faturação.',
        detail: err instanceof Error ? err.message : 'Upstream invoicing error',
      });
    }
  });

  app.post('/api/invoicing/email', requireAuth, async (req, res) => {
    const { to, subject, documentNumber, clientName, totalFormatted, fiscalMode } = (req.body ?? {}) as {
      to?: string;
      subject?: string;
      documentNumber?: string;
      clientName?: string;
      totalFormatted?: string;
      fiscalMode?: string;
    };

    if (!to || typeof to !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) {
      res.status(400).json({ error: 'Endereço de e-mail do destinatário inválido.' });
      return;
    }

    const webhookUrl = process.env.INVOICE_EMAIL_WEBHOOK_URL?.trim();
    const webhookKey = process.env.INVOICE_EMAIL_API_KEY?.trim();

    if (!webhookUrl || !webhookKey) {
      res.json({
        ok: true,
        status: 'demo_prepared',
        provider: 'Modo de Testes (E-mail não configurado)',
        message: `Envio preparado para ${to.trim()}. Configure INVOICE_EMAIL_WEBHOOK_URL e INVOICE_EMAIL_API_KEY no servidor para envio automático SMTP/API.`,
      });
      return;
    }

    try {
      const parsed = new URL(webhookUrl);
      if (parsed.protocol !== 'https:' || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(parsed.hostname)) {
        res.status(500).json({ error: 'URL de serviço de e-mail inválido (apenas HTTPS público).' });
        return;
      }
      const resp = await fetch(parsed.toString(), {
        method: 'POST',
        signal: AbortSignal.timeout(7000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${webhookKey}`,
        },
        body: JSON.stringify({
          to: to.trim(),
          subject: String(subject || `Documento ${documentNumber || ''}`).slice(0, 180),
          documentNumber: String(documentNumber || '').slice(0, 60),
          clientName: String(clientName || '').slice(0, 140),
          totalFormatted: String(totalFormatted || '').slice(0, 40),
          fiscalMode: fiscalMode === 'certified_api' ? 'certified_api' : 'demo_test',
        }),
      });
      if (!resp.ok) {
        res.status(502).json({ error: `Serviço de e-mail devolveu HTTP ${resp.status}.` });
        return;
      }
      res.json({
        ok: true,
        status: 'sent',
        provider: parsed.hostname,
        message: `Documento enviado por e-mail para ${to.trim()}.`,
      });
    } catch (err) {
      res.status(502).json({
        error: 'Erro ao contactar o serviço de envio de e-mail.',
        detail: err instanceof Error ? err.message : 'Email relay error',
      });
    }
  });

  // Uses top-level isSafePublicHttpsUrl (SSRF guard)

  // ==================== SECTION 16: SUPPLIER INVOICE OCR (GEMINI VISION / PDF) ====================
  app.post('/api/ocr/supplier-invoice', requireAuth, async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Leitura OCR de faturas indisponível: GEMINI_API_KEY não configurada no servidor.',
      });
      return;
    }

    const { mimeType, base64 } = (req.body ?? {}) as { mimeType?: string; base64?: string };
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
    if (!mimeType || !allowedMimes.has(mimeType) || !base64 || typeof base64 !== 'string') {
      res.status(400).json({ error: 'Formato inválido. Envie uma imagem (JPG, PNG, WebP) ou PDF de fatura.' });
      return;
    }
    if (base64.length > 8_000_000) {
      res.status(413).json({ error: 'Ficheiro demasiado grande para leitura OCR (máx. ~6 MB).' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              text: `És um especialista em contabilidade portuguesa e fiscalidade da Autoridade Tributária (AT) para a SAF Rent a Car.
Extrai os dados estruturados desta fatura, nota de crédito ou guia de devolução de fornecedor.
- Devolve datas no formato YYYY-MM-DD.
- Devolve valores numéricos positivos (sem símbolos de moeda).
- docType deve ser um de: 'invoice', 'credit_note', 'return_note'.
- Extrai o NIF do fornecedor (supplierNif), o NIF do adquirente/cliente (buyerNif), o ATCUD (atcud) e, caso consigas ler o texto do QR Code AT impresso na fatura (ex: A:500...*B:516...*O:300.00...), devolve-o em qrCodeRaw.
- Extrai condições de pagamento (paymentTerms), desconto global (discountAmount) e qualquer matrícula de viatura mencionada (vehiclePlate).
- Para cada linha em items[], extrai descrição, referência/SKU, quantidade, preço unitário, desconto (discountPct e discountAmount), taxa de IVA (vatRate) e sugere lineCategory em ['stock_part', 'workshop_service', 'direct_expense', 'vehicle_acquisition', 'other'].
- Se um campo não estiver visível, devolve string vazia ou 0.`,
            },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              docType: { type: Type.STRING },
              atDocType: { type: Type.STRING },
              documentNumber: { type: Type.STRING },
              atcud: { type: Type.STRING },
              qrCodeRaw: { type: Type.STRING },
              supplierName: { type: Type.STRING },
              supplierNif: { type: Type.STRING },
              buyerNif: { type: Type.STRING },
              issueDate: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              paymentTerms: { type: Type.STRING },
              discountAmount: { type: Type.NUMBER },
              subtotalNet: { type: Type.NUMBER },
              totalVat: { type: Type.NUMBER },
              totalGross: { type: Type.NUMBER },
              vehiclePlate: { type: Type.STRING },
              notes: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    description: { type: Type.STRING },
                    sku: { type: Type.STRING },
                    lineCategory: { type: Type.STRING },
                    quantity: { type: Type.NUMBER },
                    unitPrice: { type: Type.NUMBER },
                    discountPct: { type: Type.NUMBER },
                    discountAmount: { type: Type.NUMBER },
                    vatRate: { type: Type.NUMBER },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as Record<string, unknown>;
      res.json({ ok: true, data: parsed });
    } catch (err) {
      res.status(502).json({
        error: 'Não foi possível extrair os dados da fatura via OCR.',
        detail: err instanceof Error ? err.message : 'Supplier OCR error',
      });
    }
  });

  // ==================== PURCHASING SERVER-SIDE RBAC AUTHORIZATION ====================
  const VALID_PURCHASING_ACTIONS: PurchasingAction[] = ['view', 'create', 'edit', 'approve', 'settle'];
  app.post('/api/purchasing/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      invoiceId,
      roleId,
      customRoles = [],
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: PurchasingAction;
      invoiceId?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      enforceRoleForTest?: boolean;
    };

    if (!action || !VALID_PURCHASING_ACTIONS.includes(action)) {
      res.status(400).json({
        allowed: false,
        error: `action inválida. Valores suportados: ${VALID_PURCHASING_ACTIONS.join(', ')}.`,
      });
      return;
    }

    const isSuperAdmin = enforceRoleForTest ? false : authUser.isBootstrappedSuperAdmin;
    const decision = evaluatePurchasingActionPermission({
      action,
      roleId: roleId || (isSuperAdmin ? 'superadmin' : 'employee'),
      customRoles,
      isSuperAdmin,
    });

    res.status(decision.status).json({
      ...decision,
      invoiceId: invoiceId || undefined,
    });
  });

  // ==================== SECTION 17: AUTHORIZED WORKSHOP CATALOG CONNECTORS ====================
  const WORKSHOP_CONNECTORS = {
    drive360: {
      label: 'Drive360',
      urlEnv: 'DRIVE360_API_URL',
      keyEnv: 'DRIVE360_API_KEY',
      description: 'Gestão de oficina, tempos de reparação e histórico técnico autorizado.',
    },
    brightmotive: {
      label: 'Brightmotive',
      urlEnv: 'BRIGHTMOTIVE_API_URL',
      keyEnv: 'BRIGHTMOTIVE_API_KEY',
      description: 'Catálogo de peças, planos de manutenção preventiva e orçamentação.',
    },
    tecdoc: {
      label: 'TecDoc',
      urlEnv: 'TECDOC_API_URL',
      keyEnv: 'TECDOC_API_KEY',
      description: 'Referências OEM / aftermarket, compatibilidade por matrícula ou VIN.',
    },
    bparts: {
      label: 'B-Parts',
      urlEnv: 'BPARTS_API_URL',
      keyEnv: 'BPARTS_API_KEY',
      description: 'Peças automóveis usadas originais com garantia e rastreabilidade.',
    },
  } as const;

  app.get('/api/workshop/connectors/status', requireAuth, (_req, res) => {
    const providers = Object.entries(WORKSHOP_CONNECTORS).map(([id, cfg]) => ({
      id,
      label: cfg.label,
      description: cfg.description,
      configured: Boolean(process.env[cfg.urlEnv]?.trim() && process.env[cfg.keyEnv]?.trim()),
      requiredEnv: [cfg.urlEnv, cfg.keyEnv],
    }));
    res.json({ ok: true, providers });
  });

  app.post('/api/workshop/lookup', requireAuth, async (req, res) => {
    const { provider, query: searchQuery } = (req.body ?? {}) as {
      provider?: keyof typeof WORKSHOP_CONNECTORS;
      query?: string;
    };
    const cfg = provider ? WORKSHOP_CONNECTORS[provider] : undefined;
    if (!cfg || !searchQuery || typeof searchQuery !== 'string' || !searchQuery.trim()) {
      res.status(400).json({ error: 'Fornecedor de catálogo ou termo de pesquisa inválido.' });
      return;
    }
    const baseUrl = process.env[cfg.urlEnv]?.trim();
    const apiKey = process.env[cfg.keyEnv]?.trim();
    if (!baseUrl || !apiKey) {
      res.status(200).json({
        ok: false,
        pendingConfiguration: true,
        provider: cfg.label,
        message: `Conector ${cfg.label} pendente de configuração no servidor (${cfg.urlEnv} e ${cfg.keyEnv}).`,
      });
      return;
    }

    const parsedUrl = isSafePublicHttpsUrl(baseUrl);
    if (!parsedUrl) {
      res.status(500).json({ error: `URL inválido em ${cfg.urlEnv} (apenas HTTPS público).` });
      return;
    }

    try {
      const targetUrl = new URL(parsedUrl.toString());
      targetUrl.searchParams.set('query', searchQuery.trim().slice(0, 80));
      const resp = await fetch(targetUrl.toString(), {
        signal: AbortSignal.timeout(7000),
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
      });
      if (!resp.ok) {
        res.status(502).json({
          ok: false,
          error: `${cfg.label} devolveu erro HTTP ${resp.status}.`,
        });
        return;
      }
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      res.json({ ok: true, provider: cfg.label, data });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: `Falha ao consultar ${cfg.label}.`,
        detail: err instanceof Error ? err.message : 'Workshop catalog error',
      });
    }
  });

  // ==================== SECTION 18: SMART API INTEGRATIONS HUB ====================
  const SMART_INTEGRATIONS = {
    uber: {
      label: 'Uber (Frota TVDE)',
      category: 'TVDE & Mobilidade',
      urlEnv: 'UBER_FLEET_API_URL',
      keyEnv: 'UBER_FLEET_ACCESS_TOKEN',
      authScheme: 'OAuth2 Bearer (Server-Side)',
      capabilities: ['Motoristas', 'Faturação Bruta & Líquida', 'Taxas, Gorjetas, Incentivos & Ajustes', 'Períodos & Reconciliação'],
    },
    bolt: {
      label: 'Bolt (Frota TVDE)',
      category: 'TVDE & Mobilidade',
      urlEnv: 'BOLT_FLEET_API_URL',
      keyEnv: 'BOLT_FLEET_ACCESS_TOKEN',
      authScheme: 'OAuth2 Bearer (Server-Side)',
      capabilities: ['Motoristas', 'Viagens & Receitas', 'Comissões, Bónus & Reconciliação'],
    },
    uber_eats: {
      label: 'Uber Eats',
      category: 'Entregas & Estafetas',
      urlEnv: 'UBER_EATS_API_URL',
      keyEnv: 'UBER_EATS_ACCESS_TOKEN',
      authScheme: 'OAuth2 Bearer (Server-Side)',
      capabilities: ['Entregadores & Viaturas', 'Ganhos, Incentivos & Liquidações'],
    },
    prio: {
      label: 'PRIO Frota',
      category: 'Combustível & Energia',
      urlEnv: 'PRIO_API_URL',
      keyEnv: 'PRIO_API_KEY',
      portalUrl: 'https://www.prio.pt/empresas/',
      authScheme: 'API Key / Bearer (Server-Side)',
      capabilities: ['Faturas Digitais PDF', 'Detalhe Abastecimentos (cartão, data/hora, litros, valor)', 'Custos por Viatura & Motorista'],
    },
    prio_electric: {
      label: 'PRIO Electric',
      category: 'Combustível & Energia',
      urlEnv: 'PRIO_ELECTRIC_API_URL',
      keyEnv: 'PRIO_ELECTRIC_API_KEY',
      portalUrl: 'https://www.prio.pt/mobilidade-eletrica/',
      authScheme: 'API Key / Bearer (Server-Side)',
      capabilities: ['Faturas Digitais PDF', 'Carregamentos Elétricos (cartão/condutor, data/hora, kWh, valor)', 'Imputação ao Motorista'],
    },
    galp: {
      label: 'Galp Frota',
      category: 'Combustível & Energia',
      urlEnv: 'GALP_API_URL',
      keyEnv: 'GALP_API_KEY',
      portalUrl: 'https://www.galpfrota.pt/',
      authScheme: 'API Key / Bearer (Server-Side)',
      capabilities: ['Abastecimentos & Cartões Frota', 'Consumos por Viatura, Matrículas & Faturas', 'Custos de Combustível'],
    },
    via_verde: {
      label: 'Via Verde Empresas',
      category: 'Portagens & Estacionamento',
      urlEnv: 'VIAVERDE_API_URL',
      keyEnv: 'VIAVERDE_API_KEY',
      portalUrl: 'https://www.viaverde.pt/empresas',
      authScheme: 'API Key / Bearer (Server-Side)',
      capabilities: ['Movimentos (identificador, data, hora, valor, estado)', 'Extrato PDF & Conciliação Débito Bancário', 'Atribuição por Turno/Hora'],
    },
    cartrack: {
      label: 'Cartrack (Telemetria GPS)',
      category: 'Telemetria & Segurança',
      urlEnv: 'CARTRACK_API_URL',
      keyEnv: 'CARTRACK_API_KEY',
      portalUrl: 'https://fleetweb-pt.cartrack.com/',
      authScheme: 'API Key / Bearer (Server-Side)',
      capabilities: ['Localização GPS & Ignição', 'Quilometragem Real & Atualização de Odómetro', 'Histórico de Rotas & Alertas de Movimento'],
    },
    drive360: {
      label: 'Drive360 / Brightmotive',
      category: 'Oficina & Peças',
      urlEnv: 'DRIVE360_API_URL',
      keyEnv: 'DRIVE360_API_KEY',
      portalUrl: 'https://www.brightmotive.com/',
      authScheme: 'API Key / Account ID (Server-Side)',
      capabilities: ['Pesquisa por Matrícula/VIN/OE/Ref', 'Disponibilidade Fornecedor vs Stock SAF', 'Encomendas API (quando autorizadas) & Importação CSV/Excel'],
    },
    vehicle_lookup: {
      label: 'Consulta de Matrícula (APIVehiculo / CheckViatura)',
      category: 'Frota & Registo de Viaturas',
      urlEnv: 'VEHICLE_LOOKUP_API_URL',
      keyEnv: 'VEHICLE_LOOKUP_API_KEY',
      portalUrl: 'https://www.apivehiculo.com/',
      authScheme: 'API Key / Bearer (Server-Side)',
      capabilities: ['Consulta Técnica por Matrícula/VIN (PT/ES/EU)', 'Preenchimento Assistido no Cadastro de Viaturas', 'Leitura de DUA / Inspeção por OCR'],
    },
  } as const;

  type SmartPlatformKey = keyof typeof SMART_INTEGRATIONS;

  const VALID_AUTH_TYPES: IntegrationAuthType[] = [
    'bearer',
    'api_key_header',
    'basic',
    'oauth2_client_credentials',
  ];

  const resolveSmartConnectorRuntime = async (
    platform: SmartPlatformKey,
    companyId: string,
    token?: string
  ): Promise<{
    source: 'vault' | 'env';
    baseUrl: string;
    authType: IntegrationAuthType;
    secrets: IntegrationSecretPayload;
    orderingEnabled: boolean;
  } | null> => {
    const cfg = SMART_INTEGRATIONS[platform];
    const vaultDoc = await getVaultDocForPlatform(platform, companyId, token);
    if (
      vaultDoc &&
      vaultDoc.baseUrl &&
      (vaultDoc.hasApiKey || vaultDoc.hasPassword || vaultDoc.hasClientSecret)
    ) {
      try {
        const secrets = decryptSecretPayload(vaultDoc, VAULT_MASTER_KEY);
        return {
          source: 'vault',
          baseUrl: vaultDoc.baseUrl,
          authType: vaultDoc.authType,
          secrets,
          orderingEnabled: Boolean(vaultDoc.orderingEnabled),
        };
      } catch {
        // Fall back to env if vault key changed
      }
    }

    if (platform === 'bolt' && process.env.BOLT_CLIENT_ID?.trim() && process.env.BOLT_CLIENT_SECRET?.trim()) {
      return {
        source: 'env',
        baseUrl:
          process.env.BOLT_FLEET_API_URL?.trim() ||
          'https://node.bolt.eu/fleet-integration-gateway/fleetIntegration/v1',
        authType: 'oauth2_client_credentials',
        secrets: {
          clientId: process.env.BOLT_CLIENT_ID.trim(),
          clientSecret: process.env.BOLT_CLIENT_SECRET.trim(),
          tokenUrl: process.env.BOLT_TOKEN_URL?.trim() || 'https://oidc.bolt.eu/token',
          oauthScope: process.env.BOLT_OAUTH_SCOPE?.trim() || 'fleet-integration:api',
        },
        orderingEnabled: false,
      };
    }

    if (platform === 'cartrack' && process.env.CARTRACK_USERNAME?.trim() && (process.env.CARTRACK_PASSWORD?.trim() || process.env.CARTRACK_API_KEY?.trim())) {
      return {
        source: 'env',
        baseUrl:
          process.env.CARTRACK_API_URL?.trim() ||
          'https://fleetapi-pt.cartrack.com/rest/vehicles/status',
        authType: 'basic',
        secrets: {
          username: process.env.CARTRACK_USERNAME.trim(),
          password: process.env.CARTRACK_PASSWORD?.trim() || process.env.CARTRACK_API_KEY?.trim(),
        },
        orderingEnabled: false,
      };
    }

    const envUrl = process.env[cfg.urlEnv]?.trim();
    const envKey = process.env[cfg.keyEnv]?.trim();
    if (envUrl && envKey) {
      return {
        source: 'env',
        baseUrl: envUrl,
        authType: 'bearer',
        secrets: {
          apiKey: envKey,
          accountId: platform === 'drive360' ? process.env.DRIVE360_ACCOUNT_ID?.trim() : undefined,
        },
        orderingEnabled:
          platform === 'drive360'
            ? String(process.env.DRIVE360_ORDER_ENABLED || '').toLowerCase() === 'true'
            : false,
      };
    }
    return null;
  };

  const buildConnectorsStatusPayload = async (companyId: string, token?: string) => {
    await loadVaultDocsFromFirestore(token);
    const results = [];
    for (const [id, cfg] of Object.entries(SMART_INTEGRATIONS)) {
      const vaultDoc =
        integrationVaultCache.get(buildVaultDocId(companyId, id)) ||
        integrationVaultCache.get(buildVaultDocId('default', id)) ||
        null;
      const envUrl = process.env[cfg.urlEnv]?.trim();
      const envKey = process.env[cfg.keyEnv]?.trim();
      const hasSpecialEnv =
        (id === 'bolt' && Boolean(process.env.BOLT_CLIENT_ID?.trim() && process.env.BOLT_CLIENT_SECRET?.trim())) ||
        (id === 'cartrack' &&
          Boolean(
            process.env.CARTRACK_USERNAME?.trim() &&
              (process.env.CARTRACK_PASSWORD?.trim() || process.env.CARTRACK_API_KEY?.trim())
          ));
      const hasEnv = Boolean(envUrl && envKey) || hasSpecialEnv;
      const hasVaultSecret = Boolean(
        vaultDoc &&
          vaultDoc.baseUrl &&
          (vaultDoc.hasApiKey || vaultDoc.hasPassword || vaultDoc.hasClientSecret)
      );
      const hasVaultDraft = Boolean(vaultDoc && vaultDoc.baseUrl && (vaultDoc.clientId || vaultDoc.username));
      const configured = hasVaultSecret || hasEnv;
      const source: 'vault' | 'env' | 'none' = hasVaultSecret || hasVaultDraft ? 'vault' : hasEnv ? 'env' : 'none';
      const orderingEnabled =
        id === 'drive360'
          ? hasVaultSecret
            ? Boolean(vaultDoc?.orderingEnabled)
            : hasEnv && String(process.env.DRIVE360_ORDER_ENABLED || '').toLowerCase() === 'true'
          : false;

      let derivedMaskedPassword = vaultDoc?.maskedPassword;
      let derivedMaskedClientSecret = vaultDoc?.maskedClientSecret;
      if (
        vaultDoc &&
        ((vaultDoc.hasPassword && !derivedMaskedPassword) ||
          (vaultDoc.hasClientSecret && !derivedMaskedClientSecret))
      ) {
        try {
          const dec = decryptSecretPayload(vaultDoc, VAULT_MASTER_KEY);
          if (vaultDoc.hasPassword && !derivedMaskedPassword) {
            derivedMaskedPassword = maskSecretValue(dec.password);
          }
          if (vaultDoc.hasClientSecret && !derivedMaskedClientSecret) {
            derivedMaskedClientSecret = maskSecretValue(dec.clientSecret);
          }
        } catch {
          // ignore if key mismatch
        }
      }

      const envKeyUsable = Boolean(hasEnv && envKey);
      const vaultSummary: PublicIntegrationVaultSummary = {
        platform: id,
        companyId: vaultDoc?.companyId || companyId,
        source,
        configured,
        baseUrl: vaultDoc?.baseUrl || (hasEnv ? envUrl : undefined) || undefined,
        authType: vaultDoc?.authType || (id === 'bolt' ? 'oauth2_client_credentials' : id === 'cartrack' ? 'basic' : 'bearer'),
        username: vaultDoc?.username,
        clientId: vaultDoc?.clientId,
        accountId: vaultDoc?.accountId,
        tokenUrl: vaultDoc?.tokenUrl,
        oauthScope: vaultDoc?.oauthScope,
        customHeaderName: vaultDoc?.customHeaderName,
        orderingEnabled,
        hasApiKey: hasVaultSecret ? Boolean(vaultDoc?.hasApiKey) : Boolean(envKeyUsable || envKey),
        maskedApiKey: hasVaultSecret
          ? vaultDoc?.maskedApiKey
          : envKey
            ? maskSecretValue(envKey)
            : undefined,
        hasPassword: Boolean(vaultDoc?.hasPassword),
        maskedPassword: derivedMaskedPassword,
        hasClientSecret: Boolean(vaultDoc?.hasClientSecret),
        maskedClientSecret: derivedMaskedClientSecret,
        updatedAt: vaultDoc?.updatedAt,
        updatedByEmail: vaultDoc?.updatedByEmail,
      };

      results.push({
        id,
        label: cfg.label,
        category: cfg.category,
        authScheme: cfg.authScheme,
        capabilities: cfg.capabilities,
        portalUrl: 'portalUrl' in cfg ? cfg.portalUrl : undefined,
        configured,
        source,
        orderingEnabled,
        status: configured ? 'configured' : 'pending_configuration',
        statusLabel: hasVaultSecret
          ? 'API Ativa (Cofre Encriptado)'
          : hasVaultDraft
            ? 'ID Guardado · Falta Senha/Secret'
            : hasEnv
              ? 'API Ativa (Servidor)'
              : 'A aguardar acesso técnico',
        requiredEnv: [cfg.urlEnv, cfg.keyEnv],
        vault: vaultSummary,
      });
    }
    return results;
  };

  app.get('/api/integrations/status', requireAuth, async (req, res) => {
    const companyId = sanitizeVaultIdSegment(String(req.query.companyId || 'default'), 'default');
    const canManageCredentials = await verifyCallerIsServerAdmin(req);
    const platforms = await buildConnectorsStatusPayload(companyId, canManageCredentials ? req.authToken : undefined);
    res.json({ ok: true, canManageCredentials, platforms });
  });

  app.get('/api/integrations/connectors-status', requireAuth, async (req, res) => {
    const companyId = sanitizeVaultIdSegment(String(req.query.companyId || 'default'), 'default');
    const canManageCredentials = await verifyCallerIsServerAdmin(req);
    const platforms = await buildConnectorsStatusPayload(companyId, canManageCredentials ? req.authToken : undefined);
    res.json({ ok: true, canManageCredentials, platforms });
  });

  app.post('/api/integrations/credentials', requireAuth, async (req, res) => {
    const isServerAdmin = await verifyCallerIsServerAdmin(req);
    if (!isServerAdmin || !req.authUser || !req.authToken) {
      res.status(403).json({
        ok: false,
        error: 'Apenas Administradores podem guardar ou alterar chaves e senhas de API.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      platform?: SmartPlatformKey;
      companyId?: string;
      baseUrl?: string;
      authType?: IntegrationAuthType;
      apiKey?: string;
      username?: string;
      password?: string;
      clientId?: string;
      clientSecret?: string;
      tokenUrl?: string;
      oauthScope?: string;
      accountId?: string;
      customHeaderName?: string;
      orderingEnabled?: boolean;
      clearApiKey?: boolean;
      clearPassword?: boolean;
      clearClientSecret?: boolean;
    };

    const platform = body.platform;
    if (!platform || !(platform in SMART_INTEGRATIONS)) {
      res.status(400).json({ ok: false, error: 'Plataforma de integração inválida.' });
      return;
    }

    const DEFAULT_PLATFORM_URLS: Record<SmartPlatformKey, string> = {
      uber: 'https://api.uber.com/v1/vehicles/partners/payments',
      bolt: 'https://node.bolt.eu/fleet-integration-gateway/fleetIntegration/v1',
      uber_eats: 'https://api.uber.com/v1/eats/payments',
      prio: 'https://api.prio.pt/fleet/v1/transactions',
      prio_electric: 'https://api.prio.pt/electric/v1/sessions',
      galp: 'https://api.galpfrota.pt/v1/transactions',
      via_verde: 'https://api.viaverde.pt/empresas/v1/movements',
      cartrack: 'https://fleetapi-pt.cartrack.com/rest/vehicles/status',
      drive360: 'https://api.brightmotive.com/v1/parts/search',
      vehicle_lookup: 'https://api.apivehiculo.com/v1/vehicles',
    };

    const companyId = sanitizeVaultIdSegment(body.companyId || 'default', 'default');
    let rawBaseUrl = String(body.baseUrl || '').trim().slice(0, 400);
    if (!rawBaseUrl) {
      rawBaseUrl = DEFAULT_PLATFORM_URLS[platform];
    }
    const parsedBase = isSafePublicHttpsUrl(rawBaseUrl);
    if (!parsedBase) {
      res.status(400).json({
        ok: false,
        error: 'Endereço URL da API inválido. Introduza um endereço HTTPS público válido (ex.: https://api.fornecedor.com/...).',
      });
      return;
    }

    // Automatically normalize Cartrack portal/base URL to official REST API endpoint
    let normalizedBaseUrl = parsedBase.toString();
    if (platform === 'cartrack') {
      const cartrackCandidates = buildCartrackCandidateUrls(parsedBase);
      if (cartrackCandidates.length > 0 && isSafePublicHttpsUrl(cartrackCandidates[0].toString())) {
        const cleanPrimary = new URL(cartrackCandidates[0].toString());
        cleanPrimary.searchParams.delete('odometer_in_km');
        normalizedBaseUrl = cleanPrimary.toString();
      }
    }

    const authType: IntegrationAuthType = VALID_AUTH_TYPES.includes(body.authType as IntegrationAuthType)
      ? (body.authType as IntegrationAuthType)
      : 'bearer';

    const tokenUrl = String(body.tokenUrl || '').trim().slice(0, 400);
    if (tokenUrl && !isSafePublicHttpsUrl(tokenUrl)) {
      res.status(400).json({
        ok: false,
        error: 'URL de Token OAuth2 inválido (apenas HTTPS público permitido).',
      });
      return;
    }

    const customHeaderName = String(body.customHeaderName || '').trim().slice(0, 64);
    if (customHeaderName && !isValidCustomHeaderName(customHeaderName)) {
      res.status(400).json({
        ok: false,
        error: 'Nome de cabeçalho HTTP inválido (use apenas letras, números e hífen, ex.: X-API-Key).',
      });
      return;
    }

    // Merge with existing encrypted secrets (exact company doc first, falling back to default doc or env key)
    // so leaving a saved password/key blank reliably preserves the stored secret while editing URL/auth/accountId.
    const docId = buildVaultDocId(companyId, platform);
    const existingDoc = await getVaultDocForPlatform(platform, companyId, req.authToken, {
      exactOnly: false,
      refreshFromFirestore: true,
    });
    let prevSecrets: IntegrationSecretPayload = {};
    if (existingDoc) {
      try {
        prevSecrets = decryptSecretPayload(existingDoc, VAULT_MASTER_KEY);
      } catch {
        prevSecrets = {};
      }
    }

    const platformEnvCfg = SMART_INTEGRATIONS[platform];
    const fallbackEnvApiKey = process.env[platformEnvCfg.keyEnv]?.trim() || undefined;
    const fallbackEnvPassword =
      platform === 'cartrack'
        ? process.env.CARTRACK_PASSWORD?.trim() || process.env.CARTRACK_API_KEY?.trim() || undefined
        : undefined;
    const fallbackEnvClientSecret =
      platform === 'bolt' ? process.env.BOLT_CLIENT_SECRET?.trim() || undefined : undefined;

    const nextApiKey = body.clearApiKey
      ? undefined
      : body.apiKey && body.apiKey.trim()
        ? body.apiKey.trim().slice(0, 2048)
        : prevSecrets.apiKey || fallbackEnvApiKey;
    const nextPassword = body.clearPassword
      ? undefined
      : body.password && body.password.trim()
        ? body.password.trim().slice(0, 1024)
        : prevSecrets.password || fallbackEnvPassword;
    const nextClientSecret = body.clearClientSecret
      ? undefined
      : body.clientSecret && body.clientSecret.trim()
        ? body.clientSecret.trim().slice(0, 1024)
        : prevSecrets.clientSecret || fallbackEnvClientSecret;

    const nextUsername =
      body.username !== undefined
        ? String(body.username).trim().slice(0, 200) || undefined
        : String(prevSecrets.username || '').trim().slice(0, 200) || undefined;
    const nextClientId =
      body.clientId !== undefined
        ? String(body.clientId).trim().slice(0, 200) || undefined
        : String(prevSecrets.clientId || '').trim().slice(0, 200) || undefined;
    const nextAccountId =
      body.accountId !== undefined
        ? String(body.accountId).trim().slice(0, 120) || undefined
        : String(prevSecrets.accountId || '').trim().slice(0, 120) || undefined;
    const nextTokenUrl = tokenUrl || prevSecrets.tokenUrl || undefined;
    const nextOauthScope =
      String(body.oauthScope ?? prevSecrets.oauthScope ?? '').trim().slice(0, 200) ||
      (platform === 'bolt' && authType === 'oauth2_client_credentials' ? 'fleet-integration:api' : undefined);
    const nextHeaderName = customHeaderName || undefined;

    const hasAnySecret = Boolean(nextApiKey || nextPassword || nextClientSecret);
    const hasDraftIdentifier = Boolean(nextClientId || nextUsername || nextAccountId);
    if (!hasAnySecret && !hasDraftIdentifier) {
      res.status(400).json({
        ok: false,
        error: 'Introduza pelo menos o Client ID / Utilizador ou uma Chave API / Senha para guardar.',
      });
      return;
    }

    const secretPayload: IntegrationSecretPayload = {
      apiKey: nextApiKey,
      username: nextUsername,
      password: nextPassword,
      clientId: nextClientId,
      clientSecret: nextClientSecret,
      tokenUrl: nextTokenUrl,
      oauthScope: nextOauthScope,
      accountId: nextAccountId,
      customHeaderName: nextHeaderName,
    };

    const encrypted = encryptSecretPayload(secretPayload, VAULT_MASTER_KEY);
    const nowIso = new Date().toISOString();
    const storedDoc: StoredIntegrationVaultDoc = {
      id: docId,
      platform,
      companyId,
      baseUrl: normalizedBaseUrl,
      authType,
      username: nextUsername,
      clientId: nextClientId,
      accountId: nextAccountId,
      tokenUrl: nextTokenUrl,
      oauthScope: nextOauthScope,
      customHeaderName: nextHeaderName,
      orderingEnabled: platform === 'drive360' ? Boolean(body.orderingEnabled) : false,
      hasApiKey: Boolean(nextApiKey),
      maskedApiKey: maskSecretValue(nextApiKey),
      hasPassword: Boolean(nextPassword),
      maskedPassword: maskSecretValue(nextPassword),
      hasClientSecret: Boolean(nextClientSecret),
      maskedClientSecret: maskSecretValue(nextClientSecret),
      encPayload: encrypted.encPayload,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      keyVersion: encrypted.keyVersion,
      updatedAt: nowIso,
      updatedByUid: req.authUser.uid,
      updatedByEmail: req.authUser.email,
    };

    try {
      await saveVaultDocToFirestore(storedDoc, req.authToken);
      res.json({
        ok: true,
        message: hasAnySecret
          ? `Credenciais guardadas permanentemente no cofre na nuvem para ${SMART_INTEGRATIONS[platform].label}. Não precisará voltar a introduzi-las.`
          : `Identificador (${nextClientId || nextUsername}) guardado permanentemente para ${SMART_INTEGRATIONS[platform].label}. Complete com a Senha / Client Secret para ativar a sincronização automática.`,
        vault: {
          platform,
          companyId,
          source: 'vault',
          configured: hasAnySecret,
          baseUrl: storedDoc.baseUrl,
          authType: storedDoc.authType,
          username: storedDoc.username,
          clientId: storedDoc.clientId,
          accountId: storedDoc.accountId,
          tokenUrl: storedDoc.tokenUrl,
          oauthScope: storedDoc.oauthScope,
          customHeaderName: storedDoc.customHeaderName,
          orderingEnabled: storedDoc.orderingEnabled,
          hasApiKey: storedDoc.hasApiKey,
          maskedApiKey: storedDoc.maskedApiKey,
          hasPassword: storedDoc.hasPassword,
          maskedPassword: storedDoc.maskedPassword,
          hasClientSecret: storedDoc.hasClientSecret,
          maskedClientSecret: storedDoc.maskedClientSecret,
          updatedAt: storedDoc.updatedAt,
          updatedByEmail: storedDoc.updatedByEmail,
        },
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao gravar credenciais no cofre.',
      });
    }
  });

  app.delete('/api/integrations/credentials', requireAuth, async (req, res) => {
    const isServerAdmin = await verifyCallerIsServerAdmin(req);
    if (!isServerAdmin || !req.authToken) {
      res.status(403).json({
        ok: false,
        error: 'Apenas Administradores podem limpar as credenciais de integração da empresa.',
      });
      return;
    }
    const companyId = sanitizeVaultIdSegment(String(req.query.companyId || 'default'), 'default');
    const includeDefault = String(req.query.includeDefault || 'true') !== 'false';
    try {
      await loadVaultDocsFromFirestore(req.authToken);
      const idsToDelete = new Set<string>();
      for (const platform of Object.keys(SMART_INTEGRATIONS) as SmartPlatformKey[]) {
        const scopedId = buildVaultDocId(companyId, platform);
        if (integrationVaultCache.has(scopedId)) {
          idsToDelete.add(scopedId);
        }
        if (includeDefault) {
          const defaultId = buildVaultDocId('default', platform);
          if (integrationVaultCache.has(defaultId)) {
            idsToDelete.add(defaultId);
          }
        }
      }
      for (const [docId, doc] of integrationVaultCache.entries()) {
        if (doc.companyId === companyId) {
          idsToDelete.add(docId);
        }
      }
      let deletedCount = 0;
      for (const docId of idsToDelete) {
        await deleteVaultDocFromFirestore(docId, req.authToken);
        deletedCount += 1;
      }
      res.json({
        ok: true,
        deletedCount,
        message:
          deletedCount > 0
            ? `${deletedCount} credencial(is) de API removida(s) do cofre para esta empresa.`
            : 'Cofre de credenciais já estava limpo para esta empresa.',
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao limpar credenciais da empresa.',
      });
    }
  });

  app.delete('/api/integrations/credentials/:platform', requireAuth, async (req, res) => {
    const isServerAdmin = await verifyCallerIsServerAdmin(req);
    if (!isServerAdmin || !req.authToken) {
      res.status(403).json({
        ok: false,
        error: 'Apenas Administradores podem remover credenciais de API.',
      });
      return;
    }
    const platform = String(req.params.platform || '') as SmartPlatformKey;
    if (!(platform in SMART_INTEGRATIONS)) {
      res.status(400).json({ ok: false, error: 'Plataforma inválida.' });
      return;
    }
    const companyId = sanitizeVaultIdSegment(String(req.query.companyId || 'default'), 'default');
    const docId = buildVaultDocId(companyId, platform);
    const defaultDocId = buildVaultDocId('default', platform);
    try {
      await deleteVaultDocFromFirestore(docId, req.authToken);
      if (docId !== defaultDocId && integrationVaultCache.has(defaultDocId)) {
        await deleteVaultDocFromFirestore(defaultDocId, req.authToken).catch(() => undefined);
      }
      res.json({
        ok: true,
        message: `Credenciais removidas/canceladas do cofre para ${SMART_INTEGRATIONS[platform].label}.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erro ao remover credenciais.',
      });
    }
  });

  app.post('/api/integrations/test', requireAuth, async (req, res) => {
    const { platform, companyId: rawCompanyId } = (req.body ?? {}) as {
      platform?: SmartPlatformKey;
      companyId?: string;
    };
    const cfg = platform ? SMART_INTEGRATIONS[platform] : undefined;
    if (!cfg || !platform) {
      res.status(400).json({ error: 'Plataforma de integração inválida.' });
      return;
    }

    const companyId = sanitizeVaultIdSegment(rawCompanyId || 'default', 'default');
    const runtime = await resolveSmartConnectorRuntime(platform, companyId, req.authToken);
    if (!runtime) {
      res.status(200).json({
        ok: false,
        status: 'pending_config',
        message: `Conector ${cfg.label} pendente de configuração. Clique em "Configurar Chaves & Senha" para guardar os dados da API no cofre seguro do servidor.`,
      });
      return;
    }

    const parsedUrl = isSafePublicHttpsUrl(runtime.baseUrl);
    if (!parsedUrl) {
      res.status(400).json({
        ok: false,
        status: 'error',
        message: `URL inválido configurado para ${cfg.label} (apenas HTTPS público autorizado).`,
      });
      return;
    }

    const authHeadersRes = await buildOutboundAuthHeaders({
      authType: runtime.authType,
      secrets: runtime.secrets,
      validateHttpsUrl: isSafePublicHttpsUrl,
    });
    if (!authHeadersRes.ok) {
      res.status(200).json({ ok: false, status: 'error', message: authHeadersRes.error });
      return;
    }

    try {
      // Official Bolt Fleet Integration API uses POST JSON RPC-style endpoints (e.g. /getCompanies)
      if (platform === 'bolt' && parsedUrl.hostname.endsWith('bolt.eu')) {
        const boltBase = parsedUrl.toString().replace(/\/+$/, '');
        const testEndpoint = boltBase.endsWith('/getCompanies') ? boltBase : `${boltBase}/getCompanies`;
        const resp = await fetch(testEndpoint, {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            ...authHeadersRes.headers,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
        });
        const boltJson = (await resp.json().catch(() => ({}))) as {
          code?: number;
          message?: string;
          data?: { company_ids?: number[] };
        };
        if (!resp.ok || (typeof boltJson.code === 'number' && boltJson.code !== 0)) {
          res.status(200).json({
            ok: false,
            status: 'error',
            httpStatus: resp.status,
            message: `Bolt API respondeu HTTP ${resp.status}${boltJson.message ? ` (${boltJson.message})` : ''}. Verifique Client ID, Client Secret e Scope (fleet-integration:api).`,
          });
          return;
        }
        const companyIds = Array.isArray(boltJson.data?.company_ids) ? boltJson.data?.company_ids : [];
        res.json({
          ok: true,
          status: 'connected',
          source: runtime.source,
          httpStatus: resp.status,
          boltCompanyIds: companyIds,
          message: `Conexão Bolt Frotas confirmada (HTTP ${resp.status}${
            companyIds.length ? ` · Fleet Company ID(s): ${companyIds.join(', ')}` : ''
          }).`,
        });
        return;
      }

      if (platform === 'cartrack') {
        const candidates = buildCartrackCandidateUrls(parsedUrl).filter((u) =>
          Boolean(isSafePublicHttpsUrl(u.toString()))
        );
        let resp: globalThis.Response | null = null;
        let usedUrl = parsedUrl.toString();
        for (const candidate of candidates) {
          usedUrl = candidate.toString();
          const attemptResp = await fetch(usedUrl, {
            method: 'GET',
            signal: AbortSignal.timeout(9000),
            headers: authHeadersRes.headers,
          });
          resp = attemptResp;
          if (attemptResp.ok || (attemptResp.status !== 404 && attemptResp.status !== 405)) {
            break;
          }
        }
        if (!resp || !resp.ok) {
          const st = resp?.status ?? 502;
          const errHint =
            st === 401 || st === 403
              ? 'Utilizador ou API Password recusados pela Cartrack. Confirme o Utilizador (ex.: SIDN00002) e a API Password gerada no FleetWeb → Definições → API.'
              : st === 404
                ? `Endpoint Cartrack devolveu HTTP 404 (${new URL(usedUrl).hostname}${new URL(usedUrl).pathname}). Confirme se a conta está ativa para API REST em Cartrack Portugal (fleetapi-pt.cartrack.com/rest/vehicles/status).`
                : `Cartrack respondeu HTTP ${st}. Verifique credenciais e permissões da API.`;
          res.status(200).json({
            ok: false,
            status: 'error',
            httpStatus: st,
            message: `Conexão falhou: ${errHint}`,
          });
          return;
        }
        const cartrackJson = (await resp.json().catch(() => ({}))) as { data?: unknown[] };
        const count = Array.isArray(cartrackJson.data)
          ? cartrackJson.data.length
          : Array.isArray(cartrackJson)
            ? cartrackJson.length
            : 0;
        res.json({
          ok: true,
          status: 'connected',
          source: runtime.source,
          httpStatus: resp.status,
          vehicleCount: count,
          message: `Conexão Cartrack confirmada (HTTP ${resp.status} · ${count} viatura(s) GPS detetada(s)).`,
        });
        return;
      }

      const resp = await fetch(parsedUrl.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
        headers: authHeadersRes.headers,
      });
      if (!resp.ok) {
        res.status(200).json({
          ok: false,
          status: 'error',
          httpStatus: resp.status,
          message: `Conexão falhou: ${cfg.label} respondeu HTTP ${resp.status}. Verifique chaves, utilizador/senha e permissões da API.`,
        });
        return;
      }

      res.json({
        ok: true,
        status: 'connected',
        source: runtime.source,
        httpStatus: resp.status,
        message: `Conexão autenticada confirmada com ${cfg.label} (HTTP ${resp.status} · ${
          runtime.source === 'vault' ? 'Cofre Encriptado' : 'Variáveis Servidor'
        }).`,
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        status: 'error',
        message: `Erro de rede ao testar ${cfg.label}: ${err instanceof Error ? err.message : 'Timeout/Network error'}`,
      });
    }
  });

  app.post('/api/integrations/sync', requireAuth, async (req, res) => {
    const { platform, startDate, endDate, companyId: rawCompanyId } = (req.body ?? {}) as {
      platform?: SmartPlatformKey;
      startDate?: string;
      endDate?: string;
      companyId?: string;
    };
    const cfg = platform ? SMART_INTEGRATIONS[platform] : undefined;
    if (!cfg || !platform) {
      res.status(400).json({ error: 'Plataforma de integração inválida.' });
      return;
    }

    const companyId = sanitizeVaultIdSegment(rawCompanyId || 'default', 'default');
    const runtime = await resolveSmartConnectorRuntime(platform, companyId, req.authToken);
    if (!runtime) {
      res.status(200).json({
        ok: false,
        status: 'pending_config',
        rows: [],
        message: `A API oficial ${cfg.label} ainda não tem chaves configuradas. Utilize "Configurar Chaves & Senha" ou o importador CSV/Excel/PDF.`,
      });
      return;
    }

    const parsedUrl = isSafePublicHttpsUrl(runtime.baseUrl);
    if (!parsedUrl) {
      res.status(400).json({ ok: false, status: 'error', error: `URL inválido configurado para ${cfg.label}.` });
      return;
    }

    const authHeadersRes = await buildOutboundAuthHeaders({
      authType: runtime.authType,
      secrets: runtime.secrets,
      validateHttpsUrl: isSafePublicHttpsUrl,
    });
    if (!authHeadersRes.ok) {
      res.status(200).json({ ok: false, status: 'error', rows: [], message: authHeadersRes.error });
      return;
    }

    try {
      // Official Bolt Fleet Integration API sync (POST /getCompanies -> /getDrivers + /getVehicles + /getFleetOrders)
      if (platform === 'bolt' && parsedUrl.hostname.endsWith('bolt.eu')) {
        const boltBase = parsedUrl.toString().replace(/\/+(getCompanies|getDrivers|getVehicles|getFleetOrders)?\/?$/, '');
        const postBolt = async (path: string, payload: Record<string, unknown>) => {
          const r = await fetch(`${boltBase}${path}`, {
            method: 'POST',
            signal: AbortSignal.timeout(12000),
            headers: {
              ...authHeadersRes.headers,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
          });
          const j = (await r.json().catch(() => ({}))) as {
            code?: number;
            message?: string;
            data?: Record<string, unknown>;
          };
          return { ok: r.ok && (j.code === undefined || j.code === 0), status: r.status, json: j };
        };

        let boltCompanyId = Number(runtime.secrets.accountId);
        if (!Number.isFinite(boltCompanyId) || boltCompanyId <= 0) {
          const compRes = await postBolt('/getCompanies', {});
          const ids = (compRes.json.data?.company_ids as number[] | undefined) || [];
          if (!compRes.ok || ids.length === 0) {
            res.status(502).json({
              ok: false,
              status: 'error',
              error: `Bolt API não devolveu nenhuma frota associada (HTTP ${compRes.status}${
                compRes.json.message ? ` · ${compRes.json.message}` : ''
              }).`,
            });
            return;
          }
          boltCompanyId = Number(ids[0]);
        }

        const nowSec = Math.floor(Date.now() / 1000);
        const startTs = startDate ? Math.floor(new Date(startDate).getTime() / 1000) : nowSec - 7 * 86400;
        const endTs = endDate ? Math.floor(new Date(`${endDate}T23:59:59Z`).getTime() / 1000) : nowSec;

        const [ordersRes, driversRes] = await Promise.all([
          postBolt('/getFleetOrders', {
            offset: 0,
            limit: 1000,
            company_id: boltCompanyId,
            start_ts: startTs,
            end_ts: endTs,
          }),
          postBolt('/getDrivers', {
            offset: 0,
            limit: 1000,
            company_id: boltCompanyId,
            start_ts: startTs,
            end_ts: endTs,
          }),
        ]);

        const rawOrders = Array.isArray(ordersRes.json.data?.orders)
          ? (ordersRes.json.data?.orders as Record<string, unknown>[])
          : [];
        const rawDrivers = Array.isArray(driversRes.json.data?.drivers)
          ? (driversRes.json.data?.drivers as Record<string, unknown>[])
          : [];

        const normalizedRows = rawOrders.slice(0, 500).map((ord, idx) => {
          const priceObj = (ord.order_price as Record<string, unknown> | undefined) || {};
          const gross = Number(priceObj.ride_price ?? ord.ride_price ?? 0) || 0;
          const commission = Number(priceObj.commission ?? ord.commission ?? 0) || 0;
          const tip = Number(priceObj.tip ?? ord.tip ?? 0) || 0;
          const net = Number(priceObj.net_earnings ?? gross - commission + tip) || 0;
          const ts = Number(ord.order_finished_timestamp ?? ord.order_created_timestamp ?? nowSec);
          return {
            externalReference: String(ord.order_reference || `BOLT-${boltCompanyId}-${idx}`),
            recordDate: new Date(ts * 1000).toISOString().slice(0, 10),
            driverName: String(ord.driver_name || ''),
            driverId: String(ord.driver_uuid || ''),
            vehiclePlate: String(ord.vehicle_license_plate || ''),
            grossAmount: gross,
            commissionAmount: commission,
            tipAmount: tip,
            netAmount: net,
            description: `Viagem Bolt ${String(ord.order_reference || '')}`.trim(),
          };
        });

        res.json({
          ok: true,
          status: 'success',
          boltCompanyId,
          driversFound: rawDrivers.length,
          rows: normalizedRows,
          message: `Sincronização Bolt Frotas (Company #${boltCompanyId}) concluída: ${normalizedRows.length} viagem(ns) e ${rawDrivers.length} motorista(s) sincronizados.`,
        });
        return;
      }

      // Official Cartrack Portugal REST API sync (vehicles/status -> plate, odometer km, GPS)
      if (platform === 'cartrack') {
        const candidates = buildCartrackCandidateUrls(parsedUrl).filter((u) =>
          Boolean(isSafePublicHttpsUrl(u.toString()))
        );
        let resp: globalThis.Response | null = null;
        let usedUrl = parsedUrl.toString();
        for (const candidate of candidates) {
          usedUrl = candidate.toString();
          const attemptResp = await fetch(usedUrl, {
            method: 'GET',
            signal: AbortSignal.timeout(10000),
            headers: authHeadersRes.headers,
          });
          resp = attemptResp;
          if (attemptResp.ok || (attemptResp.status !== 404 && attemptResp.status !== 405)) {
            break;
          }
        }
        if (!resp || !resp.ok) {
          const st = resp?.status ?? 502;
          const reason =
            st === 401 || st === 403
              ? 'Utilizador ou API Password recusados pela Cartrack. Confirme o Utilizador (ex.: SIDN00002) e a API Password nas definições da Cartrack.'
              : st === 404
                ? `Cartrack devolveu HTTP 404 em ${new URL(usedUrl).hostname}${new URL(usedUrl).pathname}. Confirme o URL da API (https://fleetapi-pt.cartrack.com/rest/vehicles/status) e se o acesso API REST está ativo na sua conta.`
                : `Cartrack devolveu HTTP ${st} durante a sincronização. Verifique Utilizador (ex.: SIDN00002) e API Password.`;
          res.status(502).json({
            ok: false,
            status: 'error',
            error: reason,
          });
          return;
        }
        const payload = (await resp.json().catch(() => ({}))) as { data?: Record<string, unknown>[] } | Record<string, unknown>[];
        const list = Array.isArray(payload) ? payload : Array.isArray(payload.data) ? payload.data : [];
        const normalizedRows = list.slice(0, 500).map((v) => {
          const rawOdo = Number(v.odometer ?? v.mileage ?? 0) || 0;
          // Cartrack /rest/vehicles/status reports odometer in meters; convert to km when > 1,000,000
          const odometerKm = rawOdo > 1_000_000 ? Math.round(rawOdo / 1000) : Math.round(rawOdo);
          const loc = (v.location as Record<string, unknown> | undefined) || {};
          return {
            externalReference: `CARTRACK-${String(v.vehicle_id || v.registration || '')}-${String(v.event_ts || new Date().toISOString().slice(0, 10))}`,
            recordDate: String(v.event_ts || new Date().toISOString()).slice(0, 10),
            vehiclePlate: String(v.registration || v.plate || '').trim(),
            odometerKm,
            latitude: Number(v.latitude ?? loc.latitude ?? 0) || undefined,
            longitude: Number(v.longitude ?? loc.longitude ?? 0) || undefined,
            ignition: Boolean(v.ignition),
            speed: Number(v.speed ?? 0) || 0,
            description: String(
              loc.position_description || v.position_description || `Telemetria Cartrack · ${odometerKm.toLocaleString('pt-PT')} km`
            ),
          };
        });

        res.json({
          ok: true,
          status: 'success',
          rows: normalizedRows,
          message: `Sincronização Cartrack concluída: ${normalizedRows.length} viatura(s) GPS & odómetro atualizadas.`,
        });
        return;
      }

      const targetUrl = new URL(parsedUrl.toString());
      if (startDate) targetUrl.searchParams.set('start_date', String(startDate).slice(0, 32));
      if (endDate) targetUrl.searchParams.set('end_date', String(endDate).slice(0, 32));
      const resp = await fetch(targetUrl.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
        headers: authHeadersRes.headers,
      });
      if (!resp.ok) {
        res.status(502).json({
          ok: false,
          status: 'error',
          error: `${cfg.label} devolveu HTTP ${resp.status} durante a sincronização.`,
        });
        return;
      }
      const payload = (await resp.json().catch(() => ({}))) as Record<string, unknown> | unknown[];
      const rows = Array.isArray(payload)
        ? payload
        : Array.isArray(payload.data)
          ? payload.data
          : Array.isArray(payload.items)
            ? payload.items
            : Array.isArray(payload.records)
              ? payload.records
              : [];

      res.json({
        ok: true,
        status: 'success',
        rows: rows.slice(0, 500),
        message: `Sincronização API concluída com ${cfg.label}: ${rows.length} registos recebidos.`,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        status: 'error',
        error: `Falha ao sincronizar com ${cfg.label}.`,
        detail: err instanceof Error ? err.message : 'Sync network error',
      });
    }
  });

  app.post('/api/integrations/parse-pdf', requireAuth, async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Extração de extratos PDF indisponível: GEMINI_API_KEY não configurada no servidor.',
      });
      return;
    }

    const { platform, mimeType, base64 } = (req.body ?? {}) as {
      platform?: SmartPlatformKey;
      mimeType?: string;
      base64?: string;
    };
    const cfg = platform ? SMART_INTEGRATIONS[platform] : undefined;
    const allowedMimes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    if (!cfg || !mimeType || !allowedMimes.has(mimeType) || !base64 || typeof base64 !== 'string') {
      res.status(400).json({ error: 'Plataforma ou ficheiro PDF/imagem inválido.' });
      return;
    }
    if (base64.length > 9_000_000) {
      res.status(413).json({ error: 'Ficheiro demasiado grande para leitura de extrato (máx. ~6.5 MB).' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              text: `És um motor de extração de extratos financeiros e operacionais para a plataforma ${cfg.label} (SAF Rent a Car).
Extrai TODAS as linhas tabulares reais presentes neste documento PDF/imagem. NÃO inventes registos nem dados.
Usa exatamente estas chaves em cada linha extraída:
- recordDate (YYYY-MM-DD)
- vehiclePlate (matrícula se presente)
- driverName (nome do motorista/entregador se presente)
- driverExternalCode (ID motorista na plataforma se presente)
- externalId (referência única / nº fatura / ID viagem ou transação)
- grossAmount (valor bruto numérico)
- feeOrCommission (taxa/comissão numérica)
- tips (gorjetas numéricas)
- incentives (incentivos/bónus numéricos)
- adjustments (ajustes numéricos)
- netAmount (valor líquido numérico)
- tripsCount (número de viagens/entregas)
- fuelLiters (litros de combustível)
- electricKwh (energia kWh)
- cardOrIdentifier (cartão frota ou identificador Via Verde)
- stationOrLocation (posto, pórtico, parque ou localização GPS)
- odometerKm (quilometragem)
- notes (detalhes relevantes)
Devolve um objeto JSON com headers (array de colunas encontradas) e rows (array de objetos).`,
            },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rows: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    recordDate: { type: Type.STRING },
                    vehiclePlate: { type: Type.STRING },
                    driverName: { type: Type.STRING },
                    driverExternalCode: { type: Type.STRING },
                    externalId: { type: Type.STRING },
                    grossAmount: { type: Type.NUMBER },
                    feeOrCommission: { type: Type.NUMBER },
                    tips: { type: Type.NUMBER },
                    incentives: { type: Type.NUMBER },
                    adjustments: { type: Type.NUMBER },
                    netAmount: { type: Type.NUMBER },
                    tripsCount: { type: Type.NUMBER },
                    fuelLiters: { type: Type.NUMBER },
                    electricKwh: { type: Type.NUMBER },
                    cardOrIdentifier: { type: Type.STRING },
                    stationOrLocation: { type: Type.STRING },
                    odometerKm: { type: Type.NUMBER },
                    notes: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse(response.text || '{"rows":[]}') as { rows?: Record<string, unknown>[] };
      const rows = Array.isArray(parsed.rows) ? parsed.rows.slice(0, 300) : [];
      const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
      res.json({ ok: true, headers, rows });
    } catch (err) {
      res.status(502).json({
        error: 'Não foi possível extrair os registos do PDF.',
        detail: err instanceof Error ? err.message : 'PDF extraction error',
      });
    }
  });

  // ==================== SECTION 23: SIDÃO EM AÇÃO (SERVER-SIDE GEMINI AI) ====================
  app.post('/api/ai/sidao', requireAuth, async (req, res) => {
    const authUser = req.authUser!;
    const {
      question,
      roleId,
      customRoles = [],
      contextSnapshot = {},
      history = [],
      companyName = 'SAF Rent a Car',
      currency = 'EUR',
    } = (req.body ?? {}) as {
      question?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      contextSnapshot?: Record<string, unknown>;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      companyName?: string;
      currency?: string;
    };

    if (!question || typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Escreva uma pergunta para o assistente SIDÃO EM AÇÃO.' });
      return;
    }

    const safeCustomRoles = Array.isArray(customRoles) ? customRoles : [];
    const effectiveRoleId = authUser.isBootstrappedSuperAdmin ? 'superadmin' : roleId || 'employee';
    const roleDef = resolveRole(effectiveRoleId, safeCustomRoles);
    const isSuper = authUser.isBootstrappedSuperAdmin || roleDef.id === 'superadmin' || Boolean(roleDef.isGlobalSuperAdmin);

    if (!hasModulePermission(roleDef, 'sidao_ai', 'view', isSuper)) {
      res.status(403).json({
        error: `Acesso negado: o perfil "${roleDef.name}" não tem permissão para consultar o SIDÃO EM AÇÃO.`,
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'SIDÃO EM AÇÃO indisponível: configure GEMINI_API_KEY nos segredos do servidor.',
      });
      return;
    }

    const canSeeFinancials =
      isSuper ||
      hasModulePermission(roleDef, 'finance', 'view_financials', isSuper) ||
      hasModulePermission(roleDef, 'dashboard', 'view_financials', isSuper);

    // Enforce server-side RBAC filtering over context payload
    const sanitizedContext: Record<string, unknown> = { ...(contextSnapshot || {}) };
    if (!canSeeFinancials) {
      delete sanitizedContext.financialSummary;
      delete sanitizedContext.bankAccounts;
      delete sanitizedContext.payablesThisWeek;
      delete sanitizedContext.receivablesPending;
      delete sanitizedContext.overdueClients;
      delete sanitizedContext.dreSummary;
      delete sanitizedContext.depositsSummary;
      delete sanitizedContext.cashFlowForecast;
      sanitizedContext.permissionNotice =
        'Este utilizador NÃO tem permissão para consultar dados financeiros confidenciais. Recusa educadamente divulgar lucros, saldos bancários ou valores financeiros.';
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'UTILIZADOR' : 'SIDÃO EM AÇÃO'}: ${String(h.text || '').slice(0, 600)}`)
            .join('\n')
        : '';

      const systemPrompt = `És o "SIDÃO EM AÇÃO", o assistente executivo de Inteligência Artificial oficial da ${companyName} (SAF RENT A CAR ERP 10.0, Braga, Portugal).
REGRAS INVIOLÁVEIS:
1. Responde em Português de Portugal profissional, claro, objetivo e estruturado.
2. Usa EXCLUSIVAMENTE os dados reais fornecidos no JSON de contexto do ERP abaixo. NUNCA inventes números, faturas, matrículas, motoristas ou valores. Se um dado estiver a zero ou não existir no contexto, afirma-o transparentemente.
3. Respeita estritamente as permissões do utilizador (Perfil: ${roleDef.name}; Pode ver dados financeiros: ${canSeeFinancials ? 'SIM' : 'NÃO'}).
4. Cita sempre a origem exata dos dados usados no campo "dataSources" (ex.: "Financeiro · Contas a Pagar", "Frota · Viaturas", "TVDE · Acertos Semanais", "Cauções · Reembolsáveis").
5. NUNCA executes alterações financeiras ou contratuais automaticamente. Se a pergunta implicar uma ação (ex.: ajustar preço de aluguer, classificar conta SNC, colocar viatura para venda, cobrar atraso, corrigir duplicado), preenche "suggestedAction" com uma proposta clara que ficará sujeita a aprovação humana explícita.
6. Moeda ativa da empresa: ${currency}.`;

      const fullPrompt = `${systemPrompt}

CONTEXTO REAL DO ERP (JSON):
${JSON.stringify(sanitizedContext).slice(0, 48000)}

${recentHistory ? `HISTÓRICO RECENTE DA CONVERSA:\n${recentHistory}\n` : ''}
PERGUNTA ATUAL DO UTILIZADOR:
${question.trim().slice(0, 1500)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: fullPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              dataSources: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              alerts: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              hasSuggestedAction: { type: Type.BOOLEAN },
              suggestedAction: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  category: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  proposedChanges: { type: Type.STRING },
                  estimatedImpactAmount: { type: Type.NUMBER },
                  targetRecordLabel: { type: Type.STRING },
                },
              },
            },
            required: ['answer', 'dataSources', 'alerts', 'hasSuggestedAction'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as {
        answer?: string;
        dataSources?: string[];
        alerts?: string[];
        hasSuggestedAction?: boolean;
        suggestedAction?: {
          title?: string;
          category?: string;
          summary?: string;
          proposedChanges?: string;
          estimatedImpactAmount?: number;
          targetRecordLabel?: string;
        };
      };

      const validCategories = new Set([
        'financial',
        'contractual',
        'accounting',
        'pricing',
        'maintenance',
      ]);

      const suggestedAction =
        parsed.hasSuggestedAction && parsed.suggestedAction?.title
          ? {
              title: String(parsed.suggestedAction.title).slice(0, 160),
              category: validCategories.has(String(parsed.suggestedAction.category))
                ? (String(parsed.suggestedAction.category) as 'financial' | 'contractual' | 'accounting' | 'pricing' | 'maintenance')
                : 'financial',
              summary: String(parsed.suggestedAction.summary || '').slice(0, 800),
              proposedChanges: String(parsed.suggestedAction.proposedChanges || '').slice(0, 1200),
              estimatedImpactAmount: Number(parsed.suggestedAction.estimatedImpactAmount) || 0,
              targetRecordLabel: String(parsed.suggestedAction.targetRecordLabel || '').slice(0, 140),
            }
          : null;

      res.json({
        ok: true,
        answer: String(parsed.answer || 'Não foi possível gerar resposta com os dados atuais.'),
        dataSources: Array.isArray(parsed.dataSources) ? parsed.dataSources.slice(0, 12) : [],
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(0, 10) : [],
        suggestedAction,
        rbacEnforced: {
          role: roleDef.name,
          canSeeFinancials,
        },
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        error: 'O assistente SIDÃO EM AÇÃO encontrou um erro ao consultar o modelo Gemini.',
        detail: err instanceof Error ? err.message : 'Gemini API error',
      });
    }
  });

  app.post('/api/ai/analyze-document', requireAuth, async (req, res) => {
    const authUser = req.authUser!;
    const {
      mimeType,
      base64,
      roleId,
      customRoles = [],
      fileName = '',
    } = (req.body ?? {}) as {
      mimeType?: string;
      base64?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      fileName?: string;
    };

    const roleDef = resolveRole(
      authUser.isBootstrappedSuperAdmin ? 'superadmin' : roleId || 'employee',
      Array.isArray(customRoles) ? customRoles : []
    );
    const isSuper = authUser.isBootstrappedSuperAdmin || roleDef.id === 'superadmin' || Boolean(roleDef.isGlobalSuperAdmin);
    if (!hasModulePermission(roleDef, 'sidao_ai', 'view', isSuper)) {
      res.status(403).json({ error: 'Sem permissão para análise inteligente de documentos.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({ error: 'Serviço de leitura IA indisponível: GEMINI_API_KEY não configurada.' });
      return;
    }

    const allowed = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    if (!mimeType || !allowed.has(mimeType) || !base64 || typeof base64 !== 'string') {
      res.status(400).json({ error: 'Envie um ficheiro PDF, JPG, PNG ou WebP válido.' });
      return;
    }
    if (base64.length > 9_000_000) {
      res.status(413).json({ error: 'Ficheiro demasiado grande para leitura IA (máx. ~6.5 MB).' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              text: `És o motor de leitura inteligente e classificação contabilística SNC da SAF Rent a Car (Portugal).
Analisa o documento (${fileName || 'anexo'}) e extrai apenas dados reais legíveis. NUNCA inventes valores.
Sugere a conta contabilística SNC portuguesa mais provável (ex.: 6242 Combustíveis, 6226 Conservação e Reparação, 6263 Seguros, 6221 Trabalhos Especializados, 611 Custo Mercadorias/Peças, 625 Deslocações/Portagens, 721 Prestações de Serviços) e o centro de custo adequado (Aluguer particular, TVDE, Uber Eats, Oficina, Administração, Compra e venda).`,
            },
            { inlineData: { mimeType, data: base64 } },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              documentType: { type: Type.STRING },
              issuerName: { type: Type.STRING },
              issuerTaxId: { type: Type.STRING },
              documentNumber: { type: Type.STRING },
              documentDate: { type: Type.STRING },
              dueDate: { type: Type.STRING },
              vehiclePlate: { type: Type.STRING },
              netAmount: { type: Type.NUMBER },
              vatAmount: { type: Type.NUMBER },
              totalAmount: { type: Type.NUMBER },
              suggestedSncCode: { type: Type.STRING },
              suggestedSncName: { type: Type.STRING },
              suggestedCostCenter: { type: Type.STRING },
              summary: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
            },
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as Record<string, unknown>;
      res.json({ ok: true, analysis: parsed });
    } catch (err) {
      res.status(502).json({
        error: 'Não foi possível analisar o documento com o SIDÃO EM AÇÃO.',
        detail: err instanceof Error ? err.message : 'Document analysis error',
      });
    }
  });

  // Server-side RBAC Guard Endpoint (Verified by Mandatory Test 4)
  app.post('/api/security/verify-rbac', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      roleId,
      customRoles = [],
      moduleId,
      permission,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      roleId?: string;
      customRoles?: RoleDefinition[];
      moduleId?: ModuleId;
      permission?: PermissionKey;
      enforceRoleForTest?: boolean;
    };

    if (!moduleId || !permission) {
      res.status(400).json({ allowed: false, error: 'moduleId e permission são obrigatórios.' });
      return;
    }

    const useSuper = !enforceRoleForTest && authUser.isBootstrappedSuperAdmin;
    const effectiveRoleId = useSuper ? 'superadmin' : roleId || 'employee';
    const roleDef = resolveRole(effectiveRoleId, Array.isArray(customRoles) ? customRoles : []);
    const isSuper = useSuper || roleDef.id === 'superadmin' || Boolean(roleDef.isGlobalSuperAdmin);
    const allowed = hasModulePermission(roleDef, moduleId, permission, isSuper);

    res.status(allowed ? 200 : 403).json({
      allowed,
      roleId: roleDef.id,
      roleName: roleDef.name,
      moduleId,
      permission,
      reason: allowed
        ? 'Operação autorizada pela política RBAC do servidor.'
        : `Bloqueado pelo servidor (HTTP 403): o perfil "${roleDef.name}" não possui permissão "${permission}" em "${moduleId}".`,
    });
  });

  // ==================== PESSOAS E EMPRESAS: SERVER-SIDE ATTACHMENT & VALIDATION RBAC ====================
  app.post('/api/parties/attachments/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      partyId,
      attachmentId,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      partyId?: string;
      attachmentId?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!partyId || typeof partyId !== 'string' || !attachmentId || typeof attachmentId !== 'string') {
      res.status(400).json({ allowed: false, error: 'partyId e attachmentId são obrigatórios.' });
      return;
    }

    const decision = evaluatePartyServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      permission: 'view_attachments',
      enforceRoleForTest,
    });

    res.status(decision.status).json({
      ...decision,
      partyId,
      attachmentId,
      accessToken: decision.allowed
        ? crypto.createHash('sha256').update(`${authUser.uid}:${partyId}:${attachmentId}:${decision.timestamp}`).digest('hex').slice(0, 24)
        : undefined,
    });
  });

  app.post('/api/parties/validate-document', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      partyId,
      documentKind,
      validated = true,
      validationNotes = '',
      actorDisplayName = '',
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      partyId?: string;
      documentKind?: 'id_document' | 'driving_license';
      validated?: boolean;
      validationNotes?: string;
      actorDisplayName?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!partyId || typeof partyId !== 'string' || !documentKind || !['id_document', 'driving_license'].includes(documentKind)) {
      res.status(400).json({ allowed: false, error: 'partyId e documentKind (id_document | driving_license) são obrigatórios.' });
      return;
    }

    const decision = evaluatePartyServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      permission: 'validate_documents',
      enforceRoleForTest,
    });

    if (!decision.allowed) {
      res.status(403).json(decision);
      return;
    }

    res.status(200).json({
      ...decision,
      partyId,
      documentKind,
      validation: {
        validated: Boolean(validated),
        validatedBy: (actorDisplayName || authUser.email || authUser.uid).slice(0, 120),
        validatedByUid: authUser.uid,
        validatedAt: decision.timestamp,
        validationNotes: String(validationNotes || '').trim().slice(0, 300),
      },
    });
  });

  // ==================== FROTA / VIATURAS: SERVER-SIDE FINANCIAL & ATTACHMENT RBAC ====================
  app.post('/api/vehicles/financials/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      vehicleId,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      vehicleId?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!vehicleId || typeof vehicleId !== 'string') {
      res.status(400).json({ allowed: false, error: 'vehicleId é obrigatório.' });
      return;
    }

    const decision = evaluateVehicleServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      permission: 'view_financials',
      enforceRoleForTest,
    });

    res.status(decision.status).json({
      ...decision,
      vehicleId,
    });
  });

  app.post('/api/vehicles/attachments/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      vehicleId,
      attachmentId,
      isFinancialSensitive = false,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      vehicleId?: string;
      attachmentId?: string;
      isFinancialSensitive?: boolean;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!vehicleId || typeof vehicleId !== 'string' || !attachmentId || typeof attachmentId !== 'string') {
      res.status(400).json({ allowed: false, error: 'vehicleId e attachmentId são obrigatórios.' });
      return;
    }

    const decision = evaluateVehicleServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      permission: isFinancialSensitive ? 'view_financials' : 'access_documents',
      enforceRoleForTest,
    });

    res.status(decision.status).json({
      ...decision,
      vehicleId,
      attachmentId,
      accessToken: decision.allowed
        ? crypto
            .createHash('sha256')
            .update(`${authUser.uid}:${vehicleId}:${attachmentId}:${decision.timestamp}`)
            .digest('hex')
            .slice(0, 24)
        : undefined,
    });
  });

  // ==================== LOCAÇÕES E CONTRATOS: SERVER-SIDE RBAC (6 DISTINCT ACTIONS) ====================
  const VALID_CONTRACT_ACTIONS: ContractServerAction[] = [
    'create',
    'edit_prices',
    'approve_discounts',
    'manage_templates',
    'sign',
    'cancel',
  ];

  app.post('/api/contracts/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      contractId,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: ContractServerAction;
      contractId?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!action || !VALID_CONTRACT_ACTIONS.includes(action)) {
      res.status(400).json({
        allowed: false,
        error: `action inválida. Valores suportados: ${VALID_CONTRACT_ACTIONS.join(', ')}.`,
      });
      return;
    }

    const decision = evaluateContractServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action,
      enforceRoleForTest,
    });

    res.status(decision.status).json({
      ...decision,
      contractId: contractId || undefined,
    });
  });

  app.post('/api/contracts/templates/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      templateId,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      templateId?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    const decision = evaluateContractServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action: 'manage_templates',
      enforceRoleForTest,
    });

    res.status(decision.status).json({
      ...decision,
      templateId: templateId || undefined,
    });
  });

  // ==================== SMART FINANCE SERVER RBAC (7 DISTINCT PERMISSIONS) ====================
  app.post('/api/finance/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      transactionId,
      roleId,
      customRoles = [],
      scopedPermissions,
      companyId,
      branchId,
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: FinanceServerAction;
      transactionId?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      scopedPermissions?: Record<string, Record<string, Record<string, string[]>>>;
      companyId?: string;
      branchId?: string;
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!action || !VALID_FINANCE_ACTIONS.includes(action)) {
      res.status(400).json({
        allowed: false,
        error: `action inválida. Valores suportados: ${VALID_FINANCE_ACTIONS.join(', ')}.`,
      });
      return;
    }

    const decision = evaluateFinanceServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      scopedPermissions: scopedPermissions as Parameters<typeof evaluateFinanceServerPermission>[0]['scopedPermissions'],
      companyId,
      branchId,
      active,
      action,
      enforceRoleForTest,
    });

    res.status(decision.status).json({
      ...decision,
      transactionId: transactionId || undefined,
    });
  });

  // ==================== SMART FINANCE GEMINI AI SUGGESTIONS (PENDING VALIDATION) ====================
  app.post('/api/finance/ai-suggest', requireAuth, async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Sugestões financeiras por IA indisponíveis: GEMINI_API_KEY não configurada no servidor.',
      });
      return;
    }

    const {
      mode,
      description = '',
      amount = 0,
      type = 'expense',
      counterparty = '',
      vehiclePlate = '',
      date = '',
      statementLine,
      candidateTransactions = [],
    } = (req.body ?? {}) as {
      mode?: 'categorize' | 'reconcile';
      description?: string;
      amount?: number;
      type?: 'income' | 'expense';
      counterparty?: string;
      vehiclePlate?: string;
      date?: string;
      statementLine?: {
        id?: string;
        date: string;
        amount: number;
        type: 'credit' | 'debit';
        description: string;
        sourceFormat?: string;
      };
      candidateTransactions?: Array<{
        id: string;
        reference: string;
        date: string;
        dueDate: string;
        amount: number;
        openBalance?: number;
        type: 'income' | 'expense';
        category: string;
        description: string;
        entity?: string;
        vehiclePlate?: string;
      }>;
    };

    if (mode !== 'categorize' && mode !== 'reconcile') {
      res.status(400).json({ error: 'mode inválido. Utilize "categorize" ou "reconcile".' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      if (mode === 'categorize') {
        const cleanDesc = String(description || '').trim().slice(0, 300);
        if (!cleanDesc) {
          res.status(400).json({ error: 'Forneça uma descrição para sugerir a categoria financeira.' });
          return;
        }
        const prompt = `És o assistente financeiro do SAF RENT A CAR ERP (Portugal).
Analisa o lançamento abaixo e sugere a categoria financeira e tipo de operação mais adequados.
Categorias permitidas: rental, tvde_uber, tvde_bolt, tvde_eats, workshop_income, vehicle_sale, installment, services, direct_cost, cost_of_sold_vehicles, purchase, parts, rent, fuel, tolls, insurance, financing, financing_interest, maintenance, tires, salary, commissions, depreciation, tax, income_tax, other.
Tipos de operação permitidos: rental, tvde, uber_eats, slot, vehicle_sale, workshop, admin, marketing, other.
Dados do lançamento:
- Tipo: ${type}
- Descrição: ${cleanDesc}
- Entidade/Contraparte: ${String(counterparty || 'N/A').slice(0, 120)}
- Matrícula: ${String(vehiclePlate || 'N/A').slice(0, 24)}
- Valor: ${Number(amount) || 0} EUR
- Data: ${String(date || 'N/A').slice(0, 20)}

Responde em JSON estruturado com suggestedCategory, suggestedOperationType, confidence (0-100) e reasoning (em português europeu, 1-2 frases concisas).`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                suggestedCategory: { type: Type.STRING },
                suggestedOperationType: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                reasoning: { type: Type.STRING },
              },
              required: ['suggestedCategory', 'suggestedOperationType', 'confidence', 'reasoning'],
            },
          },
        });

        const parsed = JSON.parse(response.text || '{}') as {
          suggestedCategory?: string;
          suggestedOperationType?: string;
          confidence?: number;
          reasoning?: string;
        };

        res.json({
          mode: 'categorize',
          status: 'pending_validation',
          requiresHumanValidation: true,
          suggestedCategory: parsed.suggestedCategory || 'other',
          suggestedOperationType: parsed.suggestedOperationType || 'other',
          confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 75))),
          reasoning: parsed.reasoning || 'Sugestão baseada na descrição e entidade fornecidas.',
          dataSource: `IA Gemini (gemini-4-hydrogen) · Origem: Lançamento "${cleanDesc.slice(0, 60)}" (${counterparty || 'sem entidade'})`,
          suggestedAt: new Date().toISOString(),
        });
        return;
      }

      // mode === 'reconcile'
      if (!statementLine || !statementLine.description) {
        res.status(400).json({ error: 'Forneça statementLine para sugestão de conciliação.' });
        return;
      }

      const trimmedCandidates = (Array.isArray(candidateTransactions) ? candidateTransactions : []).slice(0, 25);
      const prompt = `És o motor de conciliação bancária assistida por IA do SAF RENT A CAR ERP (Portugal).
Analisa a linha de extrato bancário e a lista de lançamentos em aberto. Podes sugerir 1 ou vários lançamentos (conciliação 1:N) cuja soma corresponda ao movimento bancário, ou uma categoria sugerida caso não exista lançamento correspondente.
Linha de extrato:
${JSON.stringify(statementLine)}

Lançamentos candidatos em aberto:
${JSON.stringify(trimmedCandidates)}

Devolve JSON estruturado com:
- suggestedTransactionIds: array de IDs dos lançamentos recomendados (vazio se nenhum corresponder)
- suggestedCategory: categoria financeira sugerida caso seja necessário criar novo lançamento
- confidence: número 0-100
- ambiguous: booleano indicando se há mais de uma hipótese plausível que exige revisão
- reasoning: explicação concisa em português europeu citando referência, valor, data e contraparte.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedTransactionIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              suggestedCategory: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              ambiguous: { type: Type.BOOLEAN },
              reasoning: { type: Type.STRING },
            },
            required: ['suggestedTransactionIds', 'suggestedCategory', 'confidence', 'ambiguous', 'reasoning'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}') as {
        suggestedTransactionIds?: string[];
        suggestedCategory?: string;
        confidence?: number;
        ambiguous?: boolean;
        reasoning?: string;
      };

      const validIds = new Set(trimmedCandidates.map((c) => c.id));
      const safeSuggestedIds = (parsed.suggestedTransactionIds || []).filter((id) => validIds.has(id));

      res.json({
        mode: 'reconcile',
        status: 'pending_validation',
        requiresHumanValidation: true,
        suggestedTransactionIds: safeSuggestedIds,
        suggestedCategory: parsed.suggestedCategory || 'other',
        confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 70))),
        ambiguous: Boolean(parsed.ambiguous),
        reasoning: parsed.reasoning || 'Análise concluída a partir do extrato bancário e lançamentos em aberto.',
        dataSource: `IA Gemini (gemini-4-hydrogen) · Origem: Extrato ${statementLine.sourceFormat?.toUpperCase() || 'BANCÁRIO'} (${statementLine.date}) + ${trimmedCandidates.length} lançamento(s) em aberto`,
        suggestedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao gerar sugestão financeira por IA.',
      });
    }
  });

  // ==================== COMMERCIAL WEBSITE RBAC & SANITIZED PUBLIC API ====================

  interface StoredWebsitePublicRequest {
    id: string;
    inquiryType:
      | 'booking_particular'
      | 'booking_tvde'
      | 'booking_slot'
      | 'booking_uber_eats'
      | 'vehicle_purchase'
      | 'contact';
    modality: WebsiteModality;
    customerName: string;
    customerContact: string;
    customerEmail: string;
    customerPhone: string;
    vehicleId?: string;
    vehicleLabel?: string;
    startDate?: string;
    endDate?: string;
    message?: string;
    consentGiven: boolean;
    consentTimestamp: string;
    status: 'awaiting_confirmation';
    createdAt: string;
  }

  interface WebsitePublicRuntimeState {
    config: PublicWebsiteConfig;
    catalog: PublicWebsiteVehicle[];
    requests: StoredWebsitePublicRequest[];
    updatedAt: string;
  }

  const websiteDataDir = path.resolve(__dirname, '.data');
  const websiteSnapshotFile = path.join(websiteDataDir, 'website-public-snapshot.json');

  const defaultPublicConfig: PublicWebsiteConfig = {
    isExternallyPublished: false,
    siteTitle: 'SAF Rent a Car | Braga',
    brandName: 'SAF Rent a Car | Braga',
    logoUrl: '/src/assets/images/saf_brand_emblem_1797111068827.jpg',
    heroImageUrl: '/src/assets/images/saf_website_hero_1797166332289.jpg',
    heroHeadline: 'Aluguer e venda de viaturas em Braga',
    heroSubheadline:
      'Aluguer particular, frota TVDE, regime SLOT, Uber Eats e viaturas selecionadas para venda em Braga, com atendimento direto da equipa SAF.',
    aboutTitle: 'Sobre a SAF Rent a Car',
    aboutBody:
      'A SAF Rent a Car (Sidnei Faria Unipessoal Lda.) opera em Braga com frota acompanhada em oficina própria, contratos transparentes e atendimento direto.',
    whatsappUrl: OFFICIAL_SAF_CONTACTS.whatsappUrl,
    instagramUrl: OFFICIAL_SAF_CONTACTS.instagramUrl,
    tiktokUrl: OFFICIAL_SAF_CONTACTS.tiktokUrl,
    contactEmail: OFFICIAL_SAF_CONTACTS.contactEmail,
    contactPhone: OFFICIAL_SAF_CONTACTS.contactPhone,
    contactAddress: OFFICIAL_SAF_CONTACTS.contactAddress,
    openingHours: OFFICIAL_SAF_CONTACTS.openingHours,
    seoTitle: 'SAF Rent a Car | Braga — Aluguer e venda de viaturas em Braga',
    seoDescription:
      'Aluguer particular, TVDE, SLOT, Uber Eats e viaturas para venda em Braga. Peça disponibilidade online ou fale connosco pelo WhatsApp.',
    privacyPolicyText:
      'A Sidnei Faria Unipessoal Lda. (SAF Rent a Car | Braga) trata os seus dados pessoais em conformidade com o RGPD (UE 2016/679) exclusivamente para resposta ao seu pedido de disponibilidade ou orçamento.',
    consentBannerText:
      'Utilizamos os seus dados apenas mediante consentimento explícito para processar o seu pedido de disponibilidade ou orçamento.',
    services: DEFAULT_WEBSITE_SERVICES,
    announcements: [],
  };

  function loadWebsiteRuntimeState(): WebsitePublicRuntimeState {
    try {
      if (fs.existsSync(websiteSnapshotFile)) {
        const parsed = JSON.parse(fs.readFileSync(websiteSnapshotFile, 'utf8')) as Partial<WebsitePublicRuntimeState>;
        return {
          config: parsed.config ? { ...defaultPublicConfig, ...parsed.config } : { ...defaultPublicConfig },
          catalog: Array.isArray(parsed.catalog) ? parsed.catalog : [],
          requests: Array.isArray(parsed.requests) ? parsed.requests : [],
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    } catch {
      // Fallback to safe private-preview defaults
    }
    return {
      config: { ...defaultPublicConfig },
      catalog: [],
      requests: [],
      updatedAt: new Date().toISOString(),
    };
  }

  function persistWebsiteRuntimeState(state: WebsitePublicRuntimeState) {
    try {
      if (!fs.existsSync(websiteDataDir)) {
        fs.mkdirSync(websiteDataDir, { recursive: true });
      }
      fs.writeFileSync(websiteSnapshotFile, JSON.stringify(state, null, 2), 'utf8');
    } catch {
      // Non-fatal in read-only containers; in-memory state remains authoritative
    }
  }

  let websiteRuntimeState: WebsitePublicRuntimeState = loadWebsiteRuntimeState();

  async function tryAuthorizeStaffPreview(req: Request): Promise<boolean> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return false;
    const token = authHeader.slice(7).trim();
    if (!token) return false;
    try {
      const verified = await verifyFirebaseIdToken(token);
      return Boolean(verified.uid);
    } catch {
      return false;
    }
  }

  // Server-side RBAC check for Website management and publication
  app.post('/api/website/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      roleId,
      active = true,
      customRoles = [],
      action = 'edit_content',
    } = (req.body ?? {}) as {
      roleId?: string;
      active?: boolean;
      customRoles?: RoleDefinition[];
      action?: WebsiteServerAction;
    };

    const validActions: WebsiteServerAction[] = [
      'view_preview',
      'edit_content',
      'edit_listings',
      'publish_website',
      'manage_requests',
    ];
    if (!validActions.includes(action)) {
      res.status(400).json({ allowed: false, reason: 'Ação de website inválida.' });
      return;
    }

    const result = evaluateWebsiteServerPermission({
      actorUid: authUser.uid,
      roleId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      active,
      customRoles,
      action,
    });
    res.status(result.statusCode).json({
      ...result,
      verifiedUid: authUser.uid,
      verifiedEmail: authUser.email,
      utcTimestamp: new Date().toISOString(),
    });
  });

  // Sync strictly sanitized website config + public catalog from ERP to server public API
  app.post('/api/website/sync-snapshot', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      roleId,
      active = true,
      customRoles = [],
      config,
      vehicles = [],
      contracts = [],
      brandName = 'SAF Rent a Car | Braga',
    } = (req.body ?? {}) as {
      roleId?: string;
      active?: boolean;
      customRoles?: RoleDefinition[];
      config?: WebsiteConfig;
      vehicles?: Vehicle[];
      contracts?: Contract[];
      brandName?: string;
    };

    if (!config || typeof config !== 'object') {
      res.status(400).json({ error: 'Configuração de website em falta.' });
      return;
    }

    const togglingPublish =
      Boolean(config.isExternallyPublished) !== Boolean(websiteRuntimeState.config.isExternallyPublished);
    const guard = evaluateWebsiteServerPermission({
      actorUid: authUser.uid,
      roleId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      active,
      customRoles,
      action: togglingPublish ? 'publish_website' : 'edit_content',
    });

    if (!guard.allowed) {
      res.status(guard.statusCode).json(guard);
      return;
    }

    const safeConfig = projectPublicWebsiteConfig(config, brandName);
    const safeCatalog = buildPublicWebsiteCatalog(
      Array.isArray(vehicles) ? vehicles : [],
      Array.isArray(config.listings) ? config.listings : [],
      Array.isArray(contracts) ? contracts : []
    );

    websiteRuntimeState = {
      ...websiteRuntimeState,
      config: safeConfig,
      catalog: safeCatalog,
      updatedAt: new Date().toISOString(),
    };
    persistWebsiteRuntimeState(websiteRuntimeState);

    res.json({
      ok: true,
      isExternallyPublished: safeConfig.isExternallyPublished,
      publishedVehiclesCount: safeCatalog.length,
      updatedAt: websiteRuntimeState.updatedAt,
    });
  });

  // Public Website Config (gated by private preview until published)
  app.get('/api/public/website/config', async (req, res) => {
    const isStaffPreview = await tryAuthorizeStaffPreview(req);
    if (!websiteRuntimeState.config.isExternallyPublished && !isStaffPreview) {
      res.status(403).json({
        previewOnly: true,
        isExternallyPublished: false,
        message: 'O website SAF Rent a Car | Braga encontra-se em pré-visualização privada até autorização para publicação.',
      });
      return;
    }
    res.json({
      previewMode: !websiteRuntimeState.config.isExternallyPublished,
      config: websiteRuntimeState.config,
    });
  });

  // Public Website Catalog (strictly whitelisted fields only — NEVER exposes private fleet/client/purchase data)
  app.get('/api/public/website/catalog', async (req, res) => {
    const isStaffPreview = await tryAuthorizeStaffPreview(req);
    if (!websiteRuntimeState.config.isExternallyPublished && !isStaffPreview) {
      res.status(403).json({
        previewOnly: true,
        isExternallyPublished: false,
        message: 'O website SAF Rent a Car | Braga encontra-se em pré-visualização privada até autorização para publicação.',
      });
      return;
    }

    const modality = typeof req.query.modality === 'string' ? req.query.modality.trim() : 'all';
    const validModalities = new Set(['particular', 'tvde', 'slot', 'uber_eats', 'sale']);
    const items =
      modality !== 'all' && validModalities.has(modality)
        ? websiteRuntimeState.catalog.filter((v) => v.categories.includes(modality as WebsiteModality))
        : websiteRuntimeState.catalog;

    res.json({
      previewMode: !websiteRuntimeState.config.isExternallyPublished,
      total: items.length,
      vehicles: items,
    });
  });

  // Public Website Single Vehicle (404 when unpublished/removed)
  app.get('/api/public/website/vehicles/:id', async (req, res) => {
    const isStaffPreview = await tryAuthorizeStaffPreview(req);
    if (!websiteRuntimeState.config.isExternallyPublished && !isStaffPreview) {
      res.status(403).json({
        previewOnly: true,
        isExternallyPublished: false,
        message: 'O website SAF Rent a Car | Braga encontra-se em pré-visualização privada até autorização para publicação.',
      });
      return;
    }

    const vehicle = websiteRuntimeState.catalog.find((v) => v.id === req.params.id);
    if (!vehicle) {
      res.status(404).json({ error: 'Anúncio de viatura não encontrado ou removido do site.' });
      return;
    }
    res.json({ vehicle });
  });

  // Public Website Availability / Quote Request -> saved with status "awaiting_confirmation" ("A aguardar confirmação")
  app.post('/api/public/website/requests', async (req, res) => {
    const isStaffPreview = await tryAuthorizeStaffPreview(req);
    if (!websiteRuntimeState.config.isExternallyPublished && !isStaffPreview) {
      res.status(403).json({
        previewOnly: true,
        isExternallyPublished: false,
        message: 'Envio bloqueado: website em pré-visualização privada.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      customerName?: string;
      customerContact?: string;
      customerEmail?: string;
      customerPhone?: string;
      modality?: WebsiteModality;
      startDate?: string;
      endDate?: string;
      vehicleId?: string;
      vehicleLabel?: string;
      message?: string;
      consentGiven?: boolean;
    };

    const linkedVehicle = body.vehicleId
      ? websiteRuntimeState.catalog.find((v) => v.id === body.vehicleId)
      : undefined;

    const validation = validatePublicAvailabilityRequest({
      ...body,
      vehicleLabel: body.vehicleLabel || (linkedVehicle ? `${linkedVehicle.brand} ${linkedVehicle.model}` : undefined),
    });

    if (!validation.valid || !validation.normalized) {
      res.status(400).json({ error: validation.error || 'Pedido inválido.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const record: StoredWebsitePublicRequest = {
      id: `wreq_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      ...validation.normalized,
      consentGiven: true,
      consentTimestamp: nowIso,
      createdAt: nowIso,
    };

    websiteRuntimeState = {
      ...websiteRuntimeState,
      requests: [record, ...websiteRuntimeState.requests].slice(0, 300),
      updatedAt: nowIso,
    };
    persistWebsiteRuntimeState(websiteRuntimeState);

    res.status(201).json({
      ok: true,
      id: record.id,
      status: record.status,
      statusLabel: 'A aguardar confirmação',
      request: record,
    });
  });

  // ERP Staff retrieval of incoming public website requests (RBAC enforced)
  app.post('/api/website/requests/list', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      roleId,
      active = true,
      customRoles = [],
    } = (req.body ?? {}) as {
      roleId?: string;
      active?: boolean;
      customRoles?: RoleDefinition[];
    };

    const guard = evaluateWebsiteServerPermission({
      actorUid: authUser.uid,
      roleId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      active,
      customRoles,
      action: 'manage_requests',
    });

    if (!guard.allowed) {
      res.status(guard.statusCode).json(guard);
      return;
    }

    res.json({
      requests: websiteRuntimeState.requests,
      isExternallyPublished: websiteRuntimeState.config.isExternallyPublished,
    });
  });

  // ==================== REPORTS SERVER RBAC & REDACTED QUERY ====================
  app.post('/api/reports/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      reportId = 'executive',
      roleId,
      customRoles = [],
      active = true,
      companyId,
      allowedCompanyIds,
      branchId,
      allowedBranchIds,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: ReportServerAction;
      reportId?: ReportId;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      companyId?: string;
      allowedCompanyIds?: string[];
      branchId?: string;
      allowedBranchIds?: string[];
      enforceRoleForTest?: boolean;
    };

    if (!action || !VALID_REPORT_ACTIONS.includes(action)) {
      res.status(400).json({
        allowed: false,
        error: `action inválida. Valores suportados: ${VALID_REPORT_ACTIONS.join(', ')}.`,
      });
      return;
    }

    const decision = evaluateReportServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action,
      reportId,
      companyId,
      allowedCompanyIds,
      branchId,
      allowedBranchIds,
      enforceRoleForTest,
    });

    res.status(decision.status).json(decision);
  });

  app.post('/api/reports/query', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action = 'view',
      roleId,
      customRoles = [],
      active = true,
      allowedCompanyIds,
      allowedBranchIds,
      enforceRoleForTest = false,
      bundle,
      filters,
    } = (req.body ?? {}) as {
      action?: ReportServerAction;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      allowedCompanyIds?: string[];
      allowedBranchIds?: string[];
      enforceRoleForTest?: boolean;
      bundle?: ReportDataBundle;
      filters?: ReportFilterState;
    };

    if (!filters || !filters.reportId || !bundle) {
      res.status(400).json({ allowed: false, error: 'filters e bundle são obrigatórios.' });
      return;
    }

    const result = executeAuthorizedReportQuery({
      auth: {
        uid: authUser.uid,
        email: authUser.email,
        isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
        roleId,
        customRoles,
        active,
        action,
        reportId: filters.reportId,
        companyId: filters.companyId,
        allowedCompanyIds,
        branchId: filters.branchId,
        allowedBranchIds,
        enforceRoleForTest,
      },
      bundle,
      filters,
    });

    res.status(result.decision.status).json({
      ...result.decision,
      report: result.report,
    });
  });

  // ==================== SEMINOVOS SERVER RBAC ====================
  app.post('/api/seminovos/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: SeminovosServerAction;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!action || !VALID_SEMINOVOS_ACTIONS.includes(action)) {
      res.status(400).json({
        allowed: false,
        error: `action inválida. Valores suportados: ${VALID_SEMINOVOS_ACTIONS.join(', ')}.`,
      });
      return;
    }

    const decision = evaluateSeminovosServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action,
      enforceRoleForTest,
    });

    res.status(decision.status).json(decision);
  });

  // ==================== WORKSHOP & MAINTENANCE SERVER RBAC ====================
  app.post('/api/workshop/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: WorkshopServerAction;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!action || !VALID_WORKSHOP_ACTIONS.includes(action)) {
      res.status(400).json({
        allowed: false,
        error: `action inválida. Valores suportados: ${VALID_WORKSHOP_ACTIONS.join(', ')}.`,
      });
      return;
    }

    const decision = evaluateWorkshopServerPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action,
      enforceRoleForTest,
    });

    res.status(decision.status).json(decision);
  });

  // ==================== DRIVE360 / BRIGHTMOTIVE CONNECTOR ROUTES ====================
  const extractEmbeddedPdfText = (buf: Buffer): string => {
    // Extracts readable strings from both uncompressed PDF text operators AND FlateDecode compressed streams
    const chunks: string[] = [];
    const extractStringsFromContent = (content: string) => {
      // Handle escaped parentheses inside PDF literal strings
      const parensRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let m: RegExpExecArray | null;
      while ((m = parensRe.exec(content)) !== null && chunks.length < 1500) {
        const unescaped = m[1]
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, ' ')
          .replace(/\\t/g, ' ')
          .replace(/\\\(/g, '(')
          .replace(/\\\)/g, ')')
          .replace(/\\\\/g, '\\');
        const cleaned = unescaped.replace(/[^\x20-\x7E\xC0-\xFF\n]/g, ' ').trim();
        if (cleaned.length >= 2) chunks.push(cleaned);
      }
    };

    const latin = buf.toString('latin1');
    // 1. Decompress FlateDecode / zlib streams (most modern & compressed PDFs like CheckViatura)
    const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let sm: RegExpExecArray | null;
    while ((sm = streamRe.exec(latin)) !== null && chunks.length < 1500) {
      const rawStream = Buffer.from(sm[1], 'latin1');
      let inflated: Buffer | null = null;
      try {
        inflated = zlib.inflateSync(rawStream);
      } catch {
        try {
          inflated = zlib.inflateRawSync(rawStream);
        } catch {
          inflated = null;
        }
      }
      if (inflated) {
        const txt = inflated.toString('latin1');
        if (txt.includes('BT') || txt.includes('Tj') || txt.includes('TJ')) {
          extractStringsFromContent(txt);
        }
      }
    }

    // 2. Also scan uncompressed literal strings as fallback
    if (chunks.length < 15) {
      extractStringsFromContent(latin);
    }
    return chunks.join('\n');
  };

  const extractInteractionJsonText = (interaction: unknown): string => {
    const obj = interaction as {
      output_text?: string;
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; text?: string }>;
        text?: string;
      }>;
      outputs?: Array<{ type?: string; text?: string }>;
    };

    let raw = '';
    // Primary (@google/genai >= 2.4 / 3.x Interactions API): interaction.output_text
    if (typeof obj?.output_text === 'string' && obj.output_text.trim()) {
      raw = obj.output_text.trim();
    } else if (Array.isArray(obj?.steps)) {
      // Secondary: walk trailing model_output steps
      const parts: string[] = [];
      for (const step of obj.steps) {
        if (!step) continue;
        if (typeof step.text === 'string' && step.text.trim()) {
          parts.push(step.text);
        } else if (Array.isArray(step.content)) {
          for (const item of step.content) {
            if (item && item.type === 'text' && typeof item.text === 'string') {
              parts.push(item.text);
            }
          }
        }
      }
      raw = parts.join('\n').trim();
    } else if (Array.isArray(obj?.outputs)) {
      const textOut = obj.outputs.find((o) => o && o.type === 'text' && typeof o.text === 'string');
      raw = (textOut?.text || '').trim();
    }

    if (!raw) return '{}';
    // Strip markdown code fences if present
    const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return unfenced.slice(firstBrace, lastBrace + 1);
    }
    return unfenced || '{}';
  };

  app.post('/api/drive360/search', requireAuth, async (req, res) => {
    const authUser = req.authUser!;
    const {
      plate,
      vin,
      oeReference,
      manufacturerRef,
      description,
      roleId,
      customRoles = [],
      active = true,
    } = (req.body ?? {}) as {
      plate?: string;
      vin?: string;
      oeReference?: string;
      manufacturerRef?: string;
      description?: string;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
    };

    const rbac = evaluateTvdeConnectorPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action: 'drive360_search',
    });
    if (!rbac.allowed) {
      res.status(rbac.status).json(rbac);
      return;
    }

    const companyId = sanitizeVaultIdSegment(String((req.body as { companyId?: string })?.companyId || 'default'), 'default');
    const vaultRuntime = await resolveSmartConnectorRuntime('drive360', companyId, req.authToken);
    const baseUrl = vaultRuntime?.baseUrl || (process.env.DRIVE360_API_URL || process.env.BRIGHTMOTIVE_API_URL || '').trim();
    const apiKey = vaultRuntime?.secrets.apiKey || (process.env.DRIVE360_API_KEY || process.env.BRIGHTMOTIVE_API_KEY || '').trim();
    const accountId = vaultRuntime?.secrets.accountId || (process.env.DRIVE360_ACCOUNT_ID || '').trim();
    const consultedAt = new Date().toISOString();

    if (!baseUrl || (!apiKey && !vaultRuntime)) {
      res.status(200).json({
        ok: false,
        pendingTechnicalAccess: true,
        statusLabel: 'A aguardar acesso técnico',
        consultedAt,
        items: [],
        message:
          'Conector Drive360 / Brightmotive está em estado "A aguardar acesso técnico". Guarde as chaves na Central de Integrações ou importe ficheiro CSV/Excel.',
      });
      return;
    }

    const parsedUrl = isSafePublicHttpsUrl(baseUrl);
    if (!parsedUrl) {
      res.status(500).json({ ok: false, error: 'URL Drive360 inválido no servidor (apenas HTTPS público).' });
      return;
    }

    const authHeadersRes = vaultRuntime
      ? await buildOutboundAuthHeaders({
          authType: vaultRuntime.authType,
          secrets: vaultRuntime.secrets,
          validateHttpsUrl: isSafePublicHttpsUrl,
        })
      : {
          ok: true as const,
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...(accountId ? { 'X-Account-Id': accountId } : {}),
          },
        };
    if (!authHeadersRes.ok) {
      res.status(200).json({ ok: false, consultedAt, items: [], message: authHeadersRes.error });
      return;
    }

    try {
      const target = new URL(parsedUrl.toString());
      if (plate) target.searchParams.set('plate', String(plate).trim().slice(0, 20));
      if (vin) target.searchParams.set('vin', String(vin).trim().slice(0, 24));
      if (oeReference) target.searchParams.set('oe', String(oeReference).trim().slice(0, 40));
      if (manufacturerRef) target.searchParams.set('ref', String(manufacturerRef).trim().slice(0, 40));
      if (description) target.searchParams.set('q', String(description).trim().slice(0, 80));

      const resp = await fetch(target.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(8000),
        headers: authHeadersRes.headers,
      });
      if (!resp.ok) {
        res.status(502).json({
          ok: false,
          consultedAt,
          error: `Drive360 / Brightmotive devolveu HTTP ${resp.status}.`,
        });
        return;
      }
      const data = (await resp.json().catch(() => ({}))) as { items?: unknown[]; results?: unknown[]; data?: unknown[] };
      const items = Array.isArray(data.items)
        ? data.items
        : Array.isArray(data.results)
          ? data.results
          : Array.isArray(data.data)
            ? data.data
            : [];
      res.json({ ok: true, consultedAt, items: items.slice(0, 100), source: 'drive360_api' });
    } catch (err) {
      res.status(502).json({
        ok: false,
        consultedAt,
        error: 'Falha ao comunicar com a API Drive360 / Brightmotive.',
        detail: err instanceof Error ? err.message : 'Drive360 search error',
      });
    }
  });

  app.post('/api/drive360/order', requireAuth, async (req, res) => {
    const authUser = req.authUser!;
    const {
      idempotencyKey,
      orderNumber,
      vehiclePlate,
      items = [],
      roleId,
      customRoles = [],
      active = true,
    } = (req.body ?? {}) as {
      idempotencyKey?: string;
      orderNumber?: string;
      vehiclePlate?: string;
      items?: Array<{ sku?: string; description: string; quantity: number; unitPrice: number }>;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
    };

    const rbac = evaluateTvdeConnectorPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action: 'drive360_order',
    });
    if (!rbac.allowed) {
      res.status(rbac.status).json(rbac);
      return;
    }

    const orderCompanyId = sanitizeVaultIdSegment(String((req.body as { companyId?: string })?.companyId || 'default'), 'default');
    const vaultRuntime = await resolveSmartConnectorRuntime('drive360', orderCompanyId, req.authToken);
    const baseUrl = vaultRuntime?.baseUrl || (process.env.DRIVE360_API_URL || process.env.BRIGHTMOTIVE_API_URL || '').trim();
    const apiKey = vaultRuntime?.secrets.apiKey || (process.env.DRIVE360_API_KEY || process.env.BRIGHTMOTIVE_API_KEY || '').trim();
    const orderingEnabled = vaultRuntime
      ? Boolean(vaultRuntime.orderingEnabled)
      : String(process.env.DRIVE360_ORDER_ENABLED || '').toLowerCase() === 'true';

    if (!baseUrl || !apiKey || !orderingEnabled) {
      res.status(200).json({
        ok: false,
        sentViaApi: false,
        pendingTechnicalAccess: true,
        statusLabel: 'A aguardar acesso técnico',
        message:
          'Envio de encomendas via API Drive360 não está habilitado para a conta da SAF. Guarde o rascunho/encomenda do portal Drive360 e continue com a receção parcial normal.',
      });
      return;
    }

    if (!idempotencyKey || !orderNumber || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ ok: false, error: 'Chave de idempotência, número da ordem e linhas de peças são obrigatórios.' });
      return;
    }

    const parsedUrl = isSafePublicHttpsUrl(baseUrl);
    if (!parsedUrl) {
      res.status(500).json({ ok: false, error: 'URL Drive360 inválido no servidor (HTTPS obrigatório).' });
      return;
    }

    const statusUrl = new URL('/orders/status', parsedUrl);
    statusUrl.searchParams.set('idempotencyKey', idempotencyKey);
    const orderUrl = new URL('/orders', parsedUrl);

    const checkExternalStatus = async () => {
      const checkResp = await fetch(statusUrl.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(6000),
        headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      });
      if (!checkResp.ok) return { found: false };
      const j = (await checkResp.json().catch(() => ({}))) as { externalOrderRef?: string; status?: string };
      return j.externalOrderRef ? { found: true, externalOrderRef: j.externalOrderRef, status: j.status } : { found: false };
    };

    try {
      const pre = await checkExternalStatus();
      if (pre.found) {
        res.json({
          ok: true,
          sentViaApi: false,
          duplicatePrevented: true,
          externalOrderRef: pre.externalOrderRef,
          externalOrderStatus: pre.status || 'confirmed',
          message: `Encomenda já existente na Drive360 (${pre.externalOrderRef}). Duplicado bloqueado.`,
        });
        return;
      }

      const sendResp = await fetch(orderUrl.toString(), {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ orderNumber, vehiclePlate, idempotencyKey, items }),
      });

      if (sendResp.ok) {
        const created = (await sendResp.json().catch(() => ({}))) as { externalOrderRef?: string; id?: string; status?: string };
        res.json({
          ok: true,
          sentViaApi: true,
          externalOrderRef: created.externalOrderRef || created.id || `D360-${orderNumber}`,
          externalOrderStatus: created.status || 'sent',
          message: 'Encomenda enviada com sucesso pela API Drive360.',
        });
        return;
      }

      // Response failed — verify status before suggesting retry!
      const post = await checkExternalStatus().catch(() => ({ found: false as const }));
      if (post.found) {
        res.json({
          ok: true,
          sentViaApi: false,
          recoveredFromStatusCheck: true,
          duplicatePrevented: true,
          externalOrderRef: post.externalOrderRef,
          externalOrderStatus: post.status || 'confirmed',
          message: `A resposta falhou, mas a verificação confirmou a encomenda ${post.externalOrderRef}. Duplicado evitado.`,
        });
        return;
      }

      res.status(502).json({
        ok: false,
        sentViaApi: false,
        error: `API Drive360 devolveu HTTP ${sendResp.status} (estado verificado: não duplicada).`,
      });
    } catch (err) {
      const post = await checkExternalStatus().catch(() => ({ found: false as const }));
      if (post.found) {
        res.json({
          ok: true,
          sentViaApi: false,
          recoveredFromStatusCheck: true,
          duplicatePrevented: true,
          externalOrderRef: post.externalOrderRef,
          externalOrderStatus: post.status || 'confirmed',
          message: `Timeout no envio, mas a encomenda ${post.externalOrderRef} foi confirmada na verificação de estado.`,
        });
        return;
      }
      res.status(502).json({
        ok: false,
        sentViaApi: false,
        error: 'Falha de comunicação ao enviar encomenda Drive360.',
        detail: err instanceof Error ? err.message : 'Drive360 order error',
      });
    }
  });

  // ==================== FLEET CONNECTORS PDF OCR DRAFT (GEMINI INTERACTIONS API) ====================
  app.post('/api/integrations/ocr-document', requireAuth, async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({ error: 'Serviço OCR indisponível: GEMINI_API_KEY não configurada no servidor.' });
      return;
    }

    const { platform, mimeType, base64, fileName } = (req.body ?? {}) as {
      platform?: SmartPlatformKey;
      mimeType?: string;
      base64?: string;
      fileName?: string;
    };

    const allowedMimes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
    const cfg = platform ? SMART_INTEGRATIONS[platform] : undefined;
    if (!cfg || !mimeType || !allowedMimes.has(mimeType) || !base64 || typeof base64 !== 'string') {
      res.status(400).json({ error: 'Conector ou documento PDF/imagem inválido.' });
      return;
    }
    if (base64.length > 9_000_000) {
      res.status(413).json({ error: 'Ficheiro excede o limite de processamento OCR.' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        input: [
          {
            type: 'text',
            text: `Extrai dados reais desta fatura/extrato de ${cfg.label} (ficheiro: ${fileName || 'documento'}) para rascunho editável no ERP da SAF Rent a Car.
NUNCA inventes movimentos. Se o PDF tiver apenas o total da fatura sem linhas de detalhe por cartão/matrícula/data-hora, devolve rows como array vazio [] e preenche invoiceNumber, issueDate, supplierName e invoiceTotalGross.
Datas no formato YYYY-MM-DD e horas em HH:mm (ou occurredAt em YYYY-MM-DDTHH:mm).`,
          },
          {
            type: mimeType === 'application/pdf' ? 'document' : 'image',
            data: base64,
            mime_type: mimeType,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              supplierName: { type: 'string' },
              invoiceNumber: { type: 'string' },
              issueDate: { type: 'string' },
              dueDate: { type: 'string' },
              invoiceTotalGross: { type: 'number' },
              hasDetailLines: { type: 'boolean' },
              rows: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    recordDate: { type: 'string' },
                    recordTime: { type: 'string' },
                    vehiclePlate: { type: 'string' },
                    cardOrIdentifier: { type: 'string' },
                    driverName: { type: 'string' },
                    driverExternalCode: { type: 'string' },
                    externalId: { type: 'string' },
                    fuelTypeLabel: { type: 'string' },
                    fuelLiters: { type: 'number' },
                    electricKwh: { type: 'number' },
                    stationOrLocation: { type: 'string' },
                    paymentStatus: { type: 'string' },
                    grossAmount: { type: 'number' },
                    feeOrCommission: { type: 'number' },
                    adjustments: { type: 'number' },
                    netAmount: { type: 'number' },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse(extractInteractionJsonText(interaction)) as {
        supplierName?: string;
        invoiceNumber?: string;
        issueDate?: string;
        dueDate?: string;
        invoiceTotalGross?: number;
        hasDetailLines?: boolean;
        rows?: Record<string, unknown>[];
      };
      const rows = Array.isArray(parsed.rows) ? parsed.rows.slice(0, 300) : [];
      const missingDetailLines = rows.length === 0;

      res.json({
        ok: true,
        source: 'gemini_ocr_draft',
        supplierName: parsed.supplierName || cfg.label,
        invoiceNumber: parsed.invoiceNumber || '',
        issueDate: parsed.issueDate || '',
        dueDate: parsed.dueDate || '',
        invoiceTotalGross: Number(parsed.invoiceTotalGross) || 0,
        missingDetailLines,
        unattributedNotice: missingDetailLines
          ? 'Despesa por atribuir: este documento não apresenta linhas de detalhe por cartão/viatura. Pode anexar o detalhe CSV/Excel ou atribuir manualmente.'
          : undefined,
        rows,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: 'Não foi possível preparar o rascunho OCR do documento.',
        detail: err instanceof Error ? err.message : 'OCR error',
      });
    }
  });

  // ==================== CHECKVIATURA / DUA VEHICLE DOCUMENT IMPORT ====================
  app.post('/api/vehicles/import-document', requireAuth, async (req, res) => {
    const {
      documentType = 'checkviatura',
      mimeType,
      base64,
      fileName = 'documento.pdf',
      rawText,
    } = (req.body ?? {}) as {
      documentType?: 'checkviatura' | 'dua';
      mimeType?: string;
      base64?: string;
      fileName?: string;
      rawText?: string;
    };

    const allowedMimes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain']);
    if (!rawText && (!mimeType || !allowedMimes.has(mimeType) || !base64 || typeof base64 !== 'string')) {
      res.status(400).json({ error: 'Envie um relatório CheckViatura em PDF ou DUA em PDF/foto (JPG, PNG, WebP).' });
      return;
    }
    if (base64 && base64.length > 20_000_000) {
      res.status(413).json({ ok: false, error: 'Ficheiro demasiado grande para leitura (máx. ~15 MB).' });
      return;
    }

    // 1. Try embedded text extraction first (PDF text or plain text) before OCR!
    let candidateText = typeof rawText === 'string' ? rawText : '';
    if (!candidateText && base64 && (mimeType === 'application/pdf' || mimeType === 'text/plain')) {
      try {
        const buf = Buffer.from(base64, 'base64');
        candidateText = mimeType === 'text/plain' ? buf.toString('utf8') : extractEmbeddedPdfText(buf);
      } catch {
        candidateText = '';
      }
    }

    if (candidateText.trim().length >= 20) {
      const textExtracted = parseVehicleDocumentText(candidateText);
      const foundCount = [
        textExtracted.plate,
        textExtracted.brand,
        textExtracted.model,
        textExtracted.vin,
        textExtracted.firstRegistrationDate,
        textExtracted.fuelType,
      ].filter(Boolean).length;

      if (foundCount >= 2) {
        res.json({
          ok: true,
          extractionMethod: 'pdf_text',
          source: documentType === 'dua' ? 'dua_pdf' : 'checkviatura_pdf',
          documentRef: fileName,
          extracted: textExtracted,
        });
        return;
      }
    }

    // 2. Fallback to server-side Gemini OCR via Interactions API (gemini-4-hydrogen)
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'O PDF não contém texto selecionável suficiente e a chave GEMINI_API_KEY para OCR não está configurada no servidor.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        input: [
          {
            type: 'text',
            text: `Extrai TODOS os dados técnicos visíveis deste ${documentType === 'dua' ? 'DUA (Documento Único Automóvel português)' : 'relatório CheckViatura (Portugal)'} (ficheiro: ${fileName}).
REGRAS ESTRITAS:
- Devolve JSON válido com os campos encontrados no documento (não inventes dados ausentes; usa "" ou 0 para campos não visíveis).
- plate: matrícula portuguesa formatada (ex.: BB-78-UT).
- brand: marca da viatura (ex.: TOYOTA, RENAULT, TESLA, DACIA, PEUGEOT).
- model: modelo comercial (ex.: Yaris, Clio, Model 3, Jogger).
- version: versão / acabamento / variante se visível.
- fuelType: devolve exatamente um destes valores se visível: "diesel", "petrol", "hybrid", "plugin_hybrid", "electric", "lpg", ou "" se não visível.
- engineDisplacement: cilindrada (ex.: "1490 cc").
- powerHp: potência em cavalos (cv) como número inteiro (se o documento mostrar apenas kW, converte multiplicando por 1.36 e arredondando).
- color: cor da viatura se visível.
- vin: número de chassis / quadro (17 caracteres em maiúsculas).
- year: ano de fabrico (número inteiro de 4 dígitos, separado das datas de matrícula).
- firstRegistrationDate: data da 1.ª matrícula. Se mostrar apenas mês e ano (ex.: 03/2021 ou Março 2021), devolve exatamente "2021-03" (NÃO inventes o dia!). Se tiver dia completo, devolve "YYYY-MM-DD".
- portugalRegistrationDate: data de matrícula em Portugal (se diferente ou indicada), usando o mesmo formato de precisão ("YYYY-MM-DD" ou "YYYY-MM").
- NUNCA devolvas quilometragem (currentKm) nem preço de compra (purchasePrice).`,
          },
          {
            type: mimeType === 'application/pdf' ? 'document' : 'image',
            data: base64!,
            mime_type: mimeType!,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              plate: { type: 'string' },
              brand: { type: 'string' },
              model: { type: 'string' },
              version: { type: 'string' },
              fuelType: { type: 'string' },
              engineDisplacement: { type: 'string' },
              powerHp: { type: 'number' },
              color: { type: 'string' },
              vin: { type: 'string' },
              year: { type: 'number' },
              firstRegistrationDate: { type: 'string' },
              portugalRegistrationDate: { type: 'string' },
            },
          },
        },
      });

      const rawJsonText = extractInteractionJsonText(interaction);
      const parsed = JSON.parse(rawJsonText) as Record<string, unknown>;
      // Hard strip any protected fields defensively
      delete parsed.currentKm;
      delete parsed.purchasePrice;

      // Remove empty/zero placeholder values so diff preview stays clean
      const cleanedExtracted: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.trim()) {
          cleanedExtracted[k] = v.trim();
        } else if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          cleanedExtracted[k] = v;
        }
      }

      if (Object.keys(cleanedExtracted).length === 0) {
        res.status(422).json({
          ok: false,
          error:
            'O documento foi lido, mas não foram identificados campos técnicos da viatura. Experimente enviar uma foto nítida do DUA ou colar o texto do relatório CheckViatura.',
        });
        return;
      }

      res.json({
        ok: true,
        extractionMethod: 'gemini_ocr',
        source: documentType === 'dua' ? 'dua_ocr' : 'checkviatura_pdf',
        documentRef: fileName,
        extracted: cleanedExtracted,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: 'Não foi possível extrair os dados do relatório ou DUA.',
        detail: err instanceof Error ? err.message : 'Vehicle document OCR error',
      });
    }
  });

  // ==================== TVDE CONNECTORS RBAC & STRICT DRIVER PORTAL ISOLATION ====================
  app.post('/api/tvde/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      action,
      roleId,
      customRoles = [],
      active = true,
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      action?: TvdeConnectorAction;
      roleId?: string;
      customRoles?: RoleDefinition[];
      active?: boolean;
      enforceRoleForTest?: boolean;
    };

    if (!action) {
      res.status(400).json({ allowed: false, error: 'Ação TVDE/Conectores obrigatória.' });
      return;
    }

    const decision = evaluateTvdeConnectorPermission({
      uid: authUser.uid,
      email: authUser.email,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      roleId,
      customRoles,
      active,
      action,
      enforceRoleForTest,
    });
    res.status(decision.status).json(decision);
  });

  app.post('/api/tvde/driver-statement/authorize', requireAuth, (req, res) => {
    const authUser = req.authUser!;
    const {
      actorRoleId,
      actorDriverId,
      customRoles = [],
      targetDriverId,
      targetDriverEmail,
      resourceKind = 'statement',
      enforceRoleForTest = false,
    } = (req.body ?? {}) as {
      actorRoleId?: string;
      actorDriverId?: string;
      customRoles?: RoleDefinition[];
      targetDriverId?: string;
      targetDriverEmail?: string;
      resourceKind?: 'statement' | 'pdf' | 'attachment';
      enforceRoleForTest?: boolean;
    };

    if (!targetDriverId) {
      res.status(400).json({ allowed: false, error: 'targetDriverId obrigatório.' });
      return;
    }

    const decision = evaluateDriverPortalStatementAccess({
      actorUid: authUser.uid,
      actorEmail: authUser.email,
      actorRoleId,
      actorDriverId,
      isBootstrappedSuperAdmin: authUser.isBootstrappedSuperAdmin,
      customRoles,
      targetDriverId,
      targetDriverEmail,
      resourceKind,
      enforceRoleForTest,
    });
    res.status(decision.status).json(decision);
  });

  if (process.env.NODE_ENV !== 'production') {
    const viteReady = (async () => {
      const { createServer: createViteServer } = await import('vite');
      return createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
        plugins: [
          {
            name: 'saf-disable-vite-client-ws',
            apply: 'serve',
            enforce: 'post',
            transform(code, id) {
              if (id.includes('vite/dist/client/client.mjs') || id === '/@vite/client') {
                return code
                  .replace(
                    'await wsTransport.connect(handlers);',
                    'return; /* HMR WebSocket disabled in AI Studio preview */'
                  )
                  .replace(
                    'await wsTransport.disconnect();',
                    'return;'
                  )
                  .replace(
                    'wsTransport.send(data);',
                    'return;'
                  )
                  .replace(
                    'setupForwardConsoleHandler(transport, forwardConsole);',
                    '/* Console WebSocket forwarding disabled */'
                  );
              }
              return null;
            },
          },
        ],
      });
    })();

    viteReady.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });

    app.use((req, res, next) => {
      viteReady
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Ensure unknown /api/* routes and Express middleware errors (e.g. PayloadTooLarge) ALWAYS return JSON, never HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'Endpoint de API não encontrado.' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
      const status = e?.status || e?.statusCode || (e?.type === 'entity.too.large' ? 413 : 500);
      const message =
        status === 413
          ? 'Ficheiro demasiado grande para o pedido (máx. 25 MB). Comprima o PDF ou cole o texto.'
          : e?.message || 'Erro interno no servidor.';
      res.status(status).json({ ok: false, error: message });
      return;
    }
    next(err);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SAF RENT A CAR ERP 10.0 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal error starting SAF RENT A CAR ERP server:', err);
  process.exit(1);
});
