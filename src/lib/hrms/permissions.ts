import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { apiError } from "@/lib/api-response";
import { prisma } from "@/lib/prisma";
import type { AuthenticatedUser } from "@/types/auth";
import { canManageEmployeePasswords, isHrmsEmployeeRole } from "@/lib/hrms/policy";

export { canAccessEmployee } from "@/lib/hrms/policy";

export async function requireHrmsAdmin(request: NextRequest): Promise<AuthenticatedUser | NextResponse> {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return apiError(401, "UNAUTHENTICATED", "Sign in required.");
  if (!canManageEmployeePasswords(user.role)) return apiError(403, "FORBIDDEN", "Super Admin access is required for HRMS administration.");
  return user;
}

export async function requireHrmsSelfService(request: NextRequest): Promise<AuthenticatedUser | NextResponse> {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return apiError(401, "UNAUTHENTICATED", "Sign in required.");
  if (user.role !== "SUPER_ADMIN" && !isHrmsEmployeeRole(user.role)) {
    return apiError(403, "FORBIDDEN", "This account does not have HRMS self-service access.");
  }
  return user;
}

export function isHrmsAuthFailure(value: AuthenticatedUser | NextResponse): value is NextResponse {
  return value instanceof NextResponse;
}

export async function getOwnActiveEmployee(user: AuthenticatedUser) {
  return prisma.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", archivedAt: null, exit: null },
    select: { id: true },
  });
}

