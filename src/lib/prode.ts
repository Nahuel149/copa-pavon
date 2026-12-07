import { doublePointsFinalId } from "./knockout-format";
import {
  groupMap,
  groups,
  matches,
  matchMap,
  knockoutStageScoring,
  knockoutStages,
  type GroupId,
  type KnockoutFixture,
  type KnockoutStage,
} from "./matches";
import { getKnockoutScorerRole, knockoutScorerRolePoints } from "./knockout-rosters";
import { getKnockoutEditDeadline, isKnockoutFixtureEditable, isKnockoutSchedulePending } from "./knockout-deadlines";
import { isFirstLeg, needsQualifierSelection, requiresQualifier, usesSeparatedKnockoutScoring } from "./knockout-format";

export type PredictionChoice = "home" | "draw" | "away";

export type ChoicePrediction = {
  matchId: string;
  type: "choice";
  choice: PredictionChoice;
};

export type ScorePrediction = {
  matchId: string;
  type: "score";
  homeGoals: number;
  awayGoals: number;
  outcome: PredictionChoice;
};

export type Prediction = ChoicePrediction | ScorePrediction;

export type GroupPrediction = {
  groupId: GroupId;
  first: string;
  second: string;
};

export type KnockoutPrediction = {
  fixtureId: string;
  homeGoals: number;
  awayGoals: number;
  qualifiedTeam?: "home" | "away";
  goalScorer?: string;
};

export type ClanId = "river-plate" | "la-batata";

export const defaultClan: ClanId = "river-plate";

export const clans: Array<{ id: ClanId; name: string; hint: string }> = [
  {
    id: "river-plate",
    name: "River Plate",
    hint: "Clan por defecto",
  },
  {
    id: "la-batata",
    name: "La Batata",
    hint: "Seleccionar solo si jugás con ese grupo",
  },
];

export type Submission = {
  id: string;
  name: string;
  normalizedName: string;
  clan: ClanId;
  pinHash?: string;
  createdAt: string;
  updatedAt?: string;
  predictions: Prediction[];
  groupPredictions: GroupPrediction[];
  knockoutPredictions: KnockoutPrediction[];
};

export type SubmissionStore = {
  submissions: Submission[];
};

export type AppSettings = {
  submissionsOpen: boolean;
  updatedAt?: string;
};

export type MatchResult = {
  matchId: string;
  homeGoals: number;
  awayGoals: number;
  outcome: PredictionChoice;
  highlightUrl?: string;
  goalScorers?: MatchGoalScorer[];
  source?: "api" | "manual";
};

export type MatchGoalScorer = {
  team: "home" | "away";
  name: string;
  minute?: string;
};

export type GroupResult = {
  groupId: GroupId;
  first: string;
  second: string;
};

export type KnockoutResult = {
  fixtureId: string;
  homeGoals: number;
  awayGoals: number;
  qualifiedTeam?: "home" | "away";
  scorerNames?: string[];
  source?: "api" | "manual";
};

export type ManualPointAdjustment = {
  normalizedName: string;
  name?: string;
  points: number;
  reason?: string;
};

export type ResultStore = {
  matchResults: MatchResult[];
  groupResults: GroupResult[];
  knockoutFixtures: KnockoutFixture[];
  knockoutResults: KnockoutResult[];
  manualAdjustments?: ManualPointAdjustment[];
};

export type PointAuditEntry = {
  id: string;
  category: "group-match" | "group" | "knockout" | "scorer" | "underdog";
  label: string;
  prediction: string;
  official: string;
  points: number;
  verdict: "exact" | "correct" | "miss";
};

export type StandingRow = {
  submissionId: string;
  name: string;
  clan: ClanId;
  totalPoints: number;
  matchPoints: number;
  groupPoints: number;
  knockoutPoints: number;
  exactHits: number;
  winnerHits: number;
  groupHits: number;
  knockoutExactHits: number;
  knockoutWinnerHits: number;
  knockoutScorerHits: number;
  manualAdjustmentPoints: number;
  playedMatches: number;
  decidedGroups: number;
  playedKnockoutMatches: number;
  predictionMatchesPlayed: number;
  predictionWins: number;
  predictionLosses: number;
  pointAudit: PointAuditEntry[];
};

export const standingsTieBreakRules = ["Puntos totales", "Resultados exactos", "Ganados", "Nombre en orden alfabetico"] as const;

type RawPrediction = {
  matchId?: unknown;
  type?: unknown;
  choice?: unknown;
  homeGoals?: unknown;
  awayGoals?: unknown;
};

type RawGroupPrediction = {
  groupId?: unknown;
  first?: unknown;
  second?: unknown;
};

type RawKnockoutPrediction = {
  fixtureId?: unknown;
  homeGoals?: unknown;
  awayGoals?: unknown;
  qualifiedTeam?: unknown;
  goalScorer?: unknown;
};

export type RawSubmission = {
  name?: unknown;
  clan?: unknown;
  predictions?: unknown;
  groupPredictions?: unknown;
};

export type RawKnockoutSubmission = {
  name?: unknown;
  predictions?: unknown;
};

export type ValidationResult =
  | {
      ok: true;
      name: string;
      normalizedName: string;
      clan: ClanId;
      predictions: Prediction[];
      groupPredictions: GroupPrediction[];
    }
  | { ok: false; errors: string[] };

export type KnockoutValidationResult =
  | { ok: true; name: string; normalizedName: string; predictions: KnockoutPrediction[] }
  | { ok: false; errors: string[] };

