"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { Header } from "@/components/Header";
import { AdminRegisterMemberForm } from "@/components/AdminRegisterMemberForm";
import { CourseAutocomplete } from "@/components/CourseAutocomplete";
import { CourseStrokeIndexEditor } from "@/components/CourseStrokeIndexEditor";
import { AvatarWithSash } from "@/components/AvatarWithSash";
import { formatStartTime } from "@/lib/tournament-time";
import { formatTournamentDateLabel } from "@/lib/tournament-date";
import {
  TOURNAMENT_SCORING_FORMATS,
  FLIGHTS_SCORING_FORMAT,
  allowsTeammatePreference,
} from "@/lib/tournament-scoring-formats";
import { memberProfileHref } from "@/lib/member-slug";
import {
  TournamentFlightLeaderboards,
  TournamentFlightsManager,
  TournamentLeaderboard,
  TournamentTeamLeaderboard,
  type TournamentFlightData,
} from "@/components/TournamentFlightsManager";
import {
  TournamentFoursomesManager,
  type TournamentFoursomeData,
} from "@/components/TournamentFoursomesManager";
import {
  TournamentTeamsManager,
  type TournamentTeamData,
} from "@/components/TournamentTeamsManager";

interface CommentUser {
  id: string;
  slug: string;
  firstName: string;
  lastName: string;
  fullName: string;
  imageUrl: string | null;
  scgaOfficial?: boolean;
}

interface CommentWithReplies {
  id: string;
  content: string;
  createdAt: string;
  user: CommentUser;
  replies: Array<{
    id: string;
    content: string;
    createdAt: string;
    user: CommentUser;
  }>;
}

interface RegisteredUser {
  id: string;
  slug: string;
  registrationId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  imageUrl: string | null;
  scgaOfficial?: boolean;
  handicapIndex: number | null;
  paymentStatus: string;
  teammateUserId?: string | null;
  teammateName?: string | null;
  teammateSlug?: string | null;
}

interface ClubMember {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
}

interface Prize {
  name: string;
  amount: number;
  winnerId?: string;
  winnerIds?: string[];
  result?: string;
}

/** One row per prize: one slot (individual) or `teamSize` slots (team). */
function prizeWinnerSelectionsFromServer(
  prizes: Prize[],
  individualOrTeam: string,
  teamSize: number | null
): string[][] {
  const slots = individualOrTeam === "team" ? teamSize ?? 2 : 1;
  return prizes.map((p) => {
    if (individualOrTeam !== "team") {
      return [p.winnerId ?? ""];
    }
    const fromArr =
      Array.isArray(p.winnerIds) && p.winnerIds.length > 0
        ? [...p.winnerIds]
        : p.winnerId
          ? [p.winnerId]
          : [];
    const row: string[] = [];
    for (let i = 0; i < slots; i++) row.push(fromArr[i] ?? "");
    return row;
  });
}

interface TournamentDetail {
  id: string;
  slug?: string;
  name: string;
  description?: string | null;
  date: string;
  dayTbd?: boolean;
  startTime: string | null;
  course: string;
  courseId?: string | null;
  scoringFormat: string;
  individualOrTeam: string;
  teamSize: number | null;
  availableSpots: number;
  greenFee: number;
  prizePool: number;
  clubDonation: number;
  paymentMethod: string | null;
  venmoUsername: string | null;
  prizes: Prize[];
  adminOnly?: boolean;
  registeredCount: number;
  isRegistered: boolean;
  myPaymentStatus: string | null;
  myTeammateUserId?: string | null;
  registeredUsers: RegisteredUser[];
  flights?: TournamentFlightData[];
  foursomes?: TournamentFoursomeData[];
  teams?: TournamentTeamData[];
  flightLeaderboards?: {
    net: Array<{
      flightId: string;
      flightName: string;
      minHandicap: number | null;
      maxHandicap: number | null;
      leader: {
        userId: string;
        fullName: string;
        toPar: number | null;
        total: number;
      } | null;
      rows: Array<{
        rank: number;
        userId: string;
        fullName: string;
        imageUrl: string | null;
        handicapIndex: number | null;
        total: number;
        holesPlayed: number;
        toPar: number | null;
      }>;
    }>;
    gross: Array<{
      flightId: string;
      flightName: string;
      minHandicap: number | null;
      maxHandicap: number | null;
      leader: {
        userId: string;
        fullName: string;
        toPar: number | null;
        total: number;
      } | null;
      rows: Array<{
        rank: number;
        userId: string;
        fullName: string;
        imageUrl: string | null;
        handicapIndex: number | null;
        total: number;
        holesPlayed: number;
        toPar: number | null;
      }>;
    }>;
  };
  leaderboard?: {
    net: Array<{
      rank: number;
      userId: string;
      fullName: string;
      imageUrl: string | null;
      handicapIndex: number | null;
      total: number;
      holesPlayed: number;
      toPar: number | null;
    }>;
    gross: Array<{
      rank: number;
      userId: string;
      fullName: string;
      imageUrl: string | null;
      handicapIndex: number | null;
      total: number;
      holesPlayed: number;
      toPar: number | null;
    }>;
  };
  teamLeaderboard?: {
    net: Array<{
      rank: number;
      teamId: string;
      teamName: string;
      memberNames: string;
      memberCount: number;
      total: number;
      holesPlayed: number;
      toPar: number | null;
      isStableford: boolean;
    }>;
    gross: Array<{
      rank: number;
      teamId: string;
      teamName: string;
      memberNames: string;
      memberCount: number;
      total: number;
      holesPlayed: number;
      toPar: number | null;
      isStableford: boolean;
    }>;
  };
  playRound?: {
    id: string;
    slug: string;
    status: string;
  } | null;
  scoringCompleted?: boolean;
  isUpcoming?: boolean;
}

