import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from "node:crypto";

const ENCRYPTED_PREFIX = "MXP1.";

export function configuredPasswordManagerPin(): string {
  const pin = process.env.PASSWORD_MANAGER_PIN;
  if (!pin || !/^\d{6}$/.test(pin)) {
    throw new Error("Password Manager PIN configuration is unavailable or invalid.");
  }
  return pin;
}

export function comparePasswordManagerPin(provided: string, expected: string): boolean {
  const left = Buffer.from(provided, "utf8");
  const right = Buffer.from(expected, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function encryptionKey(): Buffer {
  const configured = process.env.PASSWORD_MANAGER_ENCRYPTION_KEY;
  if (!configured) throw new Error("Password Manager encryption is not configured.");
  const key = Buffer.from(configured, "base64");
  if (key.length !== 32) throw new Error("Password Manager encryption key must be a base64-encoded 32-byte key.");
  return key;
}

export function isPasswordManagerSecretEncrypted(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}

export function encryptPasswordManagerSecret(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const payload = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
  return `${ENCRYPTED_PREFIX}${payload}`;
}

/** Legacy plaintext is returned only to an already-authorized individual secret retrieval. */
export function decryptPasswordManagerSecret(value: string): { value: string; legacyPlaintext: boolean } {
  if (!isPasswordManagerSecretEncrypted(value)) return { value, legacyPlaintext: true };
  try {
    const payload = Buffer.from(value.slice(ENCRYPTED_PREFIX.length), "base64");
    if (payload.length < 29) throw new Error("Invalid encrypted credential.");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), payload.subarray(0, 12));
    decipher.setAuthTag(payload.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]);
    return { value: plain.toString("utf8"), legacyPlaintext: false };
  } catch {
    throw new Error("Credential decryption failed. Verify the configured encryption key.");
  }
}

export function normalizePasswordManagerEmail(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error("Email address must be text.");
  const email = value.trim().toLowerCase();
  if (!email) return null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }
  return email;
}

export function passwordManagerEncryptionKeyIsValid(): boolean {
  try { encryptionKey(); return true; } catch { return false; }
}