export function normalizeName(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function normalizeScorerName(value: string) {
  return normalizeName(value)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b\d{1,3}(?:\s*\+\s*\d{1,2})?\b/g, " ")
    .replace(/\bog\b|\bpen\b|\bp\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseScorerNames(value: unknown) {
  if (typeof value !== "string") return [];
  const raw = value.trim();
  if (!raw || raw.toLowerCase() === "null") return [];

  return raw
    .replace(/[{}"“”]/g, "")
    .split(",")
    .map((item) =>
      item
        .replace(/\d{1,3}(?:'?\+\d{1,2})?'/g, "")
        .replace(/\((?:OG|P|Pen)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

export function parseScorerEvents(value: unknown, team: "home" | "away"): MatchGoalScorer[] {
  if (typeof value !== "string") return [];
  const raw = value.trim();
  if (!raw || raw.toLowerCase() === "null") return [];

  return raw
    .replace(/[{}"\u201c\u201d]/g, "")
    .split(",")
    .map((item) => {
      const minuteMatch = item.match(/(\d{1,3}(?:'?\+\d{1,2})?')/);
      const name = item
        .replace(/\d{1,3}(?:'?\+\d{1,2})?'/g, "")
        .replace(/\((?:OG|P|Pen)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      return {
        team,
        name,
        ...(minuteMatch?.[1] ? { minute: minuteMatch[1] } : {}),
      };
    })
    .filter((item) => item.name);
}

function levenshteinDistance(a: string, b: string) {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  const current = Array.from({ length: b.length + 1 }, () => 0);

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + substitutionCost);
    }
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }

  return previous[b.length];
}

function scorerNameMatches(prediction: string | undefined, officialScorers: string[] | undefined) {
  const predicted = normalizeScorerName(prediction ?? "");
  if (predicted.length < 3 || !officialScorers?.length) return false;

  const predictedTokens = predicted.split(" ").filter(Boolean);
  const predictedLast = predictedTokens.at(-1) ?? predicted;
  const predictedFirst = predictedTokens[0] ?? "";

  return officialScorers.some((official) => {
    const normalizedOfficial = normalizeScorerName(official);
    if (!normalizedOfficial) return false;
    if (normalizedOfficial.includes(predicted) || predicted.includes(normalizedOfficial)) return true;

    const officialTokens = normalizedOfficial.split(" ").filter(Boolean);
    const officialLast = officialTokens.at(-1) ?? normalizedOfficial;
    const officialFirst = officialTokens[0] ?? "";

    const lastNameDistance = levenshteinDistance(predictedLast, officialLast);
    const firstNameCompatible =
      predictedTokens.length === 1 ||
      !predictedFirst ||
      !officialFirst ||
      predictedFirst[0] === officialFirst[0] ||
      levenshteinDistance(predictedFirst, officialFirst) <= 2;
    if (lastNameDistance <= 2 && firstNameCompatible) return true;

    const fullDistance = levenshteinDistance(predicted, normalizedOfficial);
    return fullDistance <= Math.max(2, Math.floor(Math.max(predicted.length, normalizedOfficial.length) * 0.25));
  });
}

function knockoutScorerBonusMatches(prediction: KnockoutPrediction, result: KnockoutResult) {
  if (!normalizeScorerName(prediction.goalScorer ?? "")) {
    return result.homeGoals === 0 && result.awayGoals === 0 && !result.scorerNames?.length;
  }

  return scorerNameMatches(prediction.goalScorer, result.scorerNames);
}

function knockoutScorerBonusPoints(prediction: KnockoutPrediction, result: KnockoutResult, fixture?: KnockoutFixture) {
  if (fixture && usesSeparatedKnockoutScoring(fixture)) {
    return normalizeScorerName(prediction.goalScorer ?? "") && scorerNameMatches(prediction.goalScorer, result.scorerNames)
      ? knockoutStageScoring[fixture.stage].bonusMultiplier : 0;
  }
  if (!knockoutScorerBonusMatches(prediction, result)) return 0;
  const multiplier = fixture ? knockoutStageScoring[fixture.stage].bonusMultiplier : 1;
  if (!normalizeScorerName(prediction.goalScorer ?? "")) return multiplier;
  if (!fixture || !underdogBonusStages.has(fixture.stage)) return multiplier;

  const role = getKnockoutScorerRole(fixture.home, fixture.away, prediction.goalScorer ?? "");
  return (role ? knockoutScorerRolePoints[role] : 1) * multiplier;
}

export function getOutcome(homeGoals: number, awayGoals: number): PredictionChoice {
  if (homeGoals > awayGoals) return "home";
  if (awayGoals > homeGoals) return "away";
  return "draw";
}

function getKnockoutQualifiedTeam(homeGoals: number, awayGoals: number, qualifiedTeam?: "home" | "away") {
  if (homeGoals > awayGoals) return "home";
  if (awayGoals > homeGoals) return "away";
  return qualifiedTeam;
}

const underdogBonusStages = new Set<KnockoutStage>(["QF", "SF", "THIRD", "FINAL"]);

export function getKnockoutQualifierVoteCounts(fixture: KnockoutFixture | undefined, submissions: Submission[]) {
  const votes = { home: 0, away: 0 };
  if (!fixture || isFirstLeg(fixture)) return votes;

  for (const submission of submissions) {
    const prediction = submission.knockoutPredictions?.find((item) => item.fixtureId === fixture.id);
    if (!prediction) continue;
    const qualified = usesSeparatedKnockoutScoring(fixture)
      ? prediction.qualifiedTeam
      : getKnockoutQualifiedTeam(prediction.homeGoals, prediction.awayGoals, prediction.qualifiedTeam);
    if (qualified === "home" || qualified === "away") votes[qualified] += 1;
  }

  return votes;
}

export function getKnockoutUnderdogBonus(
  prediction: KnockoutPrediction | undefined,
  result: KnockoutResult | undefined,
  fixture: KnockoutFixture | undefined,
  submissions: Submission[],
) {
  if (!prediction || !result || !fixture || !underdogBonusStages.has(fixture.stage)) return 0;
  if (usesSeparatedKnockoutScoring(fixture)) {
    if (!requiresQualifier(fixture) || !prediction.qualifiedTeam || prediction.qualifiedTeam !== result.qualifiedTeam) return 0;
    const votes = getKnockoutQualifierVoteCounts(fixture, submissions);
    return votes[prediction.qualifiedTeam] > 0 && votes[prediction.qualifiedTeam] <= 7 ? (fixture.id === doublePointsFinalId ? 4 : 2) : 0;
  }

  const predictionQualified = getKnockoutQualifiedTeam(prediction.homeGoals, prediction.awayGoals, prediction.qualifiedTeam);
  const resultQualified = getKnockoutQualifiedTeam(result.homeGoals, result.awayGoals, result.qualifiedTeam);
  if (!predictionQualified || !resultQualified || predictionQualified !== resultQualified) return 0;

  const votes = getKnockoutQualifierVoteCounts(fixture, submissions);
  return votes[predictionQualified] > 0 && votes[predictionQualified] <= 7
    ? 3 * knockoutStageScoring[fixture.stage].bonusMultiplier
    : 0;
}

function knockoutWrongPenaltyExactPoints(stage: KnockoutStage = "R32") {
  return knockoutStageScoring[stage].winner;
}

export function scoreKnockoutPredictionForFixture(
  prediction: KnockoutPrediction | undefined,
  result: KnockoutResult | undefined,
  fixture: KnockoutFixture | undefined,
  options: { underdogBonus?: number } = {},
) {
  if (!result) {
    return { basePoints: 0, qualifierPoints: 0, scorerPoints: 0, underdogPoints: 0, totalPoints: 0, verdict: "pending" as const };
  }
  if (!prediction) {
    return { basePoints: 0, qualifierPoints: 0, scorerPoints: 0, underdogPoints: 0, totalPoints: 0, verdict: "miss" as const };
  }

  const scoring = fixture ? knockoutStageScoring[fixture.stage] : knockoutStageScoring.R16;
  if (fixture && usesSeparatedKnockoutScoring(fixture)) {
    const exact = prediction.homeGoals === result.homeGoals && prediction.awayGoals === result.awayGoals;
    const sameOutcome = getOutcome(prediction.homeGoals, prediction.awayGoals) === getOutcome(result.homeGoals, result.awayGoals);
    const multiplier = fixture.id === doublePointsFinalId ? 2 : 1;
    const basePoints = (exact ? scoring.exact : sameOutcome ? scoring.winner : 0) * multiplier;
    const qualifierPoints = requiresQualifier(fixture) && prediction.qualifiedTeam && prediction.qualifiedTeam === result.qualifiedTeam ? multiplier : 0;
    const scorerPoints = knockoutScorerBonusPoints(prediction, result, fixture) * multiplier;
    const underdogPoints = qualifierPoints ? Math.min(2 * multiplier, Math.max(0, options.underdogBonus ?? 0)) : 0;
    const totalPoints = basePoints + qualifierPoints + scorerPoints + underdogPoints;
    return { basePoints, qualifierPoints, scorerPoints, underdogPoints, totalPoints,
      verdict: exact ? "exact" as const : totalPoints > 0 ? "partial" as const : "miss" as const };
  }

  const predictionQualified = getKnockoutQualifiedTeam(prediction.homeGoals, prediction.awayGoals, prediction.qualifiedTeam);
  const resultQualified = getKnockoutQualifiedTeam(result.homeGoals, result.awayGoals, result.qualifiedTeam);
  const exactScore = prediction.homeGoals === result.homeGoals && prediction.awayGoals === result.awayGoals;
  const exactDrawWrongQualifier =
    exactScore &&
    result.homeGoals === result.awayGoals &&
    Boolean(resultQualified) &&
    Boolean(predictionQualified) &&
    predictionQualified !== resultQualified;
  let basePoints = 0;
  let verdict: "exact" | "partial" | "miss" = "miss";
  if (exactDrawWrongQualifier) {
    basePoints = knockoutWrongPenaltyExactPoints(fixture?.stage);
    verdict = "partial";
  } else if (exactScore) {
    basePoints = scoring.exact;
    verdict = "exact";
  } else if (predictionQualified && resultQualified && predictionQualified === resultQualified) {
    basePoints = scoring.winner;
    verdict = "partial";
  }

  const scorerPoints = knockoutScorerBonusPoints(prediction, result, fixture);
  const underdogPoints = options.underdogBonus ?? 0;
  if (verdict === "miss" && scorerPoints + underdogPoints > 0) verdict = "partial";
  return { basePoints, qualifierPoints: 0, scorerPoints, underdogPoints, totalPoints: basePoints + scorerPoints + underdogPoints, verdict };
}

export function choiceLabel(choice: PredictionChoice, home: string, away: string) {
  if (choice === "home") return home;
  if (choice === "away") return away;
  return "Empate";
}

export function parseClan(value: unknown): ClanId {
  return clans.some((clan) => clan.id === value) ? (value as ClanId) : defaultClan;
}

export function clanLabel(clanId: ClanId) {
  return clans.find((clan) => clan.id === clanId)?.name ?? "River Plate";
}

function parseGoal(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value);
  return null;
}

function isSafeHttpUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function parseMatchGoalScorers(value: unknown): MatchGoalScorer[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      if (!raw || typeof raw !== "object") return null;
      const item = raw as Partial<MatchGoalScorer>;
      const team = item.team === "home" || item.team === "away" ? item.team : null;
      const name = typeof item.name === "string" ? item.name.trim().replace(/\s+/g, " ") : "";
      const minute = typeof item.minute === "string" ? item.minute.trim().replace(/\s+/g, "") : "";
      if (!team || name.length < 2) return null;
      return {
        team,
        name,
        ...(minute ? { minute } : {}),
      };
    })
    .filter((item): item is MatchGoalScorer => Boolean(item))
    .slice(0, 30);
}

function isGroupId(value: unknown): value is GroupId {
  return typeof value === "string" && groupMap.has(value as GroupId);
}

function isKnockoutStage(value: unknown): value is KnockoutStage {
  return typeof value === "string" && knockoutStages.includes(value as KnockoutStage);
}

function parseTeam(groupId: GroupId, value: unknown) {
  if (typeof value !== "string") return "";
  const group = groupMap.get(groupId);
  return group?.teams.includes(value) ? value : "";
}

export function validateSubmission(
  payload: RawSubmission,
  options: { excludedMatchIds?: Iterable<string> } = {},
): ValidationResult {
  const errors: string[] = [];
  const name = typeof payload.name === "string" ? payload.name.trim().replace(/\s+/g, " ") : "";
  const normalizedName = normalizeName(name);
  const clan = parseClan(payload.clan);
  const excludedMatchIds = new Set(options.excludedMatchIds ?? []);

  if (name.length < 2) errors.push("Ingresá un nombre de al menos 2 caracteres.");
  if (name.length > 80) errors.push("El nombre no puede superar 80 caracteres.");

  if (!Array.isArray(payload.predictions)) {
    return { ok: false, errors: [...errors, "Faltan los pronósticos de partidos."] };
  }

  if (!Array.isArray(payload.groupPredictions)) {
    return { ok: false, errors: [...errors, "Faltan los pronósticos de grupos."] };
  }

  const rawByMatch = new Map<string, RawPrediction>();
  for (const item of payload.predictions as RawPrediction[]) {
    if (!item || typeof item !== "object" || typeof item.matchId !== "string") {
      errors.push("Hay un pronóstico de partido con formato inválido.");
      continue;
    }
    if (rawByMatch.has(item.matchId)) {
      errors.push(`El partido ${item.matchId} está repetido.`);
      continue;
    }
    rawByMatch.set(item.matchId, item);
  }

  const predictions: Prediction[] = [];
  for (const match of matches) {
    if (excludedMatchIds.has(match.id)) continue;

    const raw = rawByMatch.get(match.id);
    if (!raw) {
      errors.push(`Falta ${match.home} vs. ${match.away}.`);
      continue;
    }

    if (match.exactScore) {
      const homeGoals = parseGoal(raw.homeGoals);
      const awayGoals = parseGoal(raw.awayGoals);
      if (homeGoals === null || awayGoals === null) {
        errors.push(`Cargá el marcador exacto de ${match.home} vs. ${match.away}.`);
        continue;
      }
      if (homeGoals < 0 || awayGoals < 0 || homeGoals > 30 || awayGoals > 30) {
        errors.push(`El resultado de ${match.home} vs. ${match.away} tiene que estar entre 0 y 30.`);
        continue;
      }

      predictions.push({
        matchId: match.id,
        type: "score",
        homeGoals,
        awayGoals,
        outcome: getOutcome(homeGoals, awayGoals),
      });
      continue;
    }

    if (raw.choice !== "home" && raw.choice !== "draw" && raw.choice !== "away") {
      errors.push(`Elegí ganador, empate o perdedor para ${match.home} vs. ${match.away}.`);
      continue;
    }

    predictions.push({
      matchId: match.id,
      type: "choice",
      choice: raw.choice,
    });
  }

  for (const matchId of rawByMatch.keys()) {
    if (!matchMap.has(matchId)) errors.push(`El partido ${matchId} no existe.`);
  }

  const rawGroups = new Map<GroupId, RawGroupPrediction>();
  for (const item of payload.groupPredictions as RawGroupPrediction[]) {
    if (!item || typeof item !== "object" || !isGroupId(item.groupId)) {
      errors.push("Hay un pronóstico de grupo con formato inválido.");
      continue;
    }
    if (rawGroups.has(item.groupId)) {
      errors.push(`El grupo ${item.groupId} está repetido.`);
      continue;
    }
    rawGroups.set(item.groupId, item);
  }

  const groupPredictions: GroupPrediction[] = [];
  for (const group of groups) {
    const raw = rawGroups.get(group.id);
    if (!raw) {
      errors.push(`Falta el top 2 del Grupo ${group.id}.`);
      continue;
    }

    const first = parseTeam(group.id, raw.first);
    const second = parseTeam(group.id, raw.second);
    if (!first || !second) {
      errors.push(`Elegí 1º y 2º del Grupo ${group.id}.`);
      continue;
    }
    if (first === second) {
      errors.push(`El Grupo ${group.id} necesita dos equipos distintos.`);
      continue;
    }

    groupPredictions.push({ groupId: group.id, first, second });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, name, normalizedName, clan, predictions, groupPredictions };
}

export function validateKnockoutSubmission(
  payload: RawKnockoutSubmission,
  fixtures: KnockoutFixture[],
  options: { excludedFixtureIds?: Iterable<string> } = {},
): KnockoutValidationResult {
  const errors: string[] = [];
  const name = typeof payload.name === "string" ? payload.name.trim().replace(/\s+/g, " ") : "";
  const normalizedName = normalizeName(name);
  const excludedFixtureIds = new Set(options.excludedFixtureIds ?? []);
  const requiredFixtures = fixtures.filter((fixture) => !excludedFixtureIds.has(fixture.id));

  if (name.length < 2) errors.push("Ingresá un nombre de al menos 2 caracteres.");
  if (fixtures.length === 0) errors.push("Todavía no hay cruces eliminatorios cargados.");
  if (!Array.isArray(payload.predictions)) {
    return { ok: false, errors: [...errors, "Faltan los pronósticos de eliminatorias."] };
  }

  const rawByFixture = new Map<string, RawKnockoutPrediction>();
  for (const item of payload.predictions as RawKnockoutPrediction[]) {
    if (!item || typeof item !== "object" || typeof item.fixtureId !== "string") {
      errors.push("Hay un pronóstico de eliminatoria con formato inválido.");
      continue;
    }
    if (rawByFixture.has(item.fixtureId)) {
      errors.push(`El cruce ${item.fixtureId} está repetido.`);
      continue;
    }
    rawByFixture.set(item.fixtureId, item);
  }

  const predictions: KnockoutPrediction[] = [];
  for (const fixture of requiredFixtures) {
    const raw = rawByFixture.get(fixture.id);
    if (!raw) {
      errors.push(`Falta ${fixture.home} vs. ${fixture.away}.`);
      continue;
    }
    const homeGoals = parseGoal(raw.homeGoals);
    const awayGoals = parseGoal(raw.awayGoals);
    if (homeGoals === null || awayGoals === null) {
      errors.push(`Cargá el marcador exacto de ${fixture.home} vs. ${fixture.away}.`);
      continue;
    }
    if (homeGoals < 0 || awayGoals < 0 || homeGoals > 30 || awayGoals > 30) {
      errors.push(`El resultado de ${fixture.home} vs. ${fixture.away} tiene que estar entre 0 y 30.`);
      continue;
    }
    const qualifiedTeam = raw.qualifiedTeam === "home" || raw.qualifiedTeam === "away" ? raw.qualifiedTeam : undefined;
    if (needsQualifierSelection(fixture, homeGoals, awayGoals) && !qualifiedTeam) {
      errors.push(usesSeparatedKnockoutScoring(fixture) ? `Elegí el equipo que clasifica en ${fixture.home} vs. ${fixture.away}.` : `Elegí quien clasifica por penales en ${fixture.home} vs. ${fixture.away}.`);
      continue;
    }
    const goalScorer = typeof raw.goalScorer === "string" ? raw.goalScorer.trim().replace(/\s+/g, " ") : "";
    predictions.push({
      fixtureId: fixture.id,
      homeGoals,
      awayGoals,
      ...(!isFirstLeg(fixture) && qualifiedTeam ? { qualifiedTeam } : {}),
      ...(goalScorer ? { goalScorer } : {}),
    });
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, name, normalizedName, predictions };
}

export function validateResultStore(payload: unknown): ResultStore {
  const source = payload && typeof payload === "object" ? (payload as Partial<ResultStore>) : {};
  const matchResults: MatchResult[] = [];
  const groupResults: GroupResult[] = [];
  const knockoutFixtures: KnockoutFixture[] = [];
  const knockoutResults: KnockoutResult[] = [];
  const manualAdjustments: ManualPointAdjustment[] = [];

  for (const raw of Array.isArray(source.matchResults) ? source.matchResults : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<MatchResult>;
    if (typeof item.matchId !== "string" || !matchMap.has(item.matchId)) continue;
    const homeGoals = parseGoal(item.homeGoals);
    const awayGoals = parseGoal(item.awayGoals);
    if (homeGoals === null || awayGoals === null || homeGoals < 0 || awayGoals < 0 || homeGoals > 30 || awayGoals > 30) {
      continue;
    }
    const goalScorers = parseMatchGoalScorers(item.goalScorers);
    matchResults.push({
      matchId: item.matchId,
      homeGoals,
      awayGoals,
      outcome: getOutcome(homeGoals, awayGoals),
      ...(typeof item.highlightUrl === "string" && isSafeHttpUrl(item.highlightUrl) ? { highlightUrl: item.highlightUrl.trim() } : {}),
      ...(goalScorers.length > 0 ? { goalScorers } : {}),
      ...(item.source === "manual" || item.source === "api" ? { source: item.source } : {}),
    });
  }

  const seenGroups = new Set<GroupId>();
  for (const raw of Array.isArray(source.groupResults) ? source.groupResults : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<GroupResult>;
    if (!isGroupId(item.groupId) || seenGroups.has(item.groupId)) continue;
    const first = parseTeam(item.groupId, item.first);
    const second = parseTeam(item.groupId, item.second);
    if (!first || !second || first === second) continue;
    seenGroups.add(item.groupId);
    groupResults.push({ groupId: item.groupId, first, second });
  }

  const fixtureById = new Map<string, KnockoutFixture>();
  for (const raw of Array.isArray(source.knockoutFixtures) ? source.knockoutFixtures : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<KnockoutFixture>;
    if (typeof item.id !== "string" || !item.id.trim() || fixtureById.has(item.id)) continue;
    if (!isKnockoutStage(item.stage)) continue;
    if (typeof item.home !== "string" || typeof item.away !== "string") continue;
    const home = item.home.trim().replace(/\s+/g, " ");
    const away = item.away.trim().replace(/\s+/g, " ");
    if (home.length < 2 || away.length < 2 || home === away) continue;
    const fixture: KnockoutFixture = {
      id: item.id,
      order: Number.isInteger(item.order) && Number(item.order) > 0 ? Number(item.order) : knockoutFixtures.length + 1,
      stage: item.stage,
      home,
      away,
      ...(item.schedulePending === true ? { schedulePending: true } : {}),
      ...(typeof item.scheduledDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.scheduledDate) ? { scheduledDate: item.scheduledDate } : {}),
      ...(typeof item.kickoffAt === "string" && !Number.isNaN(new Date(item.kickoffAt).getTime()) ? { kickoffAt: item.kickoffAt } : {}),
    };
    fixtureById.set(fixture.id, fixture);
    knockoutFixtures.push(fixture);
  }

  for (const raw of Array.isArray(source.knockoutResults) ? source.knockoutResults : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<KnockoutResult>;
    if (typeof item.fixtureId !== "string" || !fixtureById.has(item.fixtureId)) continue;
    const homeGoals = parseGoal(item.homeGoals);
    const awayGoals = parseGoal(item.awayGoals);
    if (homeGoals === null || awayGoals === null || homeGoals < 0 || awayGoals < 0 || homeGoals > 30 || awayGoals > 30) {
      continue;
    }
    const qualifiedTeam = item.qualifiedTeam === "home" || item.qualifiedTeam === "away" ? item.qualifiedTeam : undefined;
    const fixture = fixtureById.get(item.fixtureId)!;
    if (needsQualifierSelection(fixture, homeGoals, awayGoals) && !qualifiedTeam) continue;
    const scorerNames = Array.isArray(item.scorerNames)
      ? item.scorerNames.filter((scorer): scorer is string => typeof scorer === "string" && scorer.trim().length > 0)
      : parseScorerNames((item as Partial<KnockoutResult> & { scorers?: unknown }).scorers);
    knockoutResults.push({
      fixtureId: item.fixtureId,
      homeGoals,
      awayGoals,
      ...(!isFirstLeg(fixture) && qualifiedTeam ? { qualifiedTeam } : {}),
      ...(scorerNames.length > 0 ? { scorerNames } : {}),
      ...(item.source === "manual" || item.source === "api" ? { source: item.source } : {}),
    });
  }

  for (const raw of Array.isArray(source.manualAdjustments) ? source.manualAdjustments : []) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<ManualPointAdjustment>;
    const normalizedName =
      typeof item.normalizedName === "string" ? normalizeName(item.normalizedName) : typeof item.name === "string" ? normalizeName(item.name) : "";
    const points = typeof item.points === "number" && Number.isFinite(item.points) ? Math.trunc(item.points) : null;
    if (!normalizedName || points === null || points === 0) continue;
    manualAdjustments.push({
      normalizedName,
      points,
      ...(typeof item.name === "string" && item.name.trim() ? { name: item.name.trim().replace(/\s+/g, " ") } : {}),
      ...(typeof item.reason === "string" && item.reason.trim() ? { reason: item.reason.trim().replace(/\s+/g, " ") } : {}),
    });
  }

  return { matchResults, groupResults, knockoutFixtures, knockoutResults, manualAdjustments };
}

export function countCompletePredictions(
  predictions: Record<string, unknown>,
  options: { excludedMatchIds?: Iterable<string> } = {},
) {
  const excludedMatchIds = new Set(options.excludedMatchIds ?? []);
  return matches.reduce((total, match) => {
    if (excludedMatchIds.has(match.id)) return total;
    const value = predictions[match.id];
    if (!value || typeof value !== "object") return total;
    if (match.exactScore) {
      const exact = value as { homeGoals?: string; awayGoals?: string };
      return exact.homeGoals !== "" && exact.awayGoals !== "" ? total + 1 : total;
    }
    const choice = (value as { choice?: string }).choice;
    return choice === "home" || choice === "draw" || choice === "away" ? total + 1 : total;
  }, 0);
}

export function countCompleteGroupPredictions(groupPredictions: Record<string, { first: string; second: string }>) {
  return groups.reduce((total, group) => {
    const value = groupPredictions[group.id];
    return value?.first && value?.second && value.first !== value.second ? total + 1 : total;
  }, 0);
}

export function countCompleteKnockoutPredictions(
  predictions: Record<string, { homeGoals: string; awayGoals: string; qualifiedTeam?: string }>,
  fixtures: KnockoutFixture[],
) {
  return fixtures.reduce((total, fixture) => {
    const value = predictions[fixture.id];
    if (!value || value.homeGoals === "" || value.awayGoals === "") return total;
    if (needsQualifierSelection(fixture, value.homeGoals, value.awayGoals) && value.qualifiedTeam !== "home" && value.qualifiedTeam !== "away") return total;
    return total + 1;
  }, 0);
}

function hasValidKnockoutPrediction(prediction: KnockoutPrediction | undefined, fixture: KnockoutFixture) {
  if (!prediction) return false;
  if (!Number.isFinite(prediction.homeGoals) || !Number.isFinite(prediction.awayGoals)) return false;
  if (needsQualifierSelection(fixture, prediction.homeGoals, prediction.awayGoals) && prediction.qualifiedTeam !== "home" && prediction.qualifiedTeam !== "away") return false;
  return true;
}

export function countMissedClosedKnockoutPredictions(submission: Submission, results: ResultStore, now = new Date()) {
  const predictionByFixture = new Map((submission.knockoutPredictions ?? []).map((prediction) => [prediction.fixtureId, prediction]));
  return results.knockoutFixtures.reduce((total, fixture) => {
    if (isKnockoutSchedulePending(fixture) || isKnockoutFixtureEditable(fixture, now, results.knockoutFixtures)) return total;
    // Late entrants were never able to predict matches that had already closed.
    const registeredAt = new Date(submission.createdAt).getTime();
    const closedAt = new Date(getKnockoutEditDeadline(fixture, results.knockoutFixtures)).getTime();
    if (Number.isFinite(registeredAt) && registeredAt >= closedAt) return total;
    return hasValidKnockoutPrediction(predictionByFixture.get(fixture.id), fixture) ? total : total + 1;
  }, 0);
}

const knockoutEliminationExemptions = new Set([
  "maxi",
  "andress",
  "fer",
  "gordo trolo de saenz pena",
  "miguel (entrerriano, no simocanian)",
  "zino",
]);

export function isEliminatedFromKnockoutTable(submission: Submission, results: ResultStore, now = new Date()) {
  if (knockoutEliminationExemptions.has(submission.normalizedName)) return false;
  return countMissedClosedKnockoutPredictions(submission, results, now) >= 2;
}

export function serializePrediction(prediction: Prediction) {
  const match = matchMap.get(prediction.matchId);
  if (!match) return "";
  if (prediction.type === "score") {
    return `${prediction.homeGoals}-${prediction.awayGoals}`;
  }
  return choiceLabel(prediction.choice, match.home, match.away);
}

export function serializeKnockoutPrediction(prediction: KnockoutPrediction) {
  const qualifiedLabel =
    prediction.qualifiedTeam
      ? ` · clasifica ${prediction.qualifiedTeam === "home" ? "local" : "visitante"}`
      : "";
  return `${prediction.homeGoals}-${prediction.awayGoals}${qualifiedLabel}${prediction.goalScorer ? ` · ${prediction.goalScorer}` : ""}`;
}

type GroupTableRow = {
  team: string;
  points: number;
  goalDifference: number;
  goalsFor: number;
  originalOrder: number;
};

export function getAutomaticGroupResults(matchResults: MatchResult[]) {
  const resultByMatch = new Map(matchResults.map((result) => [result.matchId, result]));
  const automaticResults: GroupResult[] = [];

  for (const group of groups) {
    const groupMatches = matches.filter((match) => match.groupId === group.id);
    if (groupMatches.length === 0 || groupMatches.some((match) => !resultByMatch.has(match.id))) continue;

    const table = new Map<string, GroupTableRow>(
      group.teams.map((team, index) => [
        team,
        { team, points: 0, goalDifference: 0, goalsFor: 0, originalOrder: index },
      ]),
    );

    for (const match of groupMatches) {
      const result = resultByMatch.get(match.id);
      if (!result) continue;
      const home = table.get(match.home);
      const away = table.get(match.away);
      if (!home || !away) continue;

      home.goalsFor += result.homeGoals;
      away.goalsFor += result.awayGoals;
      home.goalDifference += result.homeGoals - result.awayGoals;
      away.goalDifference += result.awayGoals - result.homeGoals;

      if (result.homeGoals > result.awayGoals) {
        home.points += 3;
      } else if (result.awayGoals > result.homeGoals) {
        away.points += 3;
      } else {
        home.points += 1;
        away.points += 1;
      }
    }

    const [first, second] = [...table.values()].sort(
      (a, b) =>
        b.points - a.points ||
        b.goalDifference - a.goalDifference ||
        b.goalsFor - a.goalsFor ||
        a.originalOrder - b.originalOrder,
    );

    if (first && second) {
      automaticResults.push({ groupId: group.id, first: first.team, second: second.team });
    }
  }

  return automaticResults;
}

export function getEffectiveGroupResults(results: ResultStore) {
  const manualByGroup = new Map(results.groupResults.map((result) => [result.groupId, result]));
  const automatic = getAutomaticGroupResults(results.matchResults).filter((result) => !manualByGroup.has(result.groupId));
  return [...results.groupResults, ...automatic];
}

export function scoreSubmission(submission: Submission, results: ResultStore, allSubmissions: Submission[] = []): StandingRow {
  const resultByMatch = new Map(results.matchResults.map((result) => [result.matchId, result]));
  const effectiveGroupResults = getEffectiveGroupResults(results);
  const resultByGroup = new Map(effectiveGroupResults.map((result) => [result.groupId, result]));
  const knockoutResultByFixture = new Map(results.knockoutResults.map((result) => [result.fixtureId, result]));
  const knockoutFixtureById = new Map(results.knockoutFixtures.map((fixture) => [fixture.id, fixture]));
  let matchPoints = 0;
  let groupPoints = 0;
  let knockoutPoints = 0;
  let exactHits = 0;
  let winnerHits = 0;
  let groupHits = 0;
  let knockoutExactHits = 0;
  let knockoutWinnerHits = 0;
  let knockoutScorerHits = 0;
  let playedMatchPredictions = 0;
  let playedKnockoutPredictions = 0;
  const pointAudit: PointAuditEntry[] = [];
  const manualAdjustmentPoints = (results.manualAdjustments ?? [])
    .filter((adjustment) => adjustment.normalizedName === submission.normalizedName)
    .reduce((total, adjustment) => total + adjustment.points, 0);

  for (const prediction of submission.predictions) {
    const result = resultByMatch.get(prediction.matchId);
    if (!result) continue;
    playedMatchPredictions += 1;
    const match = matchMap.get(prediction.matchId);
    const predictionLabel =
      prediction.type === "score"
        ? `${prediction.homeGoals}-${prediction.awayGoals}`
        : choiceLabel(prediction.choice, match?.home ?? "Local", match?.away ?? "Visitante");
    let points = 0;
    let verdict: PointAuditEntry["verdict"] = "miss";

    if (
      prediction.type === "score" &&
      prediction.homeGoals === result.homeGoals &&
      prediction.awayGoals === result.awayGoals
    ) {
      points = 2;
      verdict = "exact";
      exactHits += 1;
    } else {
      const predictedOutcome = prediction.type === "score" ? prediction.outcome : prediction.choice;
      if (predictedOutcome === result.outcome) {
        points = 1;
        verdict = "correct";
        winnerHits += 1;
      }
    }
    matchPoints += points;
    pointAudit.push({
      id: prediction.matchId,
      category: "group-match",
      label: match ? `#${match.order} ${match.home} vs. ${match.away}` : prediction.matchId,
      prediction: predictionLabel,
      official: `${result.homeGoals}-${result.awayGoals}`,
      points,
      verdict,
    });
  }

  for (const prediction of submission.groupPredictions ?? []) {
    const result = resultByGroup.get(prediction.groupId);
    if (!result) continue;
    const predicted = new Set([prediction.first, prediction.second]);
    let points = 0;
    if (predicted.has(result.first) && predicted.has(result.second)) {
      points = 3;
      groupHits += 1;
    }
    groupPoints += points;
    pointAudit.push({
      id: `group-${prediction.groupId}`,
      category: "group",
      label: `Grupo ${prediction.groupId}`,
      prediction: `${prediction.first} / ${prediction.second}`,
      official: `${result.first} / ${result.second}`,
      points,
      verdict: points > 0 ? "correct" : "miss",
    });
  }

  for (const prediction of submission.knockoutPredictions ?? []) {
    const result = knockoutResultByFixture.get(prediction.fixtureId);
    const fixture = knockoutFixtureById.get(prediction.fixtureId);
    if (!result) continue;
    playedKnockoutPredictions += 1;
    const predictionQualified = fixture && usesSeparatedKnockoutScoring(fixture)
      ? prediction.qualifiedTeam : getKnockoutQualifiedTeam(prediction.homeGoals, prediction.awayGoals, prediction.qualifiedTeam);
    const resultQualified = fixture && usesSeparatedKnockoutScoring(fixture)
      ? result.qualifiedTeam : getKnockoutQualifiedTeam(result.homeGoals, result.awayGoals, result.qualifiedTeam);
    const scored = scoreKnockoutPredictionForFixture(prediction, result, fixture);
    const basePoints = scored.basePoints;
    const exactScore = prediction.homeGoals === result.homeGoals && prediction.awayGoals === result.awayGoals;
    const baseVerdict: PointAuditEntry["verdict"] = scored.verdict === "exact" ? "exact" : basePoints > 0 ? "correct" : "miss";
    if (exactScore) knockoutExactHits += 1;
    else if (basePoints > 0) knockoutWinnerHits += 1;
    knockoutPoints += basePoints;
    pointAudit.push({
      id: prediction.fixtureId,
      category: "knockout",
      label: fixture ? `${fixture.home} vs. ${fixture.away}` : prediction.fixtureId,
      prediction: `${prediction.homeGoals}-${prediction.awayGoals}${
        predictionQualified && fixture && !usesSeparatedKnockoutScoring(fixture) && prediction.homeGoals === prediction.awayGoals
          ? `, clasifica ${predictionQualified === "home" ? fixture.home : fixture.away}`
          : ""
      }`,
      official: `${result.homeGoals}-${result.awayGoals}${
        resultQualified && fixture && !usesSeparatedKnockoutScoring(fixture) && result.homeGoals === result.awayGoals
          ? `, clasificó ${resultQualified === "home" ? fixture.home : fixture.away}`
          : ""
      }`,
      points: basePoints,
      verdict: baseVerdict,
    });

    if (fixture && usesSeparatedKnockoutScoring(fixture) && requiresQualifier(fixture)) {
      knockoutPoints += scored.qualifierPoints;
      pointAudit.push({
        id: `${prediction.fixtureId}-qualifier`, category: "knockout",
        label: `Clasificado: ${fixture.home} vs. ${fixture.away}`,
        prediction: prediction.qualifiedTeam ? (prediction.qualifiedTeam === "home" ? fixture.home : fixture.away) : "Sin clasificado",
        official: result.qualifiedTeam ? (result.qualifiedTeam === "home" ? fixture.home : fixture.away) : "Pendiente",
        points: scored.qualifierPoints, verdict: scored.qualifierPoints ? "correct" : "miss",
      });
    }

    const scorerPoints = scored.scorerPoints;
    const scorerHit = scorerPoints > 0;
    if (scorerHit) {
      knockoutPoints += scorerPoints;
      knockoutScorerHits += 1;
    }
    pointAudit.push({
      id: `${prediction.fixtureId}-scorer`,
      category: "scorer",
      label: fixture ? `Goleador: ${fixture.home} vs. ${fixture.away}` : `Goleador: ${prediction.fixtureId}`,
      prediction: prediction.goalScorer?.trim() || "Sin goleador (0-0)",
      official: result.scorerNames?.join(", ") || "Sin goleadores",
      points: scorerPoints,
      verdict: scorerHit ? "correct" : "miss",
    });

    const underdogPoints = getKnockoutUnderdogBonus(prediction, result, fixture, allSubmissions);
    if (underdogPoints > 0) {
      knockoutPoints += underdogPoints;
      pointAudit.push({
        id: `${prediction.fixtureId}-minority`,
        category: "underdog",
        label: fixture ? `Minoría: ${fixture.home} vs. ${fixture.away}` : `MinorÃ­a: ${prediction.fixtureId}`,
        prediction:
          fixture && predictionQualified
            ? `Clasifica ${predictionQualified === "home" ? fixture.home : fixture.away}`
            : "Clasificado elegido",
        official: "Apuesta de 7 votos o menos",
        points: underdogPoints,
        verdict: "correct",
      });
    }
  }

  const predictionMatchesPlayed = playedMatchPredictions + playedKnockoutPredictions;
  const predictionWins = exactHits + winnerHits + knockoutExactHits + knockoutWinnerHits;

  return {
    submissionId: submission.id,
    name: submission.name,
    clan: parseClan(submission.clan),
    totalPoints: matchPoints + groupPoints + knockoutPoints + manualAdjustmentPoints,
    matchPoints,
    groupPoints,
    knockoutPoints,
    exactHits,
    winnerHits,
    groupHits,
    knockoutExactHits,
    knockoutWinnerHits,
    knockoutScorerHits,
    manualAdjustmentPoints,
    playedMatches: results.matchResults.length,
    decidedGroups: effectiveGroupResults.length,
    playedKnockoutMatches: results.knockoutResults.length,
    predictionMatchesPlayed,
    predictionWins,
    predictionLosses: Math.max(predictionMatchesPlayed - predictionWins, 0),
    pointAudit,
  };
}

export function compareStandingRows(a: StandingRow, b: StandingRow) {
  if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
  const bExactHits = b.exactHits + b.knockoutExactHits;
  const aExactHits = a.exactHits + a.knockoutExactHits;
  if (bExactHits !== aExactHits) return bExactHits - aExactHits;
  if (b.predictionWins !== a.predictionWins) return b.predictionWins - a.predictionWins;
  const byName = a.name.localeCompare(b.name, "es", { sensitivity: "base" });
  return byName || a.submissionId.localeCompare(b.submissionId);
}

export function buildStandings(submissions: Submission[], results: ResultStore, now = new Date()) {
  return submissions
    .filter((submission) => !isEliminatedFromKnockoutTable(submission, results, now))
    .map((submission) => scoreSubmission(submission, results, submissions))
    .sort(compareStandingRows);
}
