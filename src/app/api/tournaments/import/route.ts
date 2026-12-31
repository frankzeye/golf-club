import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { importTournaments } from "@/lib/tournament-transfer";

/**
 * POST /api/tournaments/import - Import tournaments from an export file (admin only)
 */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdmin(request);
  if (error) {
    return NextResponse.json(error.json, { status: error.status });
  }

  try {
    const payload = await request.json();
    const result = await importTournaments(payload, session!.user.id);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to import tournaments";
    const status = message.startsWith("Invalid") || message.startsWith("Each tournament")
      ? 400
      : 500;
    console.error("Tournament import failed:", err);
    return NextResponse.json({ error: message }, { status });
  }
}
