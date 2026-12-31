import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import FaceEnrollmentAdmin from "@/components/hrms/FaceEnrollmentAdmin";

export default async function HrmsFaceEnrollmentsPage() {
  const user = await getCurrentUser();
  if (!user || user.role !== "SUPER_ADMIN") redirect("/admin/hrms");
  return <FaceEnrollmentAdmin />;
}
