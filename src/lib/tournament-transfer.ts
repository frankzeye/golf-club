import { prisma } from "@/lib/db";
import { findUniquePlayRoundSlug } from "@/lib/play-round-slug";
import { tournamentSlug } from "@/lib/tournament-slug";

export const TOURNAMENT_EXPORT_VERSION = 1;

type PrizeRecord = {
  name?: string;
  amount?: number;
  winnerId?: string;
  winnerIds?: string[];
  winnerEmail?: string;
  winnerEmails?: string[];
  result?: string;
  [key: string]: unknown;
};

export interface TournamentExportFile {
  version: number;
  exportedAt: string;
  tournaments: TournamentExportRecord[];
}

export interface TournamentExportRecord {
  slug: string;
  name: string;
  description: string | null;
  date: string | null;
  dayTbd?: boolean;
  startTime: string | null;
  course: string;
  courseId: string | null;
  scoringFormat: string;
  individualOrTeam: string;
  teamSize: number | null;
  availableSpots: number;
  greenFee: number;
  prizePool: number;
  clubDonation: number;
  paymentMethod: string | null;
  venmoUsername: string | null;
  prizes: PrizeRecord[];
  adminOnly: boolean;
  createdAt: string;
  registrations: Array<{
    email: string;
    paymentStatus: string;
    handicapIndex: number | null;
    teammateEmail: string | null;
    createdAt: string;
  }>;
  comments: Array<{
    email: string;
    content: string;
    createdAt: string;
    replies: Array<{
      email: string;
      content: string;
      createdAt: string;
    }>;
  }>;
  flights: Array<{
    name: string;
    sortOrder: number;
    minHandicap: number | null;
    maxHandicap: number | null;
    memberEmails: string[];
  }>;
  foursomes: Array<{
    name: string;
    sortOrder: number;
    startTime: string | null;
    startHole: number;
    memberEmails: string[];
  }>;
  teams: Array<{
    name: string;
    sortOrder: number;
    memberEmails: string[];
  }>;
  playRound: {
    slug: string;
    course: string;
    courseId: string | null;
    holeCount: number;
    status: string;
    createdByEmail: string | null;
    createdAt: string;
    players: Array<{
      email: string;
      scores: unknown;
      handicapIndex: number | null;
      scoringSubmittedAt: string | null;
    }>;
  } | null;
}

export interface TournamentImportResult {
  imported: number;
  replaced: number;
  skippedMembers: string[];
}

function parsePrizes(raw: string | null): PrizeRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function remapPrizesForExport(
  prizes: PrizeRecord[],
  emailByUserId: Map<string, string>
): PrizeRecord[] {
  return prizes.map((prize) => {
    const next: PrizeRecord = { ...prize };
    if (prize.winnerId) {
      next.winnerEmail = emailByUserId.get(prize.winnerId);
      delete next.winnerId;
    }
    if (Array.isArray(prize.winnerIds)) {
      next.winnerEmails = prize.winnerIds
        .map((id) => emailByUserId.get(id))
        .filter((email): email is string => Boolean(email));
      delete next.winnerIds;
    }
    return next;
  });
}

function remapPrizesForImport(
  prizes: PrizeRecord[],
  userIdByEmail: Map<string, string>
): PrizeRecord[] {
  return prizes.map((prize) => {
    const next: PrizeRecord = { ...prize };
    if (prize.winnerEmail) {
      const id = userIdByEmail.get(prize.winnerEmail.toLowerCase());
      if (id) next.winnerId = id;
      delete next.winnerEmail;
    } else if (prize.winnerId && !userIdByEmail.has(prize.winnerId)) {
      delete next.winnerId;
    }
    if (Array.isArray(prize.winnerEmails)) {
      next.winnerIds = prize.winnerEmails
        .map((email) => userIdByEmail.get(email.toLowerCase()))
        .filter((id): id is string => Boolean(id));
      delete next.winnerEmails;
    }
    return next;
  });
}

async function existingCourseId(courseId: string | null | undefined) {
  if (!courseId) return null;
  const course = await prisma.golfCourse.findUnique({
    where: { id: courseId },
    select: { id: true },
  });
  return course?.id ?? null;
}

