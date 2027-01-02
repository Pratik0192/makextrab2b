import test from "node:test";
import assert from "node:assert/strict";
import { derivePayrollProgress, isPayrollItemFinalisable } from "./payroll-workflow.ts";

const calc = (status, calculatedNetSalary = "100.00") => ({ status, calculatedNetSalary, finalisedAt: null, paymentStatus: "UNPAID" });

test("partial review and approval progress is derived per employee", () => {
  const progress = derivePayrollProgress([calc("APPROVED"), calc("APPROVED"), calc("BLOCKED", null), calc("BLOCKED", null), calc("BLOCKED", null)]);
  assert.equal(progress.total, 5);
  assert.equal(progress.calculated, 2);
  assert.equal(progress.reviewed, 2);
  assert.equal(progress.approved, 2);
  assert.equal(progress.blocked, 3);
  assert.equal(progress.nextStatus, "CALCULATED");
});

test("valid zero-net payroll remains calculated and reviewable", () => {
  const progress = derivePayrollProgress([calc("REVIEWED", "0.00"), calc("BLOCKED", null)]);
  assert.equal(progress.calculated, 1);
  assert.equal(progress.reviewed, 1);
  assert.equal(progress.awaitingApproval, 1);
});

test("reviewed employees can be approved while other calculated employees remain pending", () => {
  const progress = derivePayrollProgress([calc("APPROVED"), calc("REVIEWED"), calc("CALCULATED"), calc("BLOCKED", null)]);
  assert.equal(progress.reviewed, 2);
  assert.equal(progress.approved, 1);
  assert.equal(progress.awaitingReview, 1);
  assert.equal(progress.awaitingApproval, 1);
  assert.equal(progress.nextStatus, "CALCULATED");
});

test("partial finalisation does not mark unfinalised employees settled", () => {
  const progress = derivePayrollProgress([
    { status: "APPROVED", calculatedNetSalary: "250.00", finalisedAt: new Date(), paymentStatus: "UNPAID" },
    { status: "APPROVED", calculatedNetSalary: "0.00", finalisedAt: null, paymentStatus: "UNPAID" },
    calc("BLOCKED", null),
  ]);
  assert.equal(progress.finalised, 1);
  assert.equal(progress.settled, 0);
  assert.equal(progress.nextStatus, "CALCULATED");
});

test("all zero-payable finalised items are settled without a payment transaction", () => {
  const progress = derivePayrollProgress([
    { status: "APPROVED", calculatedNetSalary: "0.00", finalisedAt: new Date(), paymentStatus: "NOT_PAYABLE" },
  ]);
  assert.equal(progress.finalised, 1);
  assert.equal(progress.settled, 1);
  assert.equal(progress.nextStatus, "PAID");
});

test("fully finalised payable items move the monthly status only after every employee has a final snapshot", () => {
  const partial = derivePayrollProgress([
    { status: "APPROVED", calculatedNetSalary: "100.00", finalisedAt: new Date(), paymentStatus: "UNPAID" },
    { status: "APPROVED", calculatedNetSalary: "200.00", finalisedAt: null, paymentStatus: "UNPAID" },
  ]);
  const complete = derivePayrollProgress([
    { status: "APPROVED", calculatedNetSalary: "100.00", finalisedAt: new Date(), paymentStatus: "UNPAID" },
    { status: "APPROVED", calculatedNetSalary: "200.00", finalisedAt: new Date(), paymentStatus: "UNPAID" },
  ]);
  assert.equal(partial.nextStatus, "APPROVED");
  assert.equal(complete.nextStatus, "FINALISED");
});

test("only approved, not-yet-finalised employees are finalisation candidates, including zero-net pay", () => {
  assert.equal(isPayrollItemFinalisable({ status: "APPROVED", finalisedAt: null }), true);
  assert.equal(isPayrollItemFinalisable({ status: "BLOCKED", finalisedAt: null }), false);
  assert.equal(isPayrollItemFinalisable({ status: "STALE", finalisedAt: null }), false);
  assert.equal(isPayrollItemFinalisable({ status: "REVIEWED", finalisedAt: null }), false);
  assert.equal(isPayrollItemFinalisable({ status: "APPROVED", finalisedAt: new Date() }), false);
});
