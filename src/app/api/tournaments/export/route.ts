import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { exportTournaments } from "@/lib/tournament-transfer";

/**
 * GET /api/tournaments/export - Download all tournaments as JSON (admin only)
 */
export async function GET(request: NextRequest) {
  const { error } = await requireAdmin(request);
  if (error) {
    return NextResponse.json(error.json, { status: error.status });
  }

  try {
    const payload = await exportTournaments();
    const filename = `tournaments-${payload.exportedAt.slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    console.error("Tournament export failed:", err);
    return NextResponse.json({ error: "Failed to export tournaments" }, { status: 500 });
  }
}
