import crypto from 'node:crypto';
import env from '../config/env.js';

/**
 * Authenticated encryption (AES-256-GCM) for sensitive data at rest: national ID numbers
 * and proof-of-residence documents. Output layout: 12-byte IV | 16-byte tag | ciphertext.
 *
 * The key comes from DATA_ENCRYPTION_KEY (32 bytes, base64). Without it, a key is derived
 * from JWT_ACCESS_SECRET so development works with zero setup, but then rotating the JWT
 * secret would make existing records unreadable, so production should set its own key.
 */
let key;
function getKey() {
  if (key) return key;
  if (env.DATA_ENCRYPTION_KEY) {
    key = Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64');
    if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  } else {
    key = Buffer.from(crypto.hkdfSync('sha256', env.JWT_ACCESS_SECRET, 'neighborly', 'data-encryption-v1', 32));
  }
  return key;
}

export function seal(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const data = Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain), 'utf8');
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function open(sealed) {
  // A Buffer is used as-is (its .buffer is the shared pool, not its bytes); a BSON Binary from .lean() exposes .buffer
  const buf = Buffer.isBuffer(sealed) ? sealed : Buffer.from(sealed.buffer);
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
}

export const sealText = (text) => seal(text);
export const openText = (sealed) => open(sealed).toString('utf8');
