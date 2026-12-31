export type AttendanceLeaveCoverage = {
  kind: "FULL_DAY" | "HALF_DAY";
  leaveTypeName: string;
  isPaid: boolean | null;
};

export function approvedLeaveCoverageForDate(
  applications: Array<{
    status: string;
    approvedContributions: unknown;
    approvedIsPaid: boolean | null;
    leaveType: { name: string };
  }>,
  date: string,
): AttendanceLeaveCoverage | null {
  let coveredDays = 0;
  const leaveTypeNames = new Set<string>();
  const paidValues = new Set<boolean>();
  for (const application of applications) {
    if (application.status !== "APPROVED" && application.status !== "CANCELLATION_REQUESTED") continue;
    if (!Array.isArray(application.approvedContributions)) continue;
    const contribution = application.approvedContributions.find((item) =>
      item !== null && typeof item === "object" && !Array.isArray(item) &&
      (item as Record<string, unknown>).date === date,
    ) as Record<string, unknown> | undefined;
    if (!contribution || typeof contribution.days !== "number" || contribution.days <= 0) continue;
    coveredDays += contribution.days;
    leaveTypeNames.add(application.leaveType.name);
    if (application.approvedIsPaid !== null) paidValues.add(application.approvedIsPaid);
  }
  if (!coveredDays) return null;
  return {
    kind: coveredDays >= 1 ? "FULL_DAY" : "HALF_DAY",
    leaveTypeName: [...leaveTypeNames].join(" + "),
    isPaid: paidValues.size === 1 ? [...paidValues][0] : null,
  };
}

export function attendanceEligibilityStatus(
  isWeeklyOff: boolean,
  leave: { kind: "FULL_DAY" | "HALF_DAY" } | null,
) {
  if (isWeeklyOff) return "WEEKLY_OFF" as const;
  if (leave?.kind === "FULL_DAY") return "APPROVED_FULL_DAY_LEAVE" as const;
  return "AVAILABLE" as const;
}
