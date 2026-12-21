
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;

  const { id } = await params;

  const body = await request.json().catch(() => null);

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Invalid request." },
      { status: 400 }
    );
  }

  const current = await prisma.passwordManagerEntry.findUnique({
    where: { id },
  });

  if (!current) {
    return NextResponse.json(
      { error: "Password entry not found." },
      { status: 404 }
    );
  }

  const name =
    typeof body.name === "string"
      ? body.name.trim()
      : current.name;

  if (!name || name.length > 120) {
    return NextResponse.json(
      { error: "Provide a valid service or account name." },
      { status: 400 }
    );
  }

  if (
    body.password !== undefined &&
    (typeof body.password !== "string" ||
      !body.password ||
      body.password.length > 4096)
  ) {
    return NextResponse.json(
      { error: "Provide a valid password." },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.passwordManagerEntry.update({
      where: { id },
      data: {
        name,
        ...(body.password !== undefined
          ? { password: body.password }
          : {}),
      },
      select: {
        id: true,
        name: true,
        password: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json(
      updated,
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "An entry with this name already exists." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Password entry could not be updated.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;

  const { id } = await params;

  const current = await prisma.passwordManagerEntry.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!current) {
    return NextResponse.json(
      { error: "Password entry not found." },
      { status: 404 }
    );
  }

  await prisma.passwordManagerEntry.delete({
    where: { id },
  });

  return NextResponse.json({ success: true });
}
