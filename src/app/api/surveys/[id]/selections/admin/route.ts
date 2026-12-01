import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { findSurveyByIdOrSlug } from "@/lib/survey-slug";

/**
 * POST /api/surveys/[id]/selections/admin
 * Admin-only: add or remove a member's vote for a survey option.
 * Body: { action: "add" | "remove", userId: string, optionId: string }
 * Works even when the survey is closed.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error } = await requireAdmin(request);
  if (error) {
    return NextResponse.json(error.json, { status: error.status });
  }

  const { id: idOrSlug } = await params;

  let body: { action?: unknown; userId?: unknown; optionId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const action = body.action === "remove" ? "remove" : body.action === "add" ? "add" : null;
  const userId = typeof body.userId === "string" ? body.userId.trim() : "";
  const optionId = typeof body.optionId === "string" ? body.optionId.trim() : "";

  if (!action) {
    return NextResponse.json(
      { error: 'action must be "add" or "remove"' },
      { status: 400 }
    );
  }
  if (!userId || !optionId) {
    return NextResponse.json(
      { error: "userId and optionId are required" },
      { status: 400 }
    );
  }

  const survey = await findSurveyByIdOrSlug(idOrSlug);
  if (!survey) {
    return NextResponse.json({ error: "Survey not found" }, { status: 404 });
  }
  const surveyId = survey.id;

  if (!survey.options.some((o) => o.id === optionId)) {
    return NextResponse.json(
      { error: "Option is not part of this survey" },
      { status: 400 }
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) {
    return NextResponse.json({ error: "Member not found" }, { status: 404 });
  }

  try {
    if (action === "remove") {
      await prisma.surveyDateSelection.deleteMany({
        where: { surveyId, userId, optionId },
      });
      return NextResponse.json({ ok: true, action: "remove" });
    }

    const singleSelect =
      survey.type === "multiple_choice" && survey.allowMultiple === false;

    await prisma.$transaction(async (tx) => {
      if (singleSelect) {
        await tx.surveyDateSelection.deleteMany({
          where: { surveyId, userId },
        });
      }
      await tx.surveyDateSelection.upsert({
        where: {
          surveyId_userId_optionId: { surveyId, userId, optionId },
        },
        create: { surveyId, userId, optionId },
        update: {},
      });
    });

    return NextResponse.json({ ok: true, action: "add" });
  } catch (e) {
    console.error("POST /api/surveys/[id]/selections/admin failed:", e);
    return NextResponse.json(
      { error: "Failed to update vote" },
      { status: 500 }
    );
  }
}
