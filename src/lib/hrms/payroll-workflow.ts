export type PayrollWorkflowStatus = "DRAFT" | "CALCULATED" | "REVIEWED" | "APPROVED" | "FINALISED" | "PAID";
export type PayrollProgressItem = { status: string; calculatedNetSalary?: unknown; finalisedAt?: unknown; paymentStatus?: string };

export function isPayrollItemFinalisable(item: Pick<PayrollProgressItem, "status" | "finalisedAt">) {
  return item.status === "APPROVED" && !item.finalisedAt;
}

export function derivePayrollProgress(items: PayrollProgressItem[]) {
  const total = items.length;
  const calculated = items.filter((item) => item.calculatedNetSalary !== null && item.calculatedNetSalary !== undefined && ["CALCULATED", "REVIEWED", "APPROVED"].includes(item.status) || Boolean(item.finalisedAt)).length;
  const reviewed = items.filter((item) => ["REVIEWED", "APPROVED"].includes(item.status) || Boolean(item.finalisedAt)).length;
  const approved = items.filter((item) => item.status === "APPROVED" || Boolean(item.finalisedAt)).length;
  const finalised = items.filter((item) => Boolean(item.finalisedAt)).length;
  const settled = items.filter((item) => Boolean(item.finalisedAt) && ["PAID", "NOT_PAYABLE"].includes(String(item.paymentStatus))).length;
  const blocked = items.filter((item) => item.status === "BLOCKED" || item.status === "STALE" || item.status === "NOT_CALCULATED").length;
  const awaitingReview = items.filter((item) => item.status === "CALCULATED").length;
  const awaitingApproval = items.filter((item) => item.status === "REVIEWED").length;
  const allFinalised = total > 0 && finalised === total;
  const nextStatus: PayrollWorkflowStatus = allFinalised ? settled === total ? "PAID" : "FINALISED"
    : total > 0 && approved === total ? "APPROVED"
      : total > 0 && reviewed === total ? "REVIEWED"
        : calculated > 0 ? "CALCULATED" : "DRAFT";
  return { total, calculated, reviewed, approved, finalised, settled, blocked, awaitingReview, awaitingApproval, nextStatus };
}
