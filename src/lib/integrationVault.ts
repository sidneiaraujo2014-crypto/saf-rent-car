import crypto from 'crypto';

export type IntegrationAuthType =
  | 'bearer'
  | 'api_key_header'
  | 'basic'
  | 'oauth2_client_credentials';

export interface IntegrationSecretPayload {
  apiKey?: string;
  username?: string;
  password?: string;
  clientId?: string;
  clientSecret?: string;
  tokenUrl?: string;
  oauthScope?: string;
  accountId?: string;
  customHeaderName?: string;
}

export interface StoredIntegrationVaultDoc {
  id: string;
  platform: string;
  companyId: string;
  baseUrl: string;
  authType: IntegrationAuthType;
  username?: string;
  clientId?: string;
  accountId?: string;
  tokenUrl?: string;
  oauthScope?: string;
  customHeaderName?: string;
  orderingEnabled?: boolean;
  hasApiKey: boolean;
  maskedApiKey?: string;
  hasPassword: boolean;
  maskedPassword?: string;
  hasClientSecret: boolean;
  maskedClientSecret?: string;
  encPayload: string;
  iv: string;
  authTag: string;
  keyVersion: string;
  updatedAt: string;
  updatedByUid: string;
  updatedByEmail: string;
}

export interface PublicIntegrationVaultSummary {
  platform: string;
  companyId: string;
  source: 'vault' | 'env' | 'none';
  configured: boolean;
  baseUrl?: string;
  authType: IntegrationAuthType;
  username?: string;
  clientId?: string;
  accountId?: string;
  tokenUrl?: string;
  oauthScope?: string;
  customHeaderName?: string;
  orderingEnabled?: boolean;
  hasApiKey: boolean;
  maskedApiKey?: string;
  hasPassword: boolean;
  maskedPassword?: string;
  hasClientSecret: boolean;
  maskedClientSecret?: string;
  updatedAt?: string;
  updatedByEmail?: string;
}

export function deriveVaultMasterKey(seedMaterial: string): Buffer {
  return crypto.scryptSync(seedMaterial, 'saf-rent-a-car-integration-vault-v1', 32);
}

export function maskSecretValue(secret?: string): string | undefined {
  if (!secret) return undefined;
  const trimmed = secret.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 4) return '••••';
  return `••••••${trimmed.slice(-4)}`;
}

export function encryptSecretPayload(
  payload: IntegrationSecretPayload,
  masterKey: Buffer
): { encPayload: string; iv: string; authTag: string; keyVersion: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encPayload: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion: 'v1',
  };
}

