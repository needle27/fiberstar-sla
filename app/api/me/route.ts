import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ensureBootstrapUsers, getUserById } from "@/lib/store";
import { toPublicUser } from "@/lib/users";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession({ allowMustSetPassword: true });
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  await ensureBootstrapUsers().catch(() => {});
  const user = await getUserById(session.id);
  if (user) return NextResponse.json({ user: toPublicUser(user) });
  return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
}
