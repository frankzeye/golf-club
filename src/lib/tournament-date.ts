export const TOURNAMENT_DATE_TBD_LABEL = "Date TBD";

const MONTH_VALUE = /^\d{4}-\d{2}$/;
const DATE_VALUE = /^\d{4}-\d{2}-\d{2}/;

export function isTournamentDateTbd(
  date: Date | string | null | undefined
): boolean {
  if (date == null) return true;
  if (typeof date === "string" && date.trim() === "") return true;
  return false;
}

export function tournamentMonthValue(
  date: Date | string | null | undefined
): string {
  if (!date) return "";
  if (typeof date === "string") {
    if (MONTH_VALUE.test(date)) return date;
    if (DATE_VALUE.test(date)) return date.slice(0, 7);
    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return "";
    return `${parsed.getUTCFullYear()}-${String(parsed.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function firstOfMonthDate(month: string): string {
  return MONTH_VALUE.test(month) ? `${month}-01` : "";
}

export function currentTournamentMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function isTournamentMonthPast(month: string, now: Date = new Date()): boolean {
  return MONTH_VALUE.test(month) && month < currentTournamentMonth(now);
}

function dateFromMonthValue(month: string): Date {
  return new Date(`${month}-01T00:00:00.000Z`);
}

export function parseOptionalTournamentDate(
  value: unknown,
  dayTbd = false
): { ok: true; date: Date | null; dayTbd: boolean } | { ok: false; error: string } {
  if (value == null || value === "" || value === "TBD" || value === "tbd") {
    return { ok: true, date: null, dayTbd: false };
  }
  if (typeof value === "string" && MONTH_VALUE.test(value.trim())) {
    return { ok: true, date: dateFromMonthValue(value.trim()), dayTbd: true };
  }
  if (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date)) {
    return { ok: false, error: "Invalid date" };
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: "Invalid date" };
  }
  if (dayTbd) {
    const month = tournamentMonthValue(date);
    if (!month) return { ok: false, error: "Invalid date" };
    return { ok: true, date: dateFromMonthValue(month), dayTbd: true };
  }
  return { ok: true, date, dayTbd: false };
}

export function formatTournamentDateLabel(
  date: Date | string | null | undefined,
  options?: {
    dayTbd?: boolean;
    weekday?: "short" | "long" | "none";
    month?: "short" | "long";
    year?: boolean;
  }
): string {
  if (isTournamentDateTbd(date)) return TOURNAMENT_DATE_TBD_LABEL;
  const monthValue = tournamentMonthValue(date);
  if (!monthValue) return TOURNAMENT_DATE_TBD_LABEL;
  const parsed = new Date(`${monthValue}-01T12:00:00`);
  if (options?.dayTbd) {
    const monthYear = parsed.toLocaleDateString("en-US", {
      month: options.month ?? "long",
      year: "numeric",
    });
    return monthYear.replace(" ", " TBD, ");
  }
  const dateStr =
    typeof date === "string" && DATE_VALUE.test(date)
      ? date.slice(0, 10)
      : typeof date === "string" && date.includes("T")
        ? date.slice(0, 10)
        : date instanceof Date
          ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`
          : `${monthValue}-01`;
  const full = new Date(`${dateStr}T12:00:00`);
  return full.toLocaleDateString("en-US", {
    weekday: options?.weekday === "none" ? undefined : options?.weekday,
    month: options?.month ?? "long",
    day: "numeric",
    year: options?.year === false ? undefined : "numeric",
  });
}

export function compareTournamentDatesDesc(
  a: Date | null | undefined,
  b: Date | null | undefined
): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return b.getTime() - a.getTime();
}

export function endOfTournamentMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0, 23, 59, 59, 999));
}