export async function exportTournaments(): Promise<TournamentExportFile> {
  const tournaments = await prisma.tournament.findMany({
    orderBy: { date: "asc" },
    include: {
      registrations: {
        include: {
          user: { select: { email: true } },
          teammate: { select: { email: true } },
        },
      },
      comments: {
        where: { parentId: null },
        orderBy: { createdAt: "asc" },
        include: {
          user: { select: { email: true } },
          replies: {
            orderBy: { createdAt: "asc" },
            include: { user: { select: { email: true } } },
          },
        },
      },
      flights: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: {
          members: { include: { user: { select: { email: true } } } },
        },
      },
      foursomes: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: {
          members: { include: { user: { select: { email: true } } } },
        },
      },
      teams: {
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: {
          members: { include: { user: { select: { email: true } } } },
        },
      },
      playRound: {
        include: {
          createdBy: { select: { email: true } },
          players: { include: { user: { select: { email: true } } } },
        },
      },
    },
  });

  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  const emailByUserId = new Map(users.map((user) => [user.id, user.email]));

  return {
    version: TOURNAMENT_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    tournaments: tournaments.map((tournament) => ({
      slug: tournament.slug ?? tournamentSlug(tournament.date, tournament.name, tournament.dayTbd),
      name: tournament.name,
      description: tournament.description,
      date: tournament.date ? tournament.date.toISOString() : null,
      dayTbd: tournament.dayTbd,
      startTime: tournament.startTime,
      course: tournament.course,
      courseId: tournament.courseId,
      scoringFormat: tournament.scoringFormat,
      individualOrTeam: tournament.individualOrTeam,
      teamSize: tournament.teamSize,
      availableSpots: tournament.availableSpots,
      greenFee: tournament.greenFee,
      prizePool: tournament.prizePool,
      clubDonation: tournament.clubDonation,
      paymentMethod: tournament.paymentMethod,
      venmoUsername: tournament.venmoUsername,
      prizes: remapPrizesForExport(parsePrizes(tournament.prizes), emailByUserId),
      adminOnly: tournament.adminOnly,
      createdAt: tournament.createdAt.toISOString(),
      registrations: tournament.registrations.map((registration) => ({
        email: registration.user.email,
        paymentStatus: registration.paymentStatus,
        handicapIndex: registration.handicapIndex,
        teammateEmail: registration.teammate?.email ?? null,
        createdAt: registration.createdAt.toISOString(),
      })),
      comments: tournament.comments.map((comment) => ({
        email: comment.user.email,
        content: comment.content,
        createdAt: comment.createdAt.toISOString(),
        replies: comment.replies.map((reply) => ({
          email: reply.user.email,
          content: reply.content,
          createdAt: reply.createdAt.toISOString(),
        })),
      })),
      flights: tournament.flights.map((flight) => ({
        name: flight.name,
        sortOrder: flight.sortOrder,
        minHandicap: flight.minHandicap,
        maxHandicap: flight.maxHandicap,
        memberEmails: flight.members.map((member) => member.user.email),
      })),
      foursomes: tournament.foursomes.map((foursome) => ({
        name: foursome.name,
        sortOrder: foursome.sortOrder,
        startTime: foursome.startTime,
        startHole: foursome.startHole,
        memberEmails: foursome.members.map((member) => member.user.email),
      })),
      teams: tournament.teams.map((team) => ({
        name: team.name,
        sortOrder: team.sortOrder,
        memberEmails: team.members.map((member) => member.user.email),
      })),
      playRound: tournament.playRound
        ? {
            slug: tournament.playRound.slug,
            course: tournament.playRound.course,
            courseId: tournament.playRound.courseId,
            holeCount: tournament.playRound.holeCount,
            status: tournament.playRound.status,
            createdByEmail: tournament.playRound.createdBy.email,
            createdAt: tournament.playRound.createdAt.toISOString(),
            players: tournament.playRound.players.map((player) => ({
              email: player.user.email,
              scores: player.scores,
              handicapIndex: player.handicapIndex,
              scoringSubmittedAt: player.scoringSubmittedAt?.toISOString() ?? null,
            })),
          }
        : null,
    })),
  };
}

function isExportFile(value: unknown): value is TournamentExportFile {
  if (!value || typeof value !== "object") return false;
  const file = value as TournamentExportFile;
  return Array.isArray(file.tournaments);
}