export function decryptSecretPayload(
  encrypted: { encPayload: string; iv: string; authTag: string },
  masterKey: Buffer
): IntegrationSecretPayload {
  const iv = Buffer.from(encrypted.iv, 'base64');
  const authTag = Buffer.from(encrypted.authTag, 'base64');
  const ciphertext = Buffer.from(encrypted.encPayload, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as IntegrationSecretPayload;
}

export function sanitizeVaultIdSegment(input: string, fallback = 'default'): string {
  const cleaned = String(input || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 56);
  return cleaned || fallback;
}

export function buildVaultDocId(companyId: string, platform: string): string {
  return `${sanitizeVaultIdSegment(companyId, 'default')}__${sanitizeVaultIdSegment(platform, 'unknown')}`;
}

export function isValidCustomHeaderName(name?: string): boolean {
  if (!name) return true;
  return /^[A-Za-z0-9-]{1,64}$/.test(name.trim());
}

/**
 * Builds outbound HTTP Authorization / API-Key headers from decrypted server credentials.
 */
export async function buildOutboundAuthHeaders(params: {
  authType: IntegrationAuthType;
  secrets: IntegrationSecretPayload;
  validateHttpsUrl: (raw: string) => URL | null;
}): Promise<{ ok: true; headers: Record<string, string> } | { ok: false; error: string }> {
  const { authType, secrets, validateHttpsUrl } = params;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (secrets.accountId?.trim()) {
    headers['X-Account-Id'] = secrets.accountId.trim();
  }

  if (authType === 'bearer') {
    const token = secrets.apiKey?.trim();
    if (!token) return { ok: false, error: 'Token / API Key em falta para autenticação Bearer.' };
    headers.Authorization = `Bearer ${token}`;
    return { ok: true, headers };
  }

  if (authType === 'api_key_header') {
    const key = secrets.apiKey?.trim();
    if (!key) return { ok: false, error: 'Chave API em falta para autenticação por cabeçalho.' };
    const headerName =
      secrets.customHeaderName && isValidCustomHeaderName(secrets.customHeaderName)
        ? secrets.customHeaderName.trim()
        : 'X-API-Key';
    headers[headerName] = key;
    if (secrets.password?.trim()) {
      headers['X-API-Secret'] = secrets.password.trim();
    }
    return { ok: true, headers };
  }

  if (authType === 'basic') {
    const user = secrets.username?.trim() || secrets.clientId?.trim() || '';
    const pass = secrets.password?.trim() || secrets.apiKey?.trim() || '';
    if (!user || !pass) {
      return { ok: false, error: 'Utilizador e palavra-passe são obrigatórios para autenticação Basic.' };
    }
    headers.Authorization = `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
    return { ok: true, headers };
  }

  if (authType === 'oauth2_client_credentials') {
    // If a direct access token was also saved without tokenUrl, use it directly
    if (secrets.apiKey?.trim() && !secrets.tokenUrl?.trim()) {
      headers.Authorization = `Bearer ${secrets.apiKey.trim()}`;
      return { ok: true, headers };
    }
    const clientId = secrets.clientId?.trim() || '';
    const clientSecret = secrets.clientSecret?.trim() || secrets.password?.trim() || '';
    const tokenUrlRaw = secrets.tokenUrl?.trim() || '';
    if (!clientId || !clientSecret || !tokenUrlRaw) {
      return {
        ok: false,
        error: 'OAuth2 requer Client ID, Client Secret e URL de Token HTTPS válidos.',
      };
    }
    const parsedTokenUrl = validateHttpsUrl(tokenUrlRaw);
    if (!parsedTokenUrl) {
      return { ok: false, error: 'URL de Token OAuth2 inválido (apenas HTTPS público permitido).' };
    }
    try {
      const bodyParams: Record<string, string> = {
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      };
      const effectiveScope =
        secrets.oauthScope?.trim() ||
        (parsedTokenUrl.hostname.endsWith('bolt.eu') ? 'fleet-integration:api' : '');
      if (effectiveScope) {
        bodyParams.scope = effectiveScope;
      }
      const body = new URLSearchParams(bodyParams);
      const resp = await fetch(parsedTokenUrl.toString(), {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        const hint = errBody.slice(0, 140).replace(/\s+/g, ' ').trim();
        return {
          ok: false,
          error: `Falha ao obter token OAuth2 (HTTP ${resp.status}). Verifique Client ID, Client Secret e Scope.${hint ? ` Detalhe: ${hint}` : ''}`,
        };
      }
      const json = (await resp.json().catch(() => ({}))) as { access_token?: string };
      if (!json.access_token) {
        return { ok: false, error: 'Servidor OAuth2 não devolveu access_token.' };
      }
      headers.Authorization = `Bearer ${json.access_token}`;
      return { ok: true, headers };
    } catch (err) {
      return {
        ok: false,
        error: `Erro de rede no token OAuth2: ${err instanceof Error ? err.message : 'Timeout'}`,
      };
    }
  }

  return { ok: false, error: 'Tipo de autenticação não suportado.' };
}

// ==================== FIRESTORE REST SERIALIZATION HELPERS ====================

type FirestoreValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { nullValue: null };

export function toFirestoreVaultFields(doc: StoredIntegrationVaultDoc): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {
    platform: { stringValue: doc.platform },
    companyId: { stringValue: doc.companyId },
    baseUrl: { stringValue: doc.baseUrl },
    authType: { stringValue: doc.authType },
    hasApiKey: { booleanValue: doc.hasApiKey },
    hasPassword: { booleanValue: doc.hasPassword },
    hasClientSecret: { booleanValue: doc.hasClientSecret },
    encPayload: { stringValue: doc.encPayload },
    iv: { stringValue: doc.iv },
    authTag: { stringValue: doc.authTag },
    keyVersion: { stringValue: doc.keyVersion },
    updatedAt: { stringValue: doc.updatedAt },
    updatedByUid: { stringValue: doc.updatedByUid },
    updatedByEmail: { stringValue: doc.updatedByEmail },
  };
  if (doc.username) fields.username = { stringValue: doc.username };
  if (doc.clientId) fields.clientId = { stringValue: doc.clientId };
  if (doc.accountId) fields.accountId = { stringValue: doc.accountId };
  if (doc.tokenUrl) fields.tokenUrl = { stringValue: doc.tokenUrl };
  if (doc.oauthScope) fields.oauthScope = { stringValue: doc.oauthScope };
  if (doc.customHeaderName) fields.customHeaderName = { stringValue: doc.customHeaderName };
  if (doc.maskedApiKey) fields.maskedApiKey = { stringValue: doc.maskedApiKey };
  if (doc.maskedPassword) fields.maskedPassword = { stringValue: doc.maskedPassword };
  if (doc.maskedClientSecret) fields.maskedClientSecret = { stringValue: doc.maskedClientSecret };
  if (typeof doc.orderingEnabled === 'boolean') {
    fields.orderingEnabled = { booleanValue: doc.orderingEnabled };
  }
  return fields;
}

export function fromFirestoreVaultDocument(
  rawDoc: { name?: string; fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> }
): StoredIntegrationVaultDoc | null {
  const f = rawDoc.fields;
  if (!f || !f.platform?.stringValue || !f.encPayload?.stringValue || !f.iv?.stringValue || !f.authTag?.stringValue) {
    return null;
  }
  const id = rawDoc.name ? rawDoc.name.split('/').pop() || '' : '';
  const doc: StoredIntegrationVaultDoc = {
    id,
    platform: f.platform.stringValue,
    companyId: f.companyId?.stringValue || 'default',
    baseUrl: f.baseUrl?.stringValue || '',
    authType: (f.authType?.stringValue as IntegrationAuthType) || 'bearer',
    hasApiKey: Boolean(f.hasApiKey?.booleanValue),
    hasPassword: Boolean(f.hasPassword?.booleanValue),
    hasClientSecret: Boolean(f.hasClientSecret?.booleanValue),
    encPayload: f.encPayload.stringValue,
    iv: f.iv.stringValue,
    authTag: f.authTag.stringValue,
    keyVersion: f.keyVersion?.stringValue || 'v1',
    updatedAt: f.updatedAt?.stringValue || '',
    updatedByUid: f.updatedByUid?.stringValue || '',
    updatedByEmail: f.updatedByEmail?.stringValue || '',
  };
  if (f.username?.stringValue) doc.username = f.username.stringValue;
  if (f.clientId?.stringValue) doc.clientId = f.clientId.stringValue;
  if (f.accountId?.stringValue) doc.accountId = f.accountId.stringValue;
  if (f.tokenUrl?.stringValue) doc.tokenUrl = f.tokenUrl.stringValue;
  if (f.oauthScope?.stringValue) doc.oauthScope = f.oauthScope.stringValue;
  if (f.customHeaderName?.stringValue) doc.customHeaderName = f.customHeaderName.stringValue;
  if (f.maskedApiKey?.stringValue) doc.maskedApiKey = f.maskedApiKey.stringValue;
  if (f.maskedPassword?.stringValue) doc.maskedPassword = f.maskedPassword.stringValue;
  if (f.maskedClientSecret?.stringValue) doc.maskedClientSecret = f.maskedClientSecret.stringValue;
  if (typeof f.orderingEnabled?.booleanValue === 'boolean') {
    doc.orderingEnabled = f.orderingEnabled.booleanValue;
  }
  return doc;
}

/**
 * Normalizes a Cartrack URL so pasting the FleetWeb portal URL or a base REST URL
 * (e.g. https://fleetweb-pt.cartrack.com/ or https://fleetapi-pt.cartrack.com/rest)
 * automatically resolves to the official Cartrack REST vehicles/status endpoint.
 */
export function buildCartrackCandidateUrls(parsedUrl: URL): URL[] {
  const host = parsedUrl.hostname.toLowerCase();
  const normalized = new URL(parsedUrl.toString());

  // Rewrite web portal hostname (fleetweb-XX.cartrack.com) to API hostname (fleetapi-XX.cartrack.com)
  if (/^fleetweb-[a-z]{2}\.cartrack\.com$/i.test(host)) {
    normalized.hostname = host.replace(/^fleetweb-/i, 'fleetapi-');
  } else if (host === 'fleetweb.cartrack.com') {
    normalized.hostname = 'fleetapi-pt.cartrack.com';
  }

  const cleanPath = normalized.pathname.replace(/\/+$/, '');
  const candidates: URL[] = [];

  const pushUnique = (u: URL) => {
    const str = u.toString();
    if (!candidates.some((c) => c.toString() === str)) {
      candidates.push(u);
    }
  };

  if (normalized.hostname.endsWith('.cartrack.com')) {
    if (!cleanPath || cleanPath === '/rest' || cleanPath === '/api' || cleanPath === '/rest/api') {
      const statusUrl = new URL(normalized.toString());
      statusUrl.pathname = '/rest/vehicles/status';
      if (!statusUrl.searchParams.has('odometer_in_km')) {
        statusUrl.searchParams.set('odometer_in_km', 'true');
      }
      pushUnique(statusUrl);

      const vehiclesUrl = new URL(normalized.toString());
      vehiclesUrl.pathname = '/rest/vehicles';
      pushUnique(vehiclesUrl);
      return candidates;
    }

    if (cleanPath.endsWith('/vehicles/status')) {
      const statusUrl = new URL(normalized.toString());
      if (!statusUrl.searchParams.has('odometer_in_km')) {
        statusUrl.searchParams.set('odometer_in_km', 'true');
      }
      pushUnique(statusUrl);
      const fallbackUrl = new URL(normalized.toString());
      fallbackUrl.pathname = cleanPath.replace(/\/vehicles\/status$/, '/vehicles');
      fallbackUrl.searchParams.delete('odometer_in_km');
      pushUnique(fallbackUrl);
      return candidates;
    }

    if (!cleanPath.includes('/vehicles')) {
      const appended = new URL(normalized.toString());
      appended.pathname = cleanPath.startsWith('/rest')
        ? `${cleanPath}/vehicles/status`
        : '/rest/vehicles/status';
      if (!appended.searchParams.has('odometer_in_km')) {
        appended.searchParams.set('odometer_in_km', 'true');
      }
      pushUnique(appended);
    }
  }

  pushUnique(normalized);
  return candidates;
}
