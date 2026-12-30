import { PrismaClient } from "../src/generated/prisma/client.js";
import { encryptPasswordManagerSecret, isPasswordManagerSecretEncrypted, passwordManagerEncryptionKeyIsValid } from "../src/lib/password-manager-security.ts";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const confirm = process.argv.find((value) => value.startsWith("--confirm="))?.slice("--confirm=".length);
const allowedDatabase = process.env.PASSWORD_MANAGER_MIGRATION_ALLOWED_DATABASE?.trim();
const prisma = new PrismaClient();

try {
  if (!passwordManagerEncryptionKeyIsValid()) throw new Error("Set PASSWORD_MANAGER_ENCRYPTION_KEY to a private base64-encoded 32-byte key first.");
  if (apply && confirm !== "ENCRYPT_PASSWORD_MANAGER_ENTRIES") throw new Error("Writes require --confirm=ENCRYPT_PASSWORD_MANAGER_ENTRIES.");
  if (apply && !allowedDatabase) throw new Error("Set PASSWORD_MANAGER_MIGRATION_ALLOWED_DATABASE to the exact authorized non-production database name.");
  const databaseRows = await prisma.$queryRaw`SELECT current_database() AS db`;
  const connectedDatabase = databaseRows[0]?.db;
  if (typeof connectedDatabase !== "string" || !connectedDatabase) throw new Error("Could not determine the connected PostgreSQL database name.");
  if (apply && connectedDatabase !== allowedDatabase) throw new Error(`Database authorization mismatch. Connected database is "${connectedDatabase}"; it must exactly match PASSWORD_MANAGER_MIGRATION_ALLOWED_DATABASE.`);
  const rows = await prisma.passwordManagerEntry.findMany({ select: { id: true, password: true } });
  const legacy = rows.filter((row) => !isPasswordManagerSecretEncrypted(row.password));
  if (!apply) {
    console.log(`Dry run only. Database: ${connectedDatabase}. Legacy plaintext credentials requiring authenticated encryption: ${legacy.length}. No records changed.`);
  } else {
    const updates = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const row of legacy) {
        const result = await tx.passwordManagerEntry.updateMany({ where: { id: row.id, password: row.password }, data: { password: encryptPasswordManagerSecret(row.password) } });
        count += result.count;
      }
      return count;
    });
    console.log(`Encrypted ${updates} legacy credential record(s) in ${connectedDatabase}. Secret values were not displayed.`);
  }
} finally {
  await prisma.$disconnect();
}
