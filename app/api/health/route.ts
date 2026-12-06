import { db } from "@/lib/db";

export async function GET() {
  const workspaces = await db.workspace.count();
  return Response.json({ ok: true, workspaces });
}
