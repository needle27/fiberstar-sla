import { NextResponse } from "next/server";
import { unauthorized, withSession } from "@/lib/api-helpers";
import { ensureBootstrapUsers, getUserById } from "@/lib/store";
import { toPublicUser } from "@/lib/users";

export const dynamic = "force-dynamic";

export const GET = withSession(async (session) => {
  await ensureBootstrapUsers().catch(() => {});
  const user = await getUserById(session.id);
  if (user) return NextResponse.json({ user: toPublicUser(user) });
  return unauthorized();
}, { allowMustSetPassword: true });
