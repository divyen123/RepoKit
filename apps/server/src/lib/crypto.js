import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const AUTH_TAG_BYTES = 16;

export function parseMasterKek(base64OrHex) {
  const raw = String(base64OrHex || '').trim();
  if (!raw) throw new Error('MASTER_KEK_BASE64 is required.');
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== KEY_BYTES) {
    throw new Error(`Master KEK must be exactly ${KEY_BYTES} bytes (got ${buf.length}).`);
  }
  return buf;
}

export function generateDek() {
  return randomBytes(KEY_BYTES);
}

export function encryptValue(plaintext, keyBuffer, aadText) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.length !== KEY_BYTES) {
    throw new Error('Encryption key must be a 32-byte Buffer.');
  }
  const aad = Buffer.from(String(aadText || ''), 'utf8');
  if (aad.length === 0) throw new Error('AAD binding string is required.');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, keyBuffer, iv, { authTagLength: AUTH_TAG_BYTES });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptValue(envelope, keyBuffer, aadText) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.length !== KEY_BYTES) {
    throw new Error('Decryption key must be a 32-byte Buffer.');
  }
  const aad = Buffer.from(String(aadText || ''), 'utf8');
  if (aad.length === 0) throw new Error('AAD binding string is required.');
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const decipher = createDecipheriv(ALGO, keyBuffer, iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAAD(aad);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

export function wrapDek(dekBuffer, masterKek, projectId) {
  const env = encryptValue(dekBuffer.toString('base64'), masterKek, `dek:${projectId}`);
  return JSON.stringify(env);
}

export function unwrapDek(wrappedDekJson, masterKek, projectId) {
  const env = typeof wrappedDekJson === 'string' ? JSON.parse(wrappedDekJson) : wrappedDekJson;
  const b64 = decryptValue(env, masterKek, `dek:${projectId}`);
  const buf = Buffer.from(b64, 'base64');
  if (buf.length !== KEY_BYTES) throw new Error('Unwrapped DEK has invalid length.');
  return buf;
}

export function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:${salt.toString('base64')}:${derived.toString('base64')}`;
}

export function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'base64');
  const expected = Buffer.from(parts[2], 'base64');
  const derived = scryptSync(String(password), salt, expected.length, { N: 16384, r: 8, p: 1 });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export function generateOpaqueToken(prefix = 'rk_tok') {
  return `${prefix}_${randomBytes(32).toString('base64url')}`;
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function computeAuditHash(prevHash, entry) {
  const payload = JSON.stringify({
    prevHash: prevHash || 'GENESIS',
    projectId: entry.projectId,
    actorId: entry.actorId || null,
    action: entry.action,
    environment: entry.environment || null,
    keyName: entry.keyName || null,
    resourceId: entry.resourceId || null,
    createdAt: entry.createdAt,
  });
  return sha256Hex(payload);
}

export function verifyAuditChain(entries = []) {
  let prev = 'GENESIS';
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if ((entry.prevHash || 'GENESIS') !== prev) {
      return { valid: false, brokenAtIndex: i, reason: 'prevHash mismatch' };
    }
    const expected = computeAuditHash(prev, entry);
    if (expected !== entry.entryHash) {
      return { valid: false, brokenAtIndex: i, reason: 'entryHash mismatch' };
    }
    prev = entry.entryHash;
  }
  return { valid: true, count: entries.length };
}
