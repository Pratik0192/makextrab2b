# Password Manager vault setup

The Password Manager now requires both the existing Super Admin login and a separate server-side PIN. The PIN is not an application login credential and is never sent to the browser except as the entered value in the one verification request. The vault cookie is HttpOnly, SameSite Strict, Secure in production, limited to the vault API path, expires after ten minutes by default, and is signed against the current application-session cookie. Requests also check the current user and role in the database.

## Server environment

Set these variables in a private server environment file or deployment secret store. Do not commit real values or use `NEXT_PUBLIC_` names.

```env
PASSWORD_MANAGER_PIN=<exactly six digits; use a private value before production>
PASSWORD_MANAGER_ENCRYPTION_KEY=<base64-encoded random 32-byte key>
PASSWORD_MANAGER_UNLOCK_SECONDS=600
```

The local ignored `.env` has been configured with the initial PIN supplied for this task and a generated private encryption key. `.env.example` contains only placeholders. Replace the initial PIN with a private six-digit value before deployment. Back up the encryption key in the organization's secret manager; losing it makes encrypted credentials unrecoverable. Do not derive or reuse the PIN as the encryption key.

## Schema and legacy credential encryption

The migration `prisma/migrations/20261228120000_password_manager_security/migration.sql` is additive: it adds nullable email, the persistent PIN-attempt table, and metadata-only audit events. It does not update, delete, or recreate any saved credential and does not change current password values. Apply it only to the intended development database after checking `DATABASE_URL`:

```powershell
npx prisma migrate deploy
```

The previous implementation stored existing values as plaintext. New and replacement passwords are encrypted with AES-256-GCM. The API can still retrieve a legacy value only after successful vault authorization, and re-encrypts that selected credential on retrieval. To encrypt all legacy entries before production, first run a non-writing count:

```powershell
npm run password-manager:encrypt-legacy
```

For an explicit development-only conversion, set the exact database authorization value, then run:

```powershell
$env:PASSWORD_MANAGER_MIGRATION_ALLOWED_DATABASE = "<exact development database name>"
npm run password-manager:encrypt-legacy -- --apply --confirm=ENCRYPT_PASSWORD_MANAGER_ENTRIES
```

The script only rewrites rows that do not have the `MXP1.` authenticated-encryption marker and uses conditional updates in a transaction. It never prints credential names, IDs, or secrets. Take a database backup and secure the encryption key before using `--apply`. Do not run this command against production without an approved backup and key-management procedure.

## Verification

```powershell
npx prisma validate
npm run test:password-manager
npx eslint "src/app/admin/settings/password/page.tsx" "src/app/api/admin/settings/password-manager/**/*.ts" "src/lib/password-manager-*.ts"
npx tsc --noEmit
```

The test suite covers leading-zero PIN handling, fail-closed configuration, authenticated encryption and tamper detection, email normalization, and vault-token binding to the administrator and current application session. API authorization, PostgreSQL-backed lockout, migration application, and browser camera/device behavior are not mocked as successful by these unit tests; verify them in the authorized development environment after applying the migration.

## Brute-force protection and audit

Five failed PIN attempts within fifteen minutes trigger a fifteen-minute lockout. Account and IP-derived counters are stored in PostgreSQL, not process memory. The deployment proxy must overwrite or safely provide `x-real-ip`/`x-forwarded-for`; otherwise the IP component may be shared as `unknown` or supplied incorrectly. Audit records store actor, event category, optional credential ID, and timestamp only. They do not include PINs, passwords, request payloads, or encryption keys.

