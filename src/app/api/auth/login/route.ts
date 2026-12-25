import { NextRequest, NextResponse } from "next/server";
import { createHmac, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  AUTH_COOKIE_NAME,
  clearAuthCookies,
  clearRateLimit,
  createAuthToken,
  getSessionCookieOptions,
  verifyPassword,
  verifyUnknownAccountPassword,
  consumeRateLimit,
} from "@/lib/auth";
import type { LoginRequest, LoginResponse, AuthApiError } from "@/types/auth";

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function recordLoginAttempt(input: { requestId: string; emailHash: string; outcome: "SUCCESS" | "FAILURE" | "RATE_LIMITED"; category: string | null; userId?: string | null; userAgent: string | null }) {
  await prisma.loginAttempt.create({ data: { requestId: input.requestId, emailHash: input.emailHash, outcome: input.outcome, failureCategory: input.category, userId: input.userId ?? null, userAgent: input.userAgent } }).catch(() => {
    console.error("Could not persist authentication attempt.", { requestId: input.requestId });
  });
}

export async function POST(request: NextRequest) {
  const requestId = randomUUID();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<AuthApiError>({ error: "Invalid request body." }, { status: 400 });
  }

  if (!isRecord(body)) {
    return NextResponse.json<AuthApiError>({ error: "Invalid request body." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password || email.length > 254 || password.length > 128 || !EMAIL_PATTERN.test(email)) {
    return NextResponse.json<AuthApiError>({ error: "Enter a valid email and password." }, { status: 400 });
  }
  const emailHash = createHmac("sha256", process.env.JWT_SECRET || "hrms-login-attempt-fingerprint").update(email).digest("hex");
  const rateLimitKey = `admin-login-account:${emailHash}`;
  const auditBase = { requestId, emailHash, userAgent: request.headers.get("user-agent")?.slice(0, 256) ?? null };
  const rate = consumeRateLimit(rateLimitKey, RATE_LIMIT, RATE_WINDOW_MS);
  if (!rate.allowed) {
    if (consumeRateLimit(`admin-login-rate-audit:${emailHash}`, 1, RATE_WINDOW_MS).allowed) await recordLoginAttempt({ ...auditBase, outcome: "RATE_LIMITED", category: "RATE_LIMIT" }).catch(() => undefined);
    return NextResponse.json<AuthApiError>(
      { error: "Too many sign-in attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "X-Request-Id": requestId } },
    );
  }
  const credentials: LoginRequest = { email, password };

  try {
    const user = await prisma.user.findUnique({ where: { email: credentials.email } });
    if (!user) {
      await verifyUnknownAccountPassword(credentials.password);
      await recordLoginAttempt({ ...auditBase, outcome: "FAILURE", category: "INVALID_CREDENTIALS" });
      return NextResponse.json<AuthApiError>({ error: "Invalid email or password." }, { status: 401, headers: { "X-Request-Id": requestId } });
    }

    if (!user.isActive) {
      await verifyPassword(credentials.password, user.passwordHash);
      await recordLoginAttempt({ ...auditBase, userId: user.id, outcome: "FAILURE", category: "INVALID_CREDENTIALS" });
      return NextResponse.json<AuthApiError>({ error: "Invalid email or password." }, { status: 401, headers: { "X-Request-Id": requestId } });
    }

    const passwordMatches = await verifyPassword(credentials.password, user.passwordHash);
    if (!passwordMatches) {
      await recordLoginAttempt({ ...auditBase, userId: user.id, outcome: "FAILURE", category: "INVALID_CREDENTIALS" });
      return NextResponse.json<AuthApiError>({ error: "Invalid email or password." }, { status: 401, headers: { "X-Request-Id": requestId } });
    }

    if (user.role === "CUSTOMER") {
      await recordLoginAttempt({ ...auditBase, userId: user.id, outcome: "FAILURE", category: "ROLE_NOT_ALLOWED" });
      return NextResponse.json<AuthApiError>(
        { error: "This account does not have admin workspace access." },
        { status: 403, headers: { "X-Request-Id": requestId } },
      );
    }

    const loggedInUser = await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
      select: { id: true, firstName: true, lastName: true, email: true, role: true },
    });
    const response = NextResponse.json<LoginResponse>({
      success: true,
      message: "Login successful.",
      user: loggedInUser,
    });
    const token = createAuthToken(loggedInUser);
    clearAuthCookies(response);
    response.cookies.set(AUTH_COOKIE_NAME, token, getSessionCookieOptions());
    await recordLoginAttempt({ ...auditBase, userId: loggedInUser.id, outcome: "SUCCESS", category: null });
    clearRateLimit(rateLimitKey);
    response.headers.set("X-Request-Id", requestId);
    return response;
  } catch {
    console.error("Admin login failed.", { requestId });
    await recordLoginAttempt({ ...auditBase, outcome: "FAILURE", category: "AUTH_SERVICE_ERROR" }).catch(() => undefined);
    return NextResponse.json<AuthApiError>({ error: "Unable to sign in right now." }, { status: 500, headers: { "X-Request-Id": requestId } });
  }
}
