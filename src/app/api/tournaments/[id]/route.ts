import { NextRequest, NextResponse } from "next/server";
import { getAuthSession, requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { memberSlug } from "@/lib/member-slug";
import { findTournamentByIdOrSlug } from "@/lib/tournament-resolve";
import { resolveRegistrationHandicapIndex } from "@/lib/tournament-registration";
import { tournamentSlug, findUniqueSlug } from "@/lib/tournament-slug";
import { parseStartTime } from "@/lib/tournament-time";
import { parseOptionalTournamentDate } from "@/lib/tournament-date";
import { resolveCourseSelection } from "@/lib/golf-course";
import { playRoundInclude } from "@/lib/play-round-format";
import {
  buildFlightLeaderboardsByMode,
  buildOverallLeaderboards,
  flightInclude,
  FLIGHTS_SCORING_FORMAT,
  formatTournamentFlights,
  type TournamentLeaderboardRow,
} from "@/lib/tournament-flights";
import { foursomeInclude, formatTournamentFoursomes } from "@/lib/tournament-foursomes";
import { teamInclude, formatTournamentTeams } from "@/lib/tournament-teams";
import {
  buildOverallTeamLeaderboards,
  type TournamentTeamLeaderboardRow,
} from "@/lib/tournament-leaderboard";
import { isTournamentScoringCompleted, isTournamentUpcoming } from "@/lib/tournament-status";

/**
 * GET /api/tournaments/[id] - Get a single tournament's details
 * Public: anyone can view tournament details
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAuthSession(request);
  const userId = session?.user?.id;
  const isAdmin = session?.user?.role === "admin";

  const { id: idOrSlug } = await params;

  const tournament = await findTournamentByIdOrSlug(idOrSlug);
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 });
  }

  const tournamentWithReg = await prisma.tournament.findUnique({
    where: { id: tournament.id },
    include: {
      registrations: {
        include: {
          teammate: {
            select: {
              id: true,
              slug: true,
              firstName: true,
              lastName: true,
            },
          },
          user: {
            select: {
              id: true,
              slug: true,
              firstName: true,
              lastName: true,
              imageUrl: true,
              scgaOfficial: true,
              handicapIndex: true,
            },
          },
        },
      },
      flights: {
        include: flightInclude,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
      foursomes: {
        include: foursomeInclude,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
      teams: {
        include: teamInclude,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      },
      playRound: {
        select: {
          id: true,
          slug: true,
          status: true,
        },
      },
    },
  });
  if (!tournamentWithReg) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 });
  }
  if (tournamentWithReg.adminOnly && !isAdmin) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 });
  }

  const t = tournamentWithReg;
  const myRegistration = userId
    ? t.registrations.find((r) => r.userId === userId)
    : null;

  const registeredUsers = t.registrations.map((r) => ({
    id: r.user.id,
    slug: r.user.slug ?? memberSlug(r.user.firstName ?? "", r.user.lastName ?? ""),
    registrationId: r.id,
    firstName: r.user.firstName ?? "",
    lastName: r.user.lastName ?? "",
    fullName: [r.user.firstName, r.user.lastName].filter(Boolean).join(" ") || "—",
    imageUrl: r.user.imageUrl,
    scgaOfficial: r.user.scgaOfficial ?? false,
    handicapIndex: resolveRegistrationHandicapIndex(r.handicapIndex, r.user.handicapIndex),
    paymentStatus: r.paymentStatus,
    teammateUserId: r.teammate?.id ?? null,
    teammateName: r.teammate
      ? [r.teammate.firstName, r.teammate.lastName].filter(Boolean).join(" ") || "—"
      : null,
    teammateSlug: r.teammate
      ? r.teammate.slug ??
        memberSlug(r.teammate.firstName ?? "", r.teammate.lastName ?? "")
      : null,
  }));

  const flights =
    t.scoringFormat === FLIGHTS_SCORING_FORMAT
      ? formatTournamentFlights(t.flights)
      : [];

  const foursomes = formatTournamentFoursomes(t.foursomes);
  const teams = formatTournamentTeams(t.teams);

  let flightLeaderboards: Awaited<ReturnType<typeof buildFlightLeaderboardsByMode>> | null = null;
  let leaderboard: { net: TournamentLeaderboardRow[]; gross: TournamentLeaderboardRow[] } | null =
    null;
  let teamLeaderboard: {
    net: TournamentTeamLeaderboardRow[];
    gross: TournamentTeamLeaderboardRow[];
  } | null = null;

  if (t.playRound?.status === "completed") {
    const scoringRound = await prisma.playRound.findUnique({
      where: { id: t.playRound.id },
      include: playRoundInclude,
    });
    if (scoringRound) {
      if (t.individualOrTeam === "team" && teams.length > 0) {
        teamLeaderboard = await buildOverallTeamLeaderboards(
          teams,
          scoringRound,
          t.scoringFormat
        );
      } else {
        leaderboard = await buildOverallLeaderboards(scoringRound);
      }
      if (t.scoringFormat === FLIGHTS_SCORING_FORMAT && flights.length > 0) {
        flightLeaderboards = await buildFlightLeaderboardsByMode(flights, scoringRound);
      }
    }
  }

  return NextResponse.json({
    id: t.id,
    slug: t.slug ?? tournamentSlug(t.date, t.name, t.dayTbd),
    name: t.name,
    description: t.description ?? null,
    date: t.date,
    dayTbd: t.dayTbd,
    startTime: t.startTime ?? null,
    course: t.course,
    courseId: t.courseId ?? null,
    scoringFormat: t.scoringFormat,
    individualOrTeam: t.individualOrTeam,
    teamSize: t.teamSize,
    availableSpots: t.availableSpots,
    greenFee: t.greenFee,
    prizePool: t.prizePool,
    clubDonation: t.clubDonation,
    paymentMethod: t.paymentMethod,
    venmoUsername: t.venmoUsername,
    prizes: t.prizes ? JSON.parse(t.prizes) : [],
    adminOnly: t.adminOnly,
    registeredCount: t.registrations.length,
    isRegistered: !!myRegistration,
    myPaymentStatus: myRegistration?.paymentStatus ?? null,
    myTeammateUserId: myRegistration?.teammateUserId ?? null,
    registeredUsers,
    playRound: t.playRound
      ? {
          id: t.playRound.id,
          slug: t.playRound.slug,
          status: t.playRound.status,
        }
      : null,
    canEnterScores:
      !!myRegistration &&
      !!t.playRound &&
      t.playRound.status === "in_progress",
    scoringCompleted: isTournamentScoringCompleted(t.playRound),
    isUpcoming: isTournamentUpcoming(t, t.playRound),
    flights,
    foursomes,
    teams,
    flightLeaderboards,
    leaderboard,
    teamLeaderboard,
  });
}

/**
 * PATCH /api/tournaments/[id] - Update a tournament (admin only)
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdmin(request);
  if (error) {
    return NextResponse.json(error.json, { status: error.status });
  }

  const { id: idOrSlug } = await params;

  const tournament = await findTournamentByIdOrSlug(idOrSlug);
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const {
      name,
      description,
      date,
      dayTbd,
      startTime,
      course,
      courseId,
      scoringFormat,
      individualOrTeam,
      teamSize,
      availableSpots,
      greenFee,
      prizePool,
      clubDonation,
      paymentMethod,
      venmoUsername,
      prizes,
      adminOnly,
    } = body;

    const updates: Record<string, unknown> = {};

    if (name != null && typeof name === "string" && name.trim().length > 0) {
      updates.name = name.trim();
    }
    if (description !== undefined) {
      updates.description = typeof description === "string" && description.trim() ? description.trim() : null;
    }
    if (date !== undefined || dayTbd !== undefined) {
      const nextDayTbd = dayTbd !== undefined ? dayTbd === true : tournament.dayTbd;
      const rawDate = date !== undefined ? date : tournament.date;
      const parsedDate = parseOptionalTournamentDate(rawDate, nextDayTbd);
      if (!parsedDate.ok) {
        return NextResponse.json({ error: parsedDate.error }, { status: 400 });
      }
      updates.date = parsedDate.date;
      updates.dayTbd = parsedDate.dayTbd;
    }
    if (startTime !== undefined) {
      const startTimeVal = parseStartTime(startTime);
      if (startTime != null && startTime !== "" && startTimeVal === null) {
        return NextResponse.json(
          { error: "Start time must be in HH:mm format" },
          { status: 400 }
        );
      }
      updates.startTime = startTimeVal;
    }
    if (course != null || courseId != null) {
      const courseSelection = await resolveCourseSelection(courseId, course);
      if (courseSelection?.course) {
        updates.course = courseSelection.course;
        updates.courseId = courseSelection.courseId;
      }
    }
    if (
      scoringFormat != null &&
      typeof scoringFormat === "string" &&
      scoringFormat.trim().length > 0
    ) {
      updates.scoringFormat = scoringFormat.trim();
    }
    if (individualOrTeam === "team" || individualOrTeam === "individual") {
      updates.individualOrTeam = individualOrTeam;
      updates.teamSize =
        individualOrTeam === "team"
          ? teamSize === 4
            ? 4
            : 2
          : null;
    }
    if (availableSpots != null) {
      const spots = Number(availableSpots);
      if (Number.isInteger(spots) && spots >= 1 && spots <= 999) {
        updates.availableSpots = spots;
      }
    }
    if (greenFee != null) {
      const gf = Number(greenFee);
      if (gf >= 0 && Number.isFinite(gf)) updates.greenFee = gf;
    }
    if (prizePool != null) {
      const pp = Number(prizePool);
      if (pp >= 0 && Number.isFinite(pp)) updates.prizePool = pp;
    }
    if (clubDonation != null) {
      const cd = Number(clubDonation);
      if (cd >= 0 && Number.isFinite(cd)) updates.clubDonation = cd;
    }
    if (paymentMethod === "venmo" || paymentMethod === "cash") {
      updates.paymentMethod = paymentMethod;
      updates.venmoUsername = paymentMethod === "venmo" && venmoUsername ? venmoUsername.trim() : null;
    } else if (paymentMethod === null) {
      updates.paymentMethod = null;
      updates.venmoUsername = null;
    }
    if (prizes !== undefined) {
      updates.prizes = Array.isArray(prizes) ? JSON.stringify(prizes) : null;
    }
    if (typeof adminOnly === "boolean") {
      updates.adminOnly = adminOnly;
    }

    if (
      updates.name != null ||
      Object.prototype.hasOwnProperty.call(updates, "date") ||
      Object.prototype.hasOwnProperty.call(updates, "dayTbd")
    ) {
      const name = (updates.name as string) ?? tournament.name;
      const nextDate = Object.prototype.hasOwnProperty.call(updates, "date")
        ? (updates.date as Date | null)
        : tournament.date;
      const nextDayTbd = Object.prototype.hasOwnProperty.call(updates, "dayTbd")
        ? Boolean(updates.dayTbd)
        : tournament.dayTbd;
      const baseSlug = tournamentSlug(nextDate, name, nextDayTbd);
      updates.slug = await findUniqueSlug(baseSlug, tournament.id);
    }

    const updated = await prisma.tournament.update({
      where: { id: tournament.id },
      data: updates,
    });

    return NextResponse.json(updated);
  } catch (err) {
    console.error("Tournament update failed:", err);
    return NextResponse.json(
      { error: "Failed to update tournament" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/tournaments/[id] - Delete a tournament (admin only)
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, error } = await requireAdmin(request);
  if (error) {
    return NextResponse.json(error.json, { status: error.status });
  }

  const { id: idOrSlug } = await params;

  const tournament = await findTournamentByIdOrSlug(idOrSlug);
  if (!tournament) {
    return NextResponse.json({ error: "Tournament not found" }, { status: 404 });
  }

  await prisma.tournament.delete({
    where: { id: tournament.id },
  });

  return NextResponse.json({ ok: true });
}