export default function TournamentDetailPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;
  const [tournament, setTournament] = useState<TournamentDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [registering, setRegistering] = useState(false);
  const [removingRegistrationId, setRemovingRegistrationId] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [comments, setComments] = useState<CommentWithReplies[]>([]);
  const [newComment, setNewComment] = useState("");
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    description: "",
    date: "",
    month: "",
    dateTbd: false,
    dayTbd: false,
    startTime: "",
    course: "",
    courseId: null as string | null,
    scoringFormat: "",
    individualOrTeam: "individual" as "individual" | "team",
    teamSize: "2" as "2" | "4",
    availableSpots: "",
    greenFee: "",
    prizePool: "",
    clubDonation: "",
    paymentMethod: "" as "" | "venmo" | "cash",
    venmoUsername: "",
    prizes: [] as {
      name: string;
      amount: string;
      winnerId?: string;
      winnerIds?: string[];
      result?: string;
    }[],
  });
  const [prizeWinnerSelections, setPrizeWinnerSelections] = useState<string[][]>([]);
  const [prizeResults, setPrizeResults] = useState<string[]>([]);
  const [isSavingWinners, setIsSavingWinners] = useState(false);
  const [clubMembers, setClubMembers] = useState<ClubMember[]>([]);
  const [handicapDrafts, setHandicapDrafts] = useState<Record<string, string>>({});
  const [savingHandicapId, setSavingHandicapId] = useState<string | null>(null);
  const [generatingTeams, setGeneratingTeams] = useState(false);
  const [teammateUserId, setTeammateUserId] = useState("");

  const loadComments = useCallback(() => {
    if (!id) return;
    fetch(`/api/tournaments/${id}/comments`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setComments)
      .catch(() => setComments([]));
  }, [id]);

  const loadTournament = useCallback(() => {
    if (!id) return;
    fetch(`/api/tournaments/${id}`)
      .then((res) => {
        if (!res.ok) throw new Error("Not found");
        return res.json();
      })
      .then((data) => ({
        ...data,
        date: typeof data.date === "string" ? data.date.split("T")[0] : "",
      }))
      .then((data) => {
        setError("");
        setTournament(data);
        setTeammateUserId(data.myTeammateUserId ?? "");
        setHandicapDrafts(
          Object.fromEntries(
            (data.registeredUsers ?? []).map(
              (user: RegisteredUser) => [
                user.registrationId,
                user.handicapIndex != null ? String(user.handicapIndex) : "",
              ]
            )
          )
        );
        setEditForm({
          name: data.name ?? "",
          description: data.description ?? "",
          date: data.date ?? "",
          month: data.date ? String(data.date).slice(0, 7) : "",
          dateTbd: !data.date,
          dayTbd: Boolean(data.date) && !!data.dayTbd,
          startTime: data.startTime ?? "",
          course: data.course ?? "",
          courseId: data.courseId ?? null,
          scoringFormat: data.scoringFormat ?? "",
          individualOrTeam: data.individualOrTeam ?? "individual",
          teamSize: data.teamSize === 4 ? "4" : "2",
          availableSpots: String(data.availableSpots ?? ""),
          greenFee: data.greenFee != null ? String(data.greenFee) : "",
          prizePool: data.prizePool != null ? String(data.prizePool) : "",
          clubDonation: data.clubDonation != null ? String(data.clubDonation) : "",
          paymentMethod: (data.paymentMethod === "venmo" || data.paymentMethod === "cash") ? data.paymentMethod : "",
          venmoUsername: data.venmoUsername ?? "",
          prizes: (data.prizes || []).map((p: Prize) => ({
            name: p.name,
            amount: String(p.amount),
            winnerId: p.winnerId,
            winnerIds: p.winnerIds,
            result: p.result,
          })),
        });
        setPrizeWinnerSelections(
          prizeWinnerSelectionsFromServer(
            data.prizes || [],
            data.individualOrTeam ?? "individual",
            data.teamSize ?? null
          )
        );
        setPrizeResults((data.prizes || []).map((p: Prize) => p.result ?? ""));
      })
      .catch(() => setError("Tournament not found"))
      .finally(() => setIsLoading(false));
  }, [id]);

  useEffect(() => {
    if (status === "loading" || !id) return;
    loadTournament();
    loadComments();
  }, [status, id, loadTournament, loadComments]);

  const registeredUsersSortedAlphabetical = useMemo(() => {
    if (!tournament?.registeredUsers?.length) return [];
    return [...tournament.registeredUsers].sort((a, b) =>
      a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" })
    );
  }, [tournament?.registeredUsers]);

  const isAdmin = session?.user?.role === "admin";

  const availableMembersToAdd = useMemo(() => {
    if (!tournament) return [];
    const registeredIds = new Set(tournament.registeredUsers.map((u) => u.id));
    return clubMembers
      .filter((m) => !registeredIds.has(m.id))
      .sort((a, b) =>
        a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" })
      );
  }, [clubMembers, tournament]);

  const teammateOptions = useMemo(() => {
    if (!session?.user?.id) return [];
    return [...clubMembers]
      .filter((m) => m.id !== session.user.id)
      .sort((a, b) =>
        a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" })
      );
  }, [clubMembers, session?.user?.id]);

  useEffect(() => {
    if (
      status !== "authenticated" ||
      !tournament ||
      (tournament.individualOrTeam !== "team" && !isAdmin)
    ) {
      return;
    }
    fetch("/api/members")
      .then((res) => (res.ok ? res.json() : []))
      .then(setClubMembers)
      .catch(() => setClubMembers([]));
  }, [status, isAdmin, tournament]);

  const handleSubmitComment = async (e: React.FormEvent, parentId?: string) => {
    e.preventDefault();
    if (!tournament) return;
    const content = parentId ? replyContent.trim() : newComment.trim();
    if (!content) return;
    setIsSubmittingComment(true);
    setError("");
    try {
      const res = await fetch(`/api/tournaments/${tournament.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, ...(parentId && { parentId }) }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to post comment");
        return;
      }
      setNewComment("");
      setReplyContent("");
      setReplyingTo(null);
      loadComments();
    } catch {
      setError("Failed to post comment");
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleRegister = async () => {
    if (!tournament) return;
    const totalBuyIn = (tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0);
    if (totalBuyIn > 0 && tournament.paymentMethod === "venmo" && tournament.venmoUsername) {
      const note = encodeURIComponent(`${tournament.name} - buy-in`);
      const venmoUser = tournament.venmoUsername.replace(/^@/, "");
      window.open(
        `https://venmo.com/${venmoUser}?txn=pay&amount=${totalBuyIn.toFixed(2)}&note=${note}`,
        "_blank",
        "noopener,noreferrer"
      );
    }
    setRegistering(true);
    setError("");
    try {
      const res = await fetch(`/api/tournaments/${tournament.id}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teammateUserId:
            allowsTeammatePreference(tournament) && teammateUserId
              ? teammateUserId
              : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to register");
        return;
      }
      loadTournament();
    } catch {
      setError("Something went wrong");
    } finally {
      setRegistering(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!tournament) return;
    setIsSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/tournaments/${tournament.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name.trim(),
          description: editForm.description.trim() || null,
          date: editForm.dateTbd ? null : editForm.dayTbd ? editForm.month : editForm.date,
          dayTbd: !editForm.dateTbd && editForm.dayTbd,
          startTime: editForm.startTime || null,
          course: editForm.course.trim(),
          courseId: editForm.courseId,
          scoringFormat: editForm.scoringFormat,
          individualOrTeam: editForm.individualOrTeam,
          teamSize: editForm.individualOrTeam === "team" ? parseInt(editForm.teamSize, 10) : null,
          availableSpots: parseInt(editForm.availableSpots, 10),
          greenFee: parseFloat(editForm.greenFee) || 0,
          prizePool: parseFloat(editForm.prizePool) || 0,
          clubDonation: parseFloat(editForm.clubDonation) || 0,
          paymentMethod: editForm.paymentMethod || null,
          venmoUsername: editForm.paymentMethod === "venmo" ? editForm.venmoUsername : null,
          prizes: editForm.prizes
            .filter((p) => p.name.trim() && p.amount.trim())
            .map((p) => {
              const row: Record<string, unknown> = {
                name: p.name.trim(),
                amount: parseFloat(p.amount) || 0,
              };
              if (p.result?.trim()) row.result = p.result.trim();
              if (editForm.individualOrTeam === "team") {
                const ids = (Array.isArray(p.winnerIds) ? p.winnerIds : []).filter(Boolean);
                if (ids.length > 0) row.winnerIds = [...new Set(ids)];
                else if (p.winnerId) row.winnerIds = [p.winnerId];
              } else if (p.winnerId) {
                row.winnerId = p.winnerId;
              }
              return row;
            }),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save");
        return;
      }
      setIsEditing(false);
      const nextSlug = data.slug ?? tournament.slug ?? tournament.id;
      if (nextSlug && nextSlug !== id) {
        router.replace(`/tournaments/${nextSlug}`);
        return;
      }
      loadTournament();
    } catch {
      setError("Failed to save");
    } finally {
      setIsSaving(false);
    }
  };

  const handleMarkPaid = async () => {
    if (!tournament) return;
    setMarkingPaid(true);
    setError("");
    try {
      const res = await fetch(
        `/api/tournaments/${tournament.id}/register/mark-paid`,
        { method: "POST" }
      );
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to mark as paid");
        return;
      }
      loadTournament();
    } catch {
      setError("Failed to mark as paid");
    } finally {
      setMarkingPaid(false);
    }
  };

  const handleDelete = async () => {
    if (!tournament || !confirm("Are you sure you want to delete this tournament? This cannot be undone.")) return;
    setIsDeleting(true);
    setError("");
    try {
      const res = await fetch(`/api/tournaments/${tournament.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to delete");
        return;
      }
      router.push("/tournaments");
    } catch {
      setError("Failed to delete tournament");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSaveWinners = async () => {
    if (!tournament || !tournament.prizes?.length) return;
    setIsSavingWinners(true);
    setError("");
    try {
      const isTeam = tournament.individualOrTeam === "team";
      const updatedPrizes = tournament.prizes.map((p, idx) => {
        const row = prizeWinnerSelections[idx] ?? [];
        const base: {
          name: string;
          amount: number;
          result?: string;
          winnerId?: string;
          winnerIds?: string[];
        } = {
          name: p.name,
          amount: p.amount,
          ...(prizeResults[idx]?.trim() && { result: prizeResults[idx].trim() }),
        };
        if (isTeam) {
          const ids = row.map((id) => id.trim()).filter(Boolean);
          const uniq = [...new Set(ids)];
          if (uniq.length > 0) base.winnerIds = uniq;
        } else {
          const id = row[0]?.trim();
          if (id) base.winnerId = id;
        }
        return base;
      });
      const res = await fetch(`/api/tournaments/${tournament.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prizes: updatedPrizes }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to save winners");
        return;
      }
      loadTournament();
    } catch {
      setError("Failed to save winners");
    } finally {
      setIsSavingWinners(false);
    }
  };

  const handleConfirmPayment = async (registrationId: string) => {
    if (!tournament) return;
    setError("");
    try {
      const res = await fetch(
        `/api/tournaments/${tournament.id}/registrations/${registrationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paymentStatus: "confirmed" }),
        }
      );
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to confirm");
        return;
      }
      loadTournament();
    } catch {
      setError("Failed to confirm payment");
    }
  };

  const handleSaveRegistrationHandicap = async (registrationId: string) => {
    if (!tournament) return;

    const raw = handicapDrafts[registrationId]?.trim() ?? "";
    const current = tournament.registeredUsers.find((u) => u.registrationId === registrationId);
    const currentValue =
      current?.handicapIndex != null ? String(current.handicapIndex) : "";

    if (raw === currentValue) return;

    if (raw !== "") {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 54) {
        setError("Handicap index must be between 0 and 54");
        return;
      }
    }

    setSavingHandicapId(registrationId);
    setError("");
    try {
      const res = await fetch(
        `/api/tournaments/${tournament.id}/registrations/${registrationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handicapIndex: raw === "" ? null : Number(raw) }),
        }
      );
      if (!res.ok) {
        const data = await res.json();
        setError(data.error ?? "Failed to save handicap");
        return;
      }
      loadTournament();
    } catch {
      setError("Failed to save handicap");
    } finally {
      setSavingHandicapId(null);
    }
  };

  const handleUnregister = async () => {
    if (!tournament) return;
    setRegistering(true);
    setError("");
    try {
      const res = await fetch(`/api/tournaments/${tournament.id}/register`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to unregister");
        return;
      }
      loadTournament();
    } catch {
      setError("Something went wrong");
    } finally {
      setRegistering(false);
    }
  };

  const handleRandomlyGenerateTeams = async () => {
    if (!tournament) return;
    if ((tournament.teams?.length ?? 0) > 0) {
      const confirmed = window.confirm(
        "This will replace the current teams with a new random assignment. Continue?"
      );
      if (!confirmed) return;
    }
    setGeneratingTeams(true);
    setError("");
    try {
      const res = await fetch(
        `/api/tournaments/${tournament.slug ?? tournament.id}/teams/auto-assign`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to generate teams");
        return;
      }
      setTournament((prev) => (prev ? { ...prev, teams: data.teams ?? [] } : prev));
    } catch {
      setError("Failed to generate teams");
    } finally {
      setGeneratingTeams(false);
    }
  };

  const handleAdminRemoveRegistration = async (
    registrationId: string,
    displayName: string
  ) => {
    if (!tournament) return;
    if (!window.confirm(`Remove ${displayName} from this tournament?`)) return;
    setRemovingRegistrationId(registrationId);
    setError("");
    try {
      const res = await fetch(
        `/api/tournaments/${tournament.id}/registrations/${registrationId}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to remove registration");
        return;
      }
      loadTournament();
    } catch {
      setError("Failed to remove registration");
    } finally {
      setRemovingRegistrationId(null);
    }
  };

  const formatCurrency = (n: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

  const formatCommentDate = (dateStr: string) => {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined });
  };

  const formatDate = (dateStr: string, dayTbd?: boolean) =>
    formatTournamentDateLabel(dateStr, { dayTbd, weekday: "long", month: "long" });

  if (status === "loading" || isLoading) {
    return (
      <div className="flex min-h-screen flex-col bg-stone-50">
        <Header />
        <div className="flex flex-1 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
        </div>
      </div>
    );
  }

  if (error || !tournament) {
    return (
      <div className="flex min-h-screen flex-col bg-stone-50">
        <Header />
        <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
          <p className="text-stone-600">{error || "Tournament not found"}</p>
          <Link
            href="/tournaments"
            className="mt-4 inline-block text-emerald-600 hover:text-emerald-700"
          >
            ← Back to Tournaments
          </Link>
        </div>
      </div>
    );
  }

  const now = new Date();
  const isUpcoming =
    tournament.isUpcoming ??
    (tournament.scoringCompleted
      ? false
      : !tournament.date ||
        (tournament.dayTbd
          ? tournament.date.slice(0, 7) >=
            `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
          : new Date(tournament.date + "T23:59:59") >= now));
  const tournamentDateStr = tournament.date ? tournament.date.split("T")[0] : "";
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const canRecordWinners = tournament.dayTbd
    ? Boolean(tournamentDateStr) && tournamentDateStr.slice(0, 7) <= todayStr.slice(0, 7)
    : Boolean(tournamentDateStr) && tournamentDateStr <= todayStr; // true on tournament day or after
  const isFull = tournament.registeredCount >= tournament.availableSpots;
  const hasBuyIn =
    (tournament.greenFee ?? 0) +
      (tournament.prizePool ?? 0) +
      (tournament.clubDonation ?? 0) >
    0;

  return (
    <div className="flex min-h-screen flex-col bg-stone-50">
      <Header />
      <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-12">
        <Link
          href="/tournaments"
          className="text-sm text-emerald-600 hover:text-emerald-700"
        >
          ← Back to Tournaments
        </Link>

        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-serif text-2xl font-semibold text-stone-900">
                {tournament.name}
              </h1>
              {tournament.adminOnly ? (
                <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                  Admin only
                </span>
              ) : null}
              <p className="mt-2 font-semibold text-stone-900">
                {formatDate(tournament.date, tournament.dayTbd)}
                {formatStartTime(tournament.startTime) && (
                  <> · {formatStartTime(tournament.startTime)}</>
                )}
                {" · "}
                {tournament.course}
              </p>
              {tournament.description && (
                <p className="mt-1 italic text-stone-600">{tournament.description}</p>
              )}
            </div>
            {isAdmin && !isEditing && (
              <div className="flex shrink-0 flex-wrap gap-2">
                {tournament.registeredUsers.length > 0 && !tournament.scoringCompleted ? (
                  <Link
                    href={`/tournaments/${tournament.slug ?? tournament.id}/setup`}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    Set up tournament
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  {isDeleting ? "…" : "Delete"}
                </button>
              </div>
            )}
          </div>

          {isAdmin &&
          !isEditing &&
          tournament.individualOrTeam === "team" &&
          tournament.registeredCount >= tournament.availableSpots &&
          !tournament.scoringCompleted ? (
            <div className="mt-6 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-emerald-900">All spots filled</p>
                <p className="mt-1 text-sm text-emerald-800">
                  Randomly assign registered players into teams of {tournament.teamSize ?? 2}.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRandomlyGenerateTeams}
                disabled={generatingTeams}
                className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {generatingTeams ? "Generating…" : "Randomly Generate Teams"}
              </button>
            </div>
          ) : null}
          {isEditing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveEdit();
              }}
              className="mt-6 space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-stone-700">Name</label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                  required
                  className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Description</label>
                <textarea
                  value={editForm.description}
                  onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  placeholder="Short description (optional)"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-stone-700">Date</label>
                  {editForm.dayTbd && !editForm.dateTbd ? (
                    <input
                      type="month"
                      value={editForm.month}
                      onChange={(e) => setEditForm((p) => ({ ...p, month: e.target.value }))}
                      required
                      className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  ) : (
                    <input
                      type="date"
                      value={editForm.date}
                      disabled={editForm.dateTbd}
                      onChange={(e) => setEditForm((p) => ({ ...p, date: e.target.value }))}
                      required={!editForm.dateTbd}
                      className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:bg-stone-100 disabled:text-stone-400"
                    />
                  )}
                  <label className="mt-2 flex items-center gap-2 text-sm text-stone-700">
                    <input
                      type="checkbox"
                      checked={editForm.dateTbd}
                      onChange={(e) =>
                        setEditForm((p) => ({
                          ...p,
                          dateTbd: e.target.checked,
                          dayTbd: e.target.checked ? false : p.dayTbd,
                          date: e.target.checked ? "" : p.date,
                          month: e.target.checked ? "" : p.month,
                        }))
                      }
                      className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    Date TBD
                  </label>
                  <label className="mt-2 flex items-center gap-2 text-sm text-stone-700">
                    <input
                      type="checkbox"
                      checked={editForm.dayTbd}
                      disabled={editForm.dateTbd}
                      onChange={(e) =>
                        setEditForm((p) => ({
                          ...p,
                          dayTbd: e.target.checked,
                          month: e.target.checked ? p.month || p.date.slice(0, 7) : p.month,
                          date: e.target.checked ? p.date : p.date || (p.month ? `${p.month}-01` : ""),
                        }))
                      }
                      className="rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    Day TBD
                  </label>
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700">Start Time</label>
                  <input
                    type="time"
                    value={editForm.startTime}
                    onChange={(e) => setEditForm((p) => ({ ...p, startTime: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Course</label>
                <CourseAutocomplete
                  value={editForm.course}
                  courseId={editForm.courseId}
                  onChange={(name, courseId) =>
                    setEditForm((p) => ({ ...p, course: name, courseId: courseId ?? null }))
                  }
                  placeholder="Search US golf courses"
                  id="edit-course"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Format</label>
                <select
                  value={editForm.scoringFormat}
                  onChange={(e) => setEditForm((p) => ({ ...p, scoringFormat: e.target.value }))}
                  required
                  className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  {TOURNAMENT_SCORING_FORMATS.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Individual or Team</label>
                <div className="mt-2 flex rounded-lg border border-stone-300 p-1">
                  <button
                    type="button"
                    onClick={() => setEditForm((p) => ({ ...p, individualOrTeam: "individual" }))}
                    className={`flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                      editForm.individualOrTeam === "individual"
                        ? "bg-emerald-600 text-white"
                        : "text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    Individual
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditForm((p) => ({ ...p, individualOrTeam: "team" }))}
                    className={`flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                      editForm.individualOrTeam === "team"
                        ? "bg-emerald-600 text-white"
                        : "text-stone-600 hover:bg-stone-100"
                    }`}
                  >
                    Team
                  </button>
                </div>
                {editForm.individualOrTeam === "team" && (
                  <div className="mt-2 flex gap-4">
                    {(["2", "4"] as const).map((size) => (
                      <label key={size} className="flex cursor-pointer items-center gap-2">
                        <input
                          type="radio"
                          name="editTeamSize"
                          value={size}
                          checked={editForm.teamSize === size}
                          onChange={() => setEditForm((p) => ({ ...p, teamSize: size }))}
                          className="h-4 w-4 border-stone-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className="text-sm text-stone-700">{size} players</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Available Spots</label>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={editForm.availableSpots}
                  onChange={(e) => setEditForm((p) => ({ ...p, availableSpots: e.target.value }))}
                  required
                  className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-sm font-medium text-stone-700">Green Fee ($)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={editForm.greenFee}
                    onChange={(e) => setEditForm((p) => ({ ...p, greenFee: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700">Prize Pool ($)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={editForm.prizePool}
                    onChange={(e) => setEditForm((p) => ({ ...p, prizePool: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-stone-700">Club Donation ($)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={editForm.clubDonation}
                    onChange={(e) => setEditForm((p) => ({ ...p, clubDonation: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Payment Options</label>
                <div className="mt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((p) => ({
                        ...p,
                        paymentMethod: p.paymentMethod === "venmo" ? "" : "venmo",
                      }))
                    }
                    className={`rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                      editForm.paymentMethod === "venmo"
                        ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                        : "border-stone-300 text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    Venmo
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((p) => ({
                        ...p,
                        paymentMethod: p.paymentMethod === "cash" ? "" : "cash",
                      }))
                    }
                    className={`rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                      editForm.paymentMethod === "cash"
                        ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                        : "border-stone-300 text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    Cash
                  </button>
                </div>
                {editForm.paymentMethod === "venmo" && (
                  <div className="mt-3">
                    <label className="block text-sm font-medium text-stone-700">Venmo Username</label>
                    <input
                      type="text"
                      value={editForm.venmoUsername}
                      onChange={(e) => setEditForm((p) => ({ ...p, venmoUsername: e.target.value }))}
                      placeholder="@username"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700">Prizes</label>
                <div className="mt-2 space-y-2">
                  {editForm.prizes.map((prize, idx) => (
                    <div key={idx} className="flex gap-2">
                      <input
                        type="text"
                        value={prize.name}
                        onChange={(e) => {
                          const updated = [...editForm.prizes];
                          updated[idx] = { ...updated[idx], name: e.target.value };
                          setEditForm((p) => ({ ...p, prizes: updated }));
                        }}
                        placeholder="Prize name (e.g., 1st Place)"
                        className="flex-1 rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        value={prize.amount}
                        onChange={(e) => {
                          const updated = [...editForm.prizes];
                          updated[idx] = { ...updated[idx], amount: e.target.value };
                          setEditForm((p) => ({ ...p, prizes: updated }));
                        }}
                        placeholder="Amount"
                        className="w-28 rounded-lg border border-stone-300 px-4 py-2.5 text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const updated = editForm.prizes.filter((_, i) => i !== idx);
                          setEditForm((p) => ({ ...p, prizes: updated }));
                        }}
                        className="rounded-lg border border-stone-300 px-3 py-2.5 text-stone-500 hover:bg-stone-50 hover:text-stone-700"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm((p) => ({
                        ...p,
                        prizes: [...p.prizes, { name: "", amount: "" }],
                      }))
                    }
                    className="rounded-lg border border-dashed border-stone-300 px-4 py-2.5 text-sm text-stone-600 hover:border-stone-400 hover:text-stone-700"
                  >
                    + Add Prize
                  </button>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSaving ? "Saving…" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  disabled={isSaving}
                  className="rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
          <dl className="mt-6 space-y-3">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-stone-400">
                Format
              </dt>
              <dd className="text-stone-900">{tournament.scoringFormat}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-stone-400">
                Type
              </dt>
              <dd className="text-stone-900">
                {tournament.individualOrTeam === "team" && tournament.teamSize
                  ? `${tournament.teamSize}-person teams`
                  : "Individual"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-stone-400">
                Spots
              </dt>
              <dd className="text-stone-900">
                {tournament.registeredCount} / {tournament.availableSpots} filled
              </dd>
            </div>
            {((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0)) > 0 && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-stone-400 mb-1">
                  Buy-in
                </dt>
                <dd className="text-stone-900">
                  <span className="font-medium tabular-nums">
                    {formatCurrency((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0))}
                  </span>
                  <span className="ml-2 text-sm text-stone-600">
                    Includes 18 Holes of Golf, Prize Pool, and Registration Fees
                  </span>
                </dd>
              </div>
            )}
            {tournament.prizes && tournament.prizes.length > 0 && (
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-stone-400 mb-1">
                  Prizes
                </dt>
                <dd className="text-stone-900">
                  <table className="w-full border-separate border-spacing-1 text-sm">
                    <thead>
                      <tr>
                        <th className="px-3 py-2 text-left text-xs font-medium text-stone-500">Prize</th>
                        <th className="px-3 py-2 text-right text-xs font-medium text-stone-500">Amount</th>
                        <th className="px-3 py-2 text-left text-xs font-medium text-stone-500">Winner</th>
                        <th className="px-3 py-2 text-left text-xs font-medium text-stone-500">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tournament.prizes.map((prize, idx) => {
                        const winnerIds =
                          tournament.individualOrTeam === "team" &&
                          Array.isArray(prize.winnerIds) &&
                          prize.winnerIds.length > 0
                            ? prize.winnerIds
                            : prize.winnerId
                              ? [prize.winnerId]
                              : [];
                        const winners = winnerIds
                          .map((wid) => tournament.registeredUsers.find((u) => u.id === wid))
                          .filter((u): u is RegisteredUser => Boolean(u));
                        return (
                          <tr key={idx}>
                            <td className="rounded bg-stone-100 px-3 py-2 text-stone-600">{prize.name}</td>
                            <td className="rounded bg-stone-100 px-3 py-2 text-right tabular-nums">{formatCurrency(prize.amount)}</td>
                            <td className="rounded bg-stone-100 px-3 py-2 text-stone-700">
                              {winners.length > 0 ? (
                                <span className="inline-flex flex-wrap gap-x-1 gap-y-0.5">
                                  {winners.map((w, wi) => (
                                    <span key={w.id}>
                                      {wi > 0 ? <span className="text-stone-400"> / </span> : null}
                                      <Link
                                        href={memberProfileHref(w)}
                                        className="hover:text-emerald-600 hover:underline"
                                      >
                                        {w.fullName}
                                      </Link>
                                    </span>
                                  ))}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="rounded bg-stone-100 px-3 py-2 text-stone-700 tabular-nums">{prize.result || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </dd>
              </div>
            )}

            {isAdmin && canRecordWinners && tournament.prizes && tournament.prizes.length > 0 && (
              <div className="mt-6 rounded-lg border border-stone-200 bg-stone-50 p-4">
                <h3 className="text-sm font-semibold text-stone-800">Record Winners</h3>
                <p className="mt-1 text-xs text-stone-600">
                  {tournament.individualOrTeam === "team"
                    ? `Pick up to ${tournament.teamSize ?? 2} registered players per prize (one per slot). Each person can only appear once per prize.`
                    : "Assign winners and record results (e.g. score) for each prize. Winners must be registered for this tournament."}
                </p>
                <div className="mt-4 space-y-3">
                  {tournament.prizes.map((prize, idx) => {
                    const row = prizeWinnerSelections[idx] ?? [];
                    const isTeam = tournament.individualOrTeam === "team";
                    const teamSlots = tournament.teamSize ?? 2;
                    return (
                      <div key={idx} className="flex flex-wrap items-start gap-2">
                        <span className="w-28 shrink-0 pt-2 text-sm font-medium text-stone-700">{prize.name}</span>
                        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                          {isTeam ? (
                            Array.from({ length: teamSlots }).map((_, slotIdx) => {
                              const taken = new Set(
                                row
                                  .map((id, si) => (si !== slotIdx && id ? id : null))
                                  .filter((x): x is string => Boolean(x))
                              );
                              return (
                                <select
                                  key={slotIdx}
                                  value={row[slotIdx] ?? ""}
                                  onChange={(e) => {
                                    setPrizeWinnerSelections((prev) =>
                                      prev.map((r, ridx) => {
                                        if (ridx !== idx) return r;
                                        const nextRow = [...(r.length ? r : Array(teamSlots).fill(""))];
                                        while (nextRow.length < teamSlots) nextRow.push("");
                                        nextRow[slotIdx] = e.target.value;
                                        return nextRow;
                                      })
                                    );
                                  }}
                                  className="min-w-[160px] flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:max-w-[200px]"
                                >
                                  <option value="">
                                    — Player {slotIdx + 1} —
                                  </option>
                                  {registeredUsersSortedAlphabetical
                                    .filter((u) => !taken.has(u.id))
                                    .map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.fullName}
                                      </option>
                                    ))}
                                </select>
                              );
                            })
                          ) : (
                            <select
                              value={row[0] ?? ""}
                              onChange={(e) => {
                                setPrizeWinnerSelections((prev) =>
                                  prev.map((r, ridx) => (ridx === idx ? [e.target.value] : r))
                                );
                              }}
                              className="min-w-[160px] flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            >
                              <option value="">— Select winner —</option>
                              {registeredUsersSortedAlphabetical.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.fullName}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            value={prizeResults[idx] ?? ""}
                            onChange={(e) => {
                              const next = [...prizeResults];
                              next[idx] = e.target.value;
                              setPrizeResults(next);
                            }}
                            placeholder="Result (e.g. 72, -5)"
                            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder-stone-400 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 sm:w-32"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleSaveWinners}
                  disabled={isSavingWinners}
                  className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSavingWinners ? "Saving…" : "Save Winners"}
                </button>
              </div>
            )}
          </dl>
          )}

          {isAdmin && (
            <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
              <h2 className="text-sm font-semibold text-stone-900">
                Register a member
              </h2>
              <p className="mt-1 text-xs text-stone-600">
                {isUpcoming
                  ? "Add a club member to this tournament on their behalf."
                  : "Add a member retroactively to this past tournament."}
              </p>
              <div className="mt-4">
                <AdminRegisterMemberForm
                  tournamentId={tournament.id}
                  members={availableMembersToAdd}
                  teammateOptions={clubMembers}
                  isTeamTournament={allowsTeammatePreference(tournament)}
                  hasBuyIn={hasBuyIn}
                  isFull={isFull}
                  onSuccess={() => {
                    setError("");
                    loadTournament();
                  }}
                  onError={setError}
                />
              </div>
            </div>
          )}

          {isUpcoming && (
            <div className="mt-6 space-y-4">
              {tournament.isRegistered ? (
                <>
                  {allowsTeammatePreference(tournament) &&
                  tournament.registeredUsers.some((u) => u.id === session?.user?.id && u.teammateName) ? (
                    <p className="text-sm text-stone-600">
                      Teammate preference:{" "}
                      <span className="font-medium text-stone-900">
                        {
                          tournament.registeredUsers.find((u) => u.id === session?.user?.id)
                            ?.teammateName
                        }
                      </span>
                    </p>
                  ) : null}
                  {(tournament.myPaymentStatus === "unpaid") &&
                    ((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0)) > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm text-amber-900">
                        {tournament.paymentMethod === "venmo" && tournament.venmoUsername
                          ? "Send your payment via Venmo, then click \"Paid\" below. An admin will confirm payment."
                          : tournament.paymentMethod === "cash"
                          ? "Pay cash at the event, then click \"Paid\" below. An admin will confirm payment."
                          : "Complete your payment and click \"Paid\" below. An admin will confirm payment."}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {tournament.paymentMethod === "venmo" && tournament.venmoUsername && (
                          <a
                            href={`https://venmo.com/${tournament.venmoUsername.replace(/^@/, "")}?txn=pay&amount=${(tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0)}&note=${encodeURIComponent(tournament.name)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 rounded-lg bg-[#008CFF] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0074D4] transition-colors"
                          >
                            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M19.27 3c.93 1.54 1.35 3.13 1.35 5.14 0 6.41-5.48 14.73-9.93 20.86H3.14L0 4.29l7.55-.69 1.76 14.18c1.64-2.68 3.67-6.89 3.67-9.76 0-1.93-.33-3.24-.93-4.32L19.27 3z"/>
                            </svg>
                            Pay {formatCurrency((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0))} via Venmo
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={handleMarkPaid}
                          disabled={markingPaid}
                          className="rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          {markingPaid ? "…" : "I've Paid"}
                        </button>
                      </div>
                    </div>
                  )}
                  {(tournament.myPaymentStatus === "pending") && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                      <strong>Pending</strong> — Awaiting admin confirmation of your payment.
                    </p>
                  )}
                  {(tournament.myPaymentStatus === "confirmed") &&
                    ((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0)) > 0 && (
                    <p className="text-sm text-emerald-700 font-medium">
                      ✓ Paid and registered
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleUnregister}
                    disabled={registering}
                    className="rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                  >
                    {registering ? "…" : "Unregister"}
                  </button>
                </>
              ) : !session ? (
                <Link
                  href={`/signin?callbackUrl=/tournaments/${tournament.slug ?? tournament.id}`}
                  className="inline-block rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700"
                >
                  Sign In to Register
                </Link>
              ) : (
                <>
                  {((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0)) > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm text-amber-900">
                        <span className="font-medium">Buy-in: {formatCurrency((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0))}</span>
                      </p>
                      <p className="mt-1 text-sm text-amber-800">
                        {tournament.paymentMethod === "venmo" && tournament.venmoUsername
                          ? "When you click Register, you'll be taken to Venmo to send your payment. Once paid, an admin will confirm your payment."
                          : tournament.paymentMethod === "cash"
                          ? "Pay cash at the event. An admin will confirm your payment."
                          : "Complete your payment after registering. An admin will confirm your payment."}
                      </p>
                    </div>
                  )}
                  {allowsTeammatePreference(tournament) && (
                    <div className="rounded-lg border border-stone-200 bg-white p-4">
                      <label
                        htmlFor="register-teammate"
                        className="block text-sm font-medium text-stone-900"
                      >
                        Teammate preference
                      </label>
                      <p className="mt-1 text-xs text-stone-500">
                        Optional. Pick who you want to play with and admins can use it when
                        building teams.
                      </p>
                      <select
                        id="register-teammate"
                        value={teammateUserId}
                        onChange={(e) => setTeammateUserId(e.target.value)}
                        className="mt-3 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="">No preference</option>
                        {teammateOptions.map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleRegister}
                    disabled={registering || isFull}
                    className="w-full rounded-xl bg-emerald-600 px-6 py-4 text-base font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-50 sm:w-auto sm:min-w-[220px]"
                  >
                    {registering ? "…" : isFull ? "Full" : "Register"}
                  </button>
                </>
              )}
            </div>
          )}

          {error && (
            <p className="mt-4 text-sm text-red-600">{error}</p>
          )}

          {isAdmin && !isEditing && tournament.courseId ? (
            <CourseStrokeIndexEditor
              courseId={tournament.courseId}
              className="mt-8"
            />
          ) : null}

          {isAdmin && isEditing && editForm.courseId ? (
            <CourseStrokeIndexEditor
              courseId={editForm.courseId}
              className="mt-6"
            />
          ) : null}

          {isAdmin && !isEditing && tournament.individualOrTeam === "team" ? (
            <TournamentTeamsManager
              tournamentId={tournament.slug ?? tournament.id}
              teamSize={tournament.teamSize ?? 2}
              registeredUsers={tournament.registeredUsers}
              initialTeams={tournament.teams ?? []}
              onTeamsChange={(teams) =>
                setTournament((prev) => (prev ? { ...prev, teams } : prev))
              }
            />
          ) : null}

          {isAdmin && !isEditing ? (
            <TournamentFoursomesManager
              tournamentId={tournament.slug ?? tournament.id}
              registeredUsers={tournament.registeredUsers}
              initialFoursomes={tournament.foursomes ?? []}
              onFoursomesChange={(foursomes) =>
                setTournament((prev) => (prev ? { ...prev, foursomes } : prev))
              }
            />
          ) : null}

          {isAdmin && tournament.scoringFormat === FLIGHTS_SCORING_FORMAT && !isEditing ? (
            <TournamentFlightsManager
              tournamentId={tournament.slug ?? tournament.id}
              scoringFormat={tournament.scoringFormat}
              registeredUsers={tournament.registeredUsers}
              initialFlights={tournament.flights ?? []}
              onFlightsChange={(flights) =>
                setTournament((prev) => (prev ? { ...prev, flights } : prev))
              }
            />
          ) : null}

          {!tournament.scoringCompleted ? (
            <>
              {tournament.individualOrTeam === "team" ? (
                <div className="mt-8 border-t border-stone-200 pt-6">
                  <h2 className="text-sm font-semibold text-stone-900">Teams</h2>
                  <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200">
                    <table className="min-w-full divide-y divide-stone-200 text-sm">
                      <thead className="bg-stone-50">
                        <tr>
                          <th className="px-4 py-2.5 text-left font-medium text-stone-600">Team</th>
                          <th className="px-4 py-2.5 text-left font-medium text-stone-600">Players</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 bg-white">
                        {(tournament.teams ?? []).length === 0 ? (
                          <tr>
                            <td colSpan={2} className="px-4 py-3 text-stone-500">
                              Teams have not been assigned yet.
                            </td>
                          </tr>
                        ) : (
                          (tournament.teams ?? []).map((team) => (
                            <tr key={team.id}>
                              <td className="whitespace-nowrap px-4 py-3 font-medium text-stone-900">
                                {team.name}
                              </td>
                              <td className="px-4 py-3 text-stone-700">
                                {team.members.length > 0
                                  ? team.members.map((member) => member.fullName).join(", ")
                                  : "—"}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              <div className="mt-8 border-t border-stone-200 pt-6">
                <h2 className="text-sm font-semibold text-stone-900">Foursomes</h2>
                <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200">
                  <table className="min-w-full divide-y divide-stone-200 text-sm">
                    <thead className="bg-stone-50">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-medium text-stone-600">Group</th>
                        <th className="px-4 py-2.5 text-left font-medium text-stone-600">Tee time</th>
                        <th className="px-4 py-2.5 text-left font-medium text-stone-600">Starting hole</th>
                        <th className="px-4 py-2.5 text-left font-medium text-stone-600">Players</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 bg-white">
                      {(tournament.foursomes ?? []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-3 text-stone-500">
                            Foursomes have not been assigned yet.
                          </td>
                        </tr>
                      ) : (
                        (tournament.foursomes ?? []).map((foursome) => (
                          <tr key={foursome.id}>
                            <td className="whitespace-nowrap px-4 py-3 font-medium text-stone-900">
                              {foursome.name}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-stone-700">
                              {formatStartTime(foursome.startTime) ?? "—"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-stone-700">
                              {foursome.startHole}
                            </td>
                            <td className="px-4 py-3 text-stone-700">
                              {foursome.members.length > 0
                                ? foursome.members.map((member) => member.fullName).join(", ")
                                : "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}

          {(tournament.registeredUsers.length > 0 || isAdmin) && (
            <div className="mt-8 border-t border-stone-200 pt-6">
              <h2 className="text-sm font-semibold text-stone-900">
                Registered ({tournament.registeredUsers.length})
              </h2>
              <div className="mt-3 space-y-2">
                {tournament.registeredUsers.length === 0 ? (
                  <p className="text-sm text-stone-500">No one registered yet.</p>
                ) : (
                tournament.registeredUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-stone-200 px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Link
                        href={memberProfileHref(u)}
                        className="flex min-w-0 items-center gap-2 transition-colors hover:text-emerald-600"
                      >
                        <AvatarWithSash
                          imageUrl={u.imageUrl}
                          alt={u.fullName}
                          size="md"
                          fallback={u.firstName ? u.firstName[0].toUpperCase() : "?"}
                        />
                        <span className="font-medium text-stone-900 truncate">{u.fullName}</span>
                        {u.scgaOfficial && (
                          <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                            Official
                          </span>
                        )}
                      </Link>
                      {allowsTeammatePreference(tournament) && u.teammateName && (
                        <span className="truncate text-xs text-stone-500">
                          Wants to team with{" "}
                          {u.teammateSlug ? (
                            <Link
                              href={`/members/${u.teammateSlug}`}
                              className="font-medium text-stone-700 hover:text-emerald-600"
                            >
                              {u.teammateName}
                            </Link>
                          ) : (
                            <span className="font-medium text-stone-700">{u.teammateName}</span>
                          )}
                        </span>
                      )}
                      {isAdmin ? (
                        <label className="flex shrink-0 items-center gap-1.5 text-xs text-stone-600">
                          <span className="font-medium">HCP</span>
                          <input
                            type="number"
                            min={0}
                            max={54}
                            step={0.1}
                            inputMode="decimal"
                            aria-label={`${u.fullName} handicap index`}
                            className="w-16 rounded-md border border-stone-300 px-2 py-1 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:opacity-50"
                            value={handicapDrafts[u.registrationId] ?? ""}
                            disabled={savingHandicapId === u.registrationId}
                            onChange={(e) =>
                              setHandicapDrafts((prev) => ({
                                ...prev,
                                [u.registrationId]: e.target.value,
                              }))
                            }
                            onBlur={() => void handleSaveRegistrationHandicap(u.registrationId)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </label>
                      ) : u.handicapIndex != null ? (
                        <span className="shrink-0 text-xs font-medium text-stone-500">
                          HCP {u.handicapIndex}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {u.paymentStatus === "unpaid" && (
                        <>
                          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
                            Unpaid
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleConfirmPayment(u.registrationId)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                            >
                              Mark as paid
                            </button>
                          )}
                        </>
                      )}
                      {u.paymentStatus === "pending" && (
                        <>
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Pending
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleConfirmPayment(u.registrationId)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                            >
                              Confirm payment
                            </button>
                          )}
                        </>
                      )}
                      {u.paymentStatus === "confirmed" &&
                        ((tournament.greenFee ?? 0) + (tournament.prizePool ?? 0) + (tournament.clubDonation ?? 0)) > 0 && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                          Paid and registered
                        </span>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            handleAdminRemoveRegistration(u.registrationId, u.fullName)
                          }
                          disabled={removingRegistrationId === u.registrationId}
                          className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          {removingRegistrationId === u.registrationId ? "…" : "Remove"}
                        </button>
                      )}
                    </div>
                  </div>
                ))
                )}
              </div>
            </div>
          )}

          {tournament.scoringCompleted &&
          tournament.scoringFormat === FLIGHTS_SCORING_FORMAT &&
          tournament.flightLeaderboards &&
          (tournament.flightLeaderboards.net.length > 0 ||
            tournament.flightLeaderboards.gross.length > 0) ? (
            <TournamentFlightLeaderboards flightLeaderboards={tournament.flightLeaderboards} />
          ) : null}

          {tournament.scoringCompleted &&
          tournament.scoringFormat !== FLIGHTS_SCORING_FORMAT &&
          tournament.individualOrTeam === "team" &&
          tournament.teamLeaderboard &&
          (tournament.teamLeaderboard.net.length > 0 ||
            tournament.teamLeaderboard.gross.length > 0) ? (
            <TournamentTeamLeaderboard
              leaderboards={tournament.teamLeaderboard}
              scoringFormat={tournament.scoringFormat}
            />
          ) : null}

          {tournament.scoringCompleted &&
          tournament.scoringFormat !== FLIGHTS_SCORING_FORMAT &&
          tournament.individualOrTeam !== "team" &&
          tournament.leaderboard &&
          (tournament.leaderboard.net.length > 0 ||
            tournament.leaderboard.gross.length > 0) ? (
            <TournamentLeaderboard leaderboards={tournament.leaderboard} />
          ) : null}

          <div className="mt-8 border-t border-stone-200 pt-6">
            <h2 className="text-sm font-semibold text-stone-900">Comments</h2>

            <form
              onSubmit={(e) => handleSubmitComment(e)}
              className="mt-4"
            >
              <textarea
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Add a comment..."
                rows={3}
                maxLength={2000}
                className="w-full rounded-lg border border-stone-300 px-4 py-3 text-stone-900 placeholder-stone-400 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <div className="mt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmittingComment || !newComment.trim()}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSubmittingComment ? "Posting…" : "Post"}
                </button>
              </div>
            </form>

            <div className="mt-6 space-y-4">
              {comments.map((comment) => (
                <div key={comment.id} className="flex gap-3">
                  <AvatarWithSash
                    imageUrl={comment.user.imageUrl}
                    alt={comment.user.fullName}
                    size="md"
                    fallback={comment.user.firstName ? comment.user.firstName[0].toUpperCase() : "?"}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="rounded-lg bg-stone-50 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Link href={memberProfileHref(comment.user)} className="font-medium text-stone-900 hover:text-emerald-600">
                          {comment.user.fullName}
                        </Link>
                        <span className="text-xs text-stone-400">{formatCommentDate(comment.createdAt)}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-stone-700">{comment.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyingTo(replyingTo === comment.id ? null : comment.id)}
                      className="mt-1 text-xs font-medium text-emerald-600 hover:text-emerald-700"
                    >
                      {replyingTo === comment.id ? "Cancel" : "Reply"}
                    </button>

                    {replyingTo === comment.id && (
                      <form
                        onSubmit={(e) => handleSubmitComment(e, comment.id)}
                        className="mt-3 ml-4"
                      >
                        <textarea
                          value={replyContent}
                          onChange={(e) => setReplyContent(e.target.value)}
                          placeholder={`Reply to ${comment.user.fullName}...`}
                          rows={2}
                          maxLength={2000}
                          autoFocus
                          className="w-full rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-900 placeholder-stone-400 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                        <div className="mt-2 flex gap-2">
                          <button
                            type="submit"
                            disabled={isSubmittingComment || !replyContent.trim()}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {isSubmittingComment ? "…" : "Reply"}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setReplyingTo(null); setReplyContent(""); }}
                            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    {comment.replies.length > 0 && (
                      <div className="mt-3 space-y-3 border-l-2 border-stone-200 pl-4">
                        {comment.replies.map((reply) => (
                          <div key={reply.id} className="flex gap-2">
                            <AvatarWithSash
                              imageUrl={reply.user.imageUrl}
                              alt={reply.user.fullName}
                              size="sm"
                              fallback={reply.user.firstName ? reply.user.firstName[0].toUpperCase() : "?"}
                              className="h-6 w-6"
                            />
                            <div className="min-w-0 flex-1 rounded-lg bg-stone-50 px-3 py-2">
                              <div className="flex items-center gap-2">
                                <Link href={memberProfileHref(reply.user)} className="font-medium text-stone-900 hover:text-emerald-600 text-sm">
                                  {reply.user.fullName}
                                </Link>
                                <span className="text-xs text-stone-400">{formatCommentDate(reply.createdAt)}</span>
                              </div>
                              <p className="mt-0.5 whitespace-pre-wrap text-sm text-stone-700">{reply.content}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {comments.length === 0 && (
              <p className="mt-4 text-sm text-stone-500">No comments yet. Be the first to add one!</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
