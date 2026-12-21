import { redirect } from "next/navigation";
import LoginModal from "@/components/auth/LoginModal";
import { getCurrentUser } from "@/lib/auth";
export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user)
    redirect(
      user.role === "SUPER_ADMIN"
        ? "/admin"
        : user.role === "SALES_EXECUTIVE"
          ? "/sales"
          : "/employee/hrms",
    );
  return (
    <main className="grid min-h-screen place-items-center bg-[#f6f5f3] p-6">
      <section className="max-w-lg rounded-xl border bg-white p-8 text-center">
        <p className="text-xs uppercase tracking-[.18em] text-[#9a7547]">
          Makextra Wholesale
        </p>
        <h1 className="mt-2 font-serif text-3xl text-[#452d2d]">
          Staff sign in
        </h1>
        <p className="my-4 text-sm text-slate-600">
          Sign in to your authorized workspace.
        </p>
        <LoginModal className="rounded bg-[#9D174D] px-5 py-3 text-xs font-semibold uppercase tracking-wider text-white" />
      </section>
    </main>
  );
}
