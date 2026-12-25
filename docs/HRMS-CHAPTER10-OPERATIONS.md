# HRMS Chapter 10 operations

Chapter 10 extends the existing Chapter 9 payroll preparation. It does not apply a migration or create payroll records during development.

## Database update

The new additive migration is `prisma/migrations/20261224120000_hrms_payroll_finalisation_payments/migration.sql`. It follows the Chapter 9 payroll preparation migration. Review the full pending migration sequence, then apply it with the deployment process used for the target environment. Do not use `prisma db push` or reset the database.

## Payment policy

`HRMS_ALLOW_PARTIAL_PAYROLL_PAYMENTS` defaults to disabled when unset. Keep it unset or set it to `false` for full-settlement-only payment records. Set it to `true` only after the company has approved partial salary payments. No `.env` file was changed as part of this implementation.

The payment form records completed payments; it does not send funds. Cheques must be recorded only after settlement is confirmed. A reversal is an audited full reversal record and does not itself retrieve or move money.

## Statutory review gate

Finalisation requires an explicit Super Admin review reason. The Chapter 9 calculator does not implement statutory payroll calculations. This gate records the administrator's review; it is not legal advice, a statutory calculation, or evidence that an external obligation has been paid. Confirm applicable obligations before using finalisation for real payroll.

## Post-finalisation adjustments

Adjustments can be recorded and approved or rejected while preserving the original finalised snapshot. They are not applied automatically. Settlement through a later payroll, separate payment, or recovery remains a company policy decision.
