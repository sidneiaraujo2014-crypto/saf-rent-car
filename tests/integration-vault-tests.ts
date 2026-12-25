import assert from 'node:assert/strict';
import {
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
  type StoredIntegrationVaultDoc,
} from '../src/lib/integrationVault.ts';

function isSafeHttpsUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

async function runTests() {
  let passed = 0;

  // 1. AES-256-GCM encryption/decryption round-trip & unique IVs
  {
    const masterKey = deriveVaultMasterKey('test-vault-seed-key-32bytes-minimum');
    assert.equal(masterKey.length, 32, 'Master key must be 256-bit (32 bytes)');

    const payload = {
      apiKey: 'uber_live_secret_99887766',
      username: 'fleet@safrentacar.pt',
      password: 'SuperSecretPassword!2026',
      clientId: 'cli_saf_01',
      clientSecret: 'sec_saf_xyz987',
      tokenUrl: 'https://login.uber.com/oauth/v2/token',
      accountId: 'acc_braga_01',
      customHeaderName: 'X-Drive360-Key',
    };

    const enc1 = encryptSecretPayload(payload, masterKey);
    const enc2 = encryptSecretPayload(payload, masterKey);
    assert.notEqual(enc1.iv, enc2.iv, 'Each encryption must use a fresh random 96-bit IV');
    assert.notEqual(enc1.encPayload, enc2.encPayload, 'Ciphertext must differ across random IVs');
    assert.ok(!enc1.encPayload.includes('SuperSecretPassword'), 'Ciphertext must never contain plaintext');

    const dec = decryptSecretPayload(enc1, masterKey);
    assert.deepEqual(dec, payload, 'Decrypted payload must match original exactly');
    passed += 1;
    console.log('PASS [1/6] AES-256-GCM encryption/decryption round-trip & random IVs');
  }

  // 2. Tamper detection (modified authTag or ciphertext or wrong key throws)
  {
    const keyA = deriveVaultMasterKey('seed-alpha');
    const keyB = deriveVaultMasterKey('seed-beta');
    const enc = encryptSecretPayload({ apiKey: 'sk_prod_1234567890' }, keyA);

    const tamperedTag = Buffer.from(enc.authTag, 'base64');
    tamperedTag[0] ^= 0xff;
    assert.throws(
      () => decryptSecretPayload({ ...enc, authTag: tamperedTag.toString('base64') }, keyA),
      'Tampered authTag must throw'
    );

    assert.throws(
      () => decryptSecretPayload(enc, keyB),
      'Wrong master key must throw'
    );
    passed += 1;
    console.log('PASS [2/6] AES-256-GCM tamper detection & key isolation');
  }

  // 3. Secret masking & header/ID sanitization
  {
    assert.equal(maskSecretValue('sk_live_abc12345'), '••••••2345');
    assert.equal(maskSecretValue('abcd'), '••••');
    assert.equal(maskSecretValue('   '), undefined);
    assert.equal(maskSecretValue(undefined), undefined);

    assert.equal(sanitizeVaultIdSegment('comp/123..evil!'), 'comp_123__evil_');
    assert.equal(buildVaultDocId('comp-pt-01', 'prio_electric'), 'comp-pt-01__prio_electric');

    assert.equal(isValidCustomHeaderName('X-API-Key'), true);
    assert.equal(isValidCustomHeaderName('X-Api-Key\r\nEvil: 1'), false);
    assert.equal(isValidCustomHeaderName('Bad Header Name'), false);
    passed += 1;
    console.log('PASS [3/6] Secret masking, vault doc ID & header name sanitization');
  }

  // 4. Outbound auth header builders (bearer, api_key_header, basic)
  {
    const bearerRes = await buildOutboundAuthHeaders({
      authType: 'bearer',
      secrets: { apiKey: 'tok_abc_999', accountId: 'acc_42' },
      validateHttpsUrl: isSafeHttpsUrl,
    });
    assert.equal(bearerRes.ok, true);
    if (bearerRes.ok) {
      assert.equal(bearerRes.headers.Authorization, 'Bearer tok_abc_999');
      assert.equal(bearerRes.headers['X-Account-Id'], 'acc_42');
    }

    const headerRes = await buildOutboundAuthHeaders({
      authType: 'api_key_header',
      secrets: { apiKey: 'd360_key_555', password: 'd360_sec_777', customHeaderName: 'X-Bright-Key' },
      validateHttpsUrl: isSafeHttpsUrl,
    });
    assert.equal(headerRes.ok, true);
    if (headerRes.ok) {
      assert.equal(headerRes.headers['X-Bright-Key'], 'd360_key_555');
      assert.equal(headerRes.headers['X-API-Secret'], 'd360_sec_777');
    }

    const basicRes = await buildOutboundAuthHeaders({
      authType: 'basic',
      secrets: { username: 'admin@saf.pt', password: 'p@ss:word' },
      validateHttpsUrl: isSafeHttpsUrl,
    });
    assert.equal(basicRes.ok, true);
    if (basicRes.ok) {
      const expected = `Basic ${Buffer.from('admin@saf.pt:p@ss:word', 'utf8').toString('base64')}`;
      assert.equal(basicRes.headers.Authorization, expected);
    }
    passed += 1;
    console.log('PASS [4/6] Outbound auth headers (Bearer, API Key Header, HTTP Basic)');
  }

  // 5. OAuth2 SSRF protection rejects localhost / cloud metadata / non-HTTPS token URLs
  {
    for (const badUrl of [
      'http://127.0.0.1:8080/token',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.5/oauth/token',
      'http://login.uber.com/oauth/v2/token',
    ]) {
      const res = await buildOutboundAuthHeaders({
        authType: 'oauth2_client_credentials',
        secrets: {
          clientId: 'cid',
          clientSecret: 'csec',
          tokenUrl: badUrl,
        },
        validateHttpsUrl: isSafeHttpsUrl,
      });
      assert.equal(res.ok, false, `Must reject unsafe tokenUrl: ${badUrl}`);
    }
    passed += 1;
    console.log('PASS [5/6] OAuth2 token URL blocks private/metadata/non-HTTPS endpoints');
  }

  // 6. Firestore REST document serialization round-trip
  {
    const masterKey = deriveVaultMasterKey('firestore-test-key');
    const enc = encryptSecretPayload({ apiKey: 'vv_secret_8899' }, masterKey);
    const doc: StoredIntegrationVaultDoc = {
      id: buildVaultDocId('comp_saf_pt', 'via_verde'),
      platform: 'via_verde',
      companyId: 'comp_saf_pt',
      baseUrl: 'https://api.viaverde.pt/empresas/v1/movements',
      authType: 'basic',
      username: 'frota@safrentacar.pt',
      accountId: 'VV-9988',
      orderingEnabled: false,
      hasApiKey: true,
      maskedApiKey: maskSecretValue('vv_secret_8899'),
      hasPassword: true,
      hasClientSecret: false,
      encPayload: enc.encPayload,
      iv: enc.iv,
      authTag: enc.authTag,
      keyVersion: enc.keyVersion,
      updatedAt: '2026-12-16T05:00:00.000Z',
      updatedByUid: 'uid_admin_01',
      updatedByEmail: 'sidnei@safrentacar.pt',
    };

    const fields = toFirestoreVaultFields(doc);
    const serializedRaw = JSON.stringify(fields);
    assert.ok(!serializedRaw.includes('vv_secret_8899'), 'Firestore fields must never contain plaintext secrets');

    const restored = fromFirestoreVaultDocument({
      name: `projects/test/databases/(default)/documents/integration_secrets/${doc.id}`,
      fields: fields as Record<string, { stringValue?: string; booleanValue?: boolean }>,
    });
    assert.deepEqual(restored, doc, 'Firestore REST round-trip must preserve all fields');
    passed += 1;
    console.log('PASS [6/6] Firestore REST vault serialization round-trip (no plaintext)');
  }

  console.log(`\nALL INTEGRATION VAULT TESTS PASSED (${passed}/6)`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
