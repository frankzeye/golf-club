import { endOfTournamentMonth } from "@/lib/tournament-date";

/** Tournament is finished when scoring is completed, even if the calendar date is still in the future. */
export function isTournamentScoringCompleted(
  playRound: { status: string } | null | undefined
): boolean {
  return playRound?.status === "completed";
}

export function isTournamentPast(
  tournament: { date: Date | null; dayTbd?: boolean | null },
  playRound: { status: string } | null | undefined,
  now: Date = new Date()
): boolean {
  if (isTournamentScoringCompleted(playRound)) return true;
  if (!tournament.date) return false;
  if (tournament.dayTbd) {
    return endOfTournamentMonth(tournament.date) < now;
  }
  return tournament.date < now;
}

export function isTournamentUpcoming(
  tournament: { date: Date | null; dayTbd?: boolean | null },
  playRound: { status: string } | null | undefined,
  now: Date = new Date()
): boolean {
  return !isTournamentPast(tournament, playRound, now);
}
