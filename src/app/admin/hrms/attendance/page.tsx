import AttendanceAdmin from "@/components/hrms/AttendanceAdmin";
type Props = { searchParams: Promise<{ tab?: string; view?: string; date?: string; month?: string; q?: string; department?: string; designation?: string; shift?: string; status?: string }> };
const tabs = ["daily", "monthly-register", "summary", "exceptions", "corrections"] as const;
export default async function HrmsAttendancePage({ searchParams }: Props) {
  const params = await searchParams;
  const candidate = params.tab || params.view || "daily";
  const initialTab = tabs.includes(candidate as (typeof tabs)[number]) ? candidate as (typeof tabs)[number] : "daily";
  const initialDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : undefined;
  const initialMonth = params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : undefined;
  return <AttendanceAdmin initialTab={initialTab} initialDate={initialDate} initialMonth={initialMonth} initialQuery={params.q} initialDepartment={params.department} initialDesignation={params.designation} initialShift={params.shift} initialStatus={params.status} />;
}