export async function importTournaments(
  payload: unknown,
  importerUserId: string
): Promise<TournamentImportResult> {
  if (!isExportFile(payload)) {
    throw new Error("Invalid tournament export file");
  }

  const users = await prisma.user.findMany({ select: { id: true, email: true } });
  const userIdByEmail = new Map(
    users.map((user) => [user.email.toLowerCase(), user.id])
  );
  const skipped = new Set<string>();

  const resolveUserId = (email: string | null | undefined) => {
    if (!email) return null;
    const id = userIdByEmail.get(email.toLowerCase());
    if (!id) skipped.add(email.toLowerCase());
    return id ?? null;
  };

  let imported = 0;
  let replaced = 0;

  for (const record of payload.tournaments) {
    if (!record?.name || !record?.course || !record?.scoringFormat) {
      throw new Error("Each tournament needs a name, course, and scoring format");
    }

    const importedDate = record.date ? new Date(record.date) : null;
    if (record.date && Number.isNaN(importedDate?.getTime())) {
      throw new Error(`Invalid date for tournament "${record.name}"`);
    }

    const slug =
      typeof record.slug === "string" && record.slug.trim()
        ? record.slug.trim()
        : tournamentSlug(importedDate, record.name, record.dayTbd === true);

    const existing = await prisma.tournament.findUnique({
      where: { slug },
      include: { playRound: { select: { id: true } } },
    });

    if (existing) {
      if (existing.playRound) {
        await prisma.playRound.delete({ where: { id: existing.playRound.id } });
      }
      await prisma.tournament.delete({ where: { id: existing.id } });
      replaced += 1;
    }

    const tournament = await prisma.tournament.create({
      data: {
        slug,
        name: record.name,
        description: record.description ?? null,
        date: importedDate,
        dayTbd: importedDate ? record.dayTbd === true : false,
        startTime: record.startTime ?? null,
        course: record.course,
        courseId: await existingCourseId(record.courseId),
        scoringFormat: record.scoringFormat,
        individualOrTeam: record.individualOrTeam === "team" ? "team" : "individual",
        teamSize: record.individualOrTeam === "team" ? record.teamSize : null,
        availableSpots: record.availableSpots || 1,
        greenFee: record.greenFee ?? 0,
        prizePool: record.prizePool ?? 0,
        clubDonation: record.clubDonation ?? 0,
        paymentMethod: record.paymentMethod ?? null,
        venmoUsername: record.venmoUsername ?? null,
        prizes: JSON.stringify(
          remapPrizesForImport(Array.isArray(record.prizes) ? record.prizes : [], userIdByEmail)
        ),
        adminOnly: !!record.adminOnly,
        createdAt: record.createdAt ? new Date(record.createdAt) : new Date(),
      },
    });

    for (const registration of record.registrations ?? []) {
      const userId = resolveUserId(registration.email);
      if (!userId) continue;
      await prisma.tournamentRegistration.create({
        data: {
          tournamentId: tournament.id,
          userId,
          paymentStatus: registration.paymentStatus || "unpaid",
          handicapIndex: registration.handicapIndex,
          teammateUserId: resolveUserId(registration.teammateEmail),
          createdAt: registration.createdAt ? new Date(registration.createdAt) : new Date(),
        },
      });
    }

    for (const comment of record.comments ?? []) {
      const userId = resolveUserId(comment.email);
      if (!userId) continue;
      const created = await prisma.comment.create({
        data: {
          tournamentId: tournament.id,
          userId,
          content: comment.content,
          createdAt: comment.createdAt ? new Date(comment.createdAt) : new Date(),
        },
      });
      for (const reply of comment.replies ?? []) {
        const replyUserId = resolveUserId(reply.email);
        if (!replyUserId) continue;
        await prisma.comment.create({
          data: {
            tournamentId: tournament.id,
            userId: replyUserId,
            parentId: created.id,
            content: reply.content,
            createdAt: reply.createdAt ? new Date(reply.createdAt) : new Date(),
          },
        });
      }
    }

    for (const flight of record.flights ?? []) {
      const created = await prisma.tournamentFlight.create({
        data: {
          tournamentId: tournament.id,
          name: flight.name,
          sortOrder: flight.sortOrder ?? 0,
          minHandicap: flight.minHandicap,
          maxHandicap: flight.maxHandicap,
        },
      });
      for (const email of flight.memberEmails ?? []) {
        const userId = resolveUserId(email);
        if (!userId) continue;
        await prisma.tournamentFlightMember.create({
          data: { flightId: created.id, userId },
        });
      }
    }

    for (const foursome of record.foursomes ?? []) {
      const created = await prisma.tournamentFoursome.create({
        data: {
          tournamentId: tournament.id,
          name: foursome.name,
          sortOrder: foursome.sortOrder ?? 0,
          startTime: foursome.startTime ?? null,
          startHole: foursome.startHole ?? 1,
        },
      });
      for (const email of foursome.memberEmails ?? []) {
        const userId = resolveUserId(email);
        if (!userId) continue;
        await prisma.tournamentFoursomeMember.create({
          data: { foursomeId: created.id, userId },
        });
      }
    }

    for (const team of record.teams ?? []) {
      const created = await prisma.tournamentTeam.create({
        data: {
          tournamentId: tournament.id,
          name: team.name,
          sortOrder: team.sortOrder ?? 0,
        },
      });
      for (const email of team.memberEmails ?? []) {
        const userId = resolveUserId(email);
        if (!userId) continue;
        await prisma.tournamentTeamMember.create({
          data: { teamId: created.id, userId },
        });
      }
    }

    if (record.playRound) {
      const createdById =
        resolveUserId(record.playRound.createdByEmail) ?? importerUserId;
      const slugForRound = await findUniquePlayRoundSlug(
        record.playRound.slug || `play-${slug}`
      );
      const playRound = await prisma.playRound.create({
        data: {
          slug: slugForRound,
          course: record.playRound.course || record.course,
          courseId: await existingCourseId(record.playRound.courseId),
          tournamentId: tournament.id,
          holeCount: record.playRound.holeCount || 18,
          status: record.playRound.status || "in_progress",
          createdById,
          createdAt: record.playRound.createdAt
            ? new Date(record.playRound.createdAt)
            : new Date(),
        },
      });
      for (const player of record.playRound.players ?? []) {
        const userId = resolveUserId(player.email);
        if (!userId) continue;
        await prisma.playRoundPlayer.create({
          data: {
            playRoundId: playRound.id,
            userId,
            scores: player.scores ?? {},
            handicapIndex: player.handicapIndex,
            scoringSubmittedAt: player.scoringSubmittedAt
              ? new Date(player.scoringSubmittedAt)
              : null,
          },
        });
      }
    }

    imported += 1;
  }

  return {
    imported,
    replaced,
    skippedMembers: [...skipped].sort(),
  };
}
