import "server-only";
import { NextResponse } from "next/server";
import { AdventFailure } from "@/lib/advent";

/** Advent route-larının ortaq xəta cavabı: AdventFailure → { error, code, ...extra }, qalanı 500. */
export function adventErrorResponse(e: unknown, scope: string) {
  if (e instanceof AdventFailure) {
    return NextResponse.json({ error: e.message, code: e.code, ...(e.extra ?? {}) }, { status: e.status });
  }
  console.error(`[advent:${scope}]`, e);
  return NextResponse.json({ error: "Xəta baş verdi. Bir az sonra yenidən cəhd et." }, { status: 500 });
}

export function parsePosition(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 64 ? n : null;
}
