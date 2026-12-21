
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;

  try {
    const items = await prisma.passwordManagerEntry.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        password: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json(
      { items },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Password entries could not be retrieved." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;

  try {
    const body = await request.json();

    const name =
      typeof body.name === "string" ? body.name.trim() : "";

    const password =
      typeof body.password === "string" ? body.password : "";

    if (!name || name.length > 120) {
      return NextResponse.json(
        { error: "Provide a valid service or account name (maximum 120 characters)." },
        { status: 400 }
      );
    }

    if (!password || password.length > 4096) {
      return NextResponse.json(
        { error: "Provide a valid password." },
        { status: 400 }
      );
    }

    const entry = await prisma.passwordManagerEntry.create({
      data: {
        name,
        password,
      },
      select: {
        id: true,
        name: true,
        password: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json(entry, { status: 201 });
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
            : "Password entry could not be created.",
      },
      { status: 400 }
    );
  }
}
