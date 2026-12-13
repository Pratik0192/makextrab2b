import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import FaceCalibrationAdmin from "@/components/hrms/FaceCalibrationAdmin";

export const dynamic = "force-dynamic";
export default async function FaceCalibrationPage() {
  const user = await getCurrentUser();
  if (!user || user.role !== "SUPER_ADMIN") redirect("/admin/hrms");
  return <main className="min-h-screen bg-[#f6f5f3] p-5 text-slate-900 sm:p-8"><div className="mx-auto max-w-6xl"><p className="text-xs uppercase tracking-[.15em] text-[#9a7547]">Makextra Wholesale · HRMS</p><FaceCalibrationAdmin/></div></main>;
}
