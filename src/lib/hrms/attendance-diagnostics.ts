type AttendanceDiagnosticContext = {
  action?: string;
  requestId?: string;
};

export function logAttendanceDiagnostic(
  event: string,
  context: AttendanceDiagnosticContext,
  code?: string,
  severity: "info" | "error" = "info",
) {
  const record = {
    event,
    timestamp: new Date().toISOString(),
    ...(context.action ? { action: context.action } : {}),
    ...(context.requestId ? { requestId: context.requestId } : {}),
    ...(code ? { code } : {}),
  };
  const output = JSON.stringify(record);
  if (severity === "error") console.error(output);
  else console.info(output);
}
