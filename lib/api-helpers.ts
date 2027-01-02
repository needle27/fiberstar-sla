import { NextResponse } from "next/server";
import { getSession } from "./auth";
import type { SessionUser } from "./types";

/** Respons auth/validasi standar agar seluruh route API konsisten. */
export const unauthorized = () => NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
export const forbidden = () => NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
export const badRequest = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const serverError = (e: unknown, fallback = "Terjadi kesalahan server.") =>
  NextResponse.json({ error: e instanceof Error ? e.message : fallback }, { status: 500 });

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

/** Bungkus handler route dengan pengecekan sesi + respons 401 yang seragam. */
export function withSession(
  handler: (session: SessionUser, req: Request) => Promise<Response> | Response,
  options?: Parameters<typeof getSession>[0],
) {
  return async (req: Request): Promise<Response> => {
    const session = await getSession(options);
    if (!session) return unauthorized();
    return handler(session, req);
  };
}
