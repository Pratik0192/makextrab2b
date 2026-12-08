import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
  const encoded = process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
  if (!encoded) throw new Error("HRMS biometric storage is not configured.");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("HRMS_BIOMETRIC_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function encryptBiometricBytes(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from("MXB1"), iv, cipher.getAuthTag(), encrypted]);
}

export function decryptBiometricBytes(value: Buffer): Buffer {
  if (value.length < 32 || value.subarray(0, 4).toString() !== "MXB1") throw new Error("Invalid encrypted biometric data.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), value.subarray(4, 16));
  decipher.setAuthTag(value.subarray(16, 32));
  return Buffer.concat([decipher.update(value.subarray(32)), decipher.final()]);
}
