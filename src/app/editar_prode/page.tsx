"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2, LogIn, Send } from "lucide-react";
import { TeamBadge } from "@/app/components/TeamBadge";
import { doublePointsFinalId } from "@/lib/knockout-format";
import { isKnockoutSchedulePending } from "@/lib/knockout-deadlines";
import { formatArgentinaDateTime, formatArgentinaTime } from "@/lib/argentina-time";
import { readJsonResponse } from "@/lib/client-json";
import { isFirstLeg, isSecondLeg, needsQualifierSelection } from "@/lib/knockout-format";
import { isOptionalLateKnockoutFixture } from "@/lib/knockout-optional";
import {
  getKnockoutScorerOptions,
  getKnockoutScorerRole,
  knockoutScorerRoleLabels,
  knockoutScorerRolePoints,
} from "@/lib/knockout-rosters";
import { knockoutStageLabels, knockoutStageScoring, knockoutStages, type KnockoutFixture } from "@/lib/matches";
import type { KnockoutPrediction, Submission } from "@/lib/prode";

type FixtureResponse = {
  fixtures: KnockoutFixture[];
  fixtureStatus?: Record<string, { kickoffAt: string; editDeadline: string; open: boolean }>;
};

type LoginResponse = {
  submission?: Submission;
  errors?: string[];
};

type SaveKnockoutResponse = {
  ok?: boolean;
  saved?: number;
  errors?: string[];
};

type KnockoutDraft = Record<string, { homeGoals: string; awayGoals: string; qualifiedTeam: "home" | "away" | ""; goalScorer: string }>;
type SavedKnockoutDraft = {
  name: string;
  predictions: KnockoutDraft;
  savedAt: string;
};

const knockoutDraftStorageKey = "copa-kahl-knockout-draft-v1";
const rosterScorerStages = new Set(["QF", "SF", "THIRD", "FINAL"]);
const variableScorerStages = new Set(["QF", "THIRD"]);

function hasRosterScorerOptions(stage: KnockoutFixture["stage"]) {
  return rosterScorerStages.has(stage);
}

function hasVariableScorerRules(stage: KnockoutFixture["stage"]) {
  return variableScorerStages.has(stage);
}

function draftFromFixtures(fixtures: KnockoutFixture[]) {
  return fixtures.reduce<KnockoutDraft>((draft, fixture) => {
    draft[fixture.id] = { homeGoals: "", awayGoals: "", qualifiedTeam: "", goalScorer: "" };
    return draft;
  }, {});
}

function isKnockoutPredictionComplete(fixture: KnockoutFixture, value: KnockoutDraft[string] | undefined) {
  if (!value || value.homeGoals === "" || value.awayGoals === "") return false;
  if (!needsQualifierSelection(fixture, value.homeGoals, value.awayGoals)) return true;
  return value.qualifiedTeam === "home" || value.qualifiedTeam === "away";
}

function mergeKnockoutPredictions(fixtures: KnockoutFixture[], current: KnockoutDraft, savedPredictions: KnockoutPrediction[] = []) {
  const byFixture = new Map(savedPredictions.map((prediction) => [prediction.fixtureId, prediction]));
  return fixtures.reduce<KnockoutDraft>((draft, fixture) => {
    const currentValue = current[fixture.id] ?? { homeGoals: "", awayGoals: "", qualifiedTeam: "", goalScorer: "" };
    const saved = byFixture.get(fixture.id);
    draft[fixture.id] = saved
      ? {
          homeGoals: String(saved.homeGoals),
          awayGoals: String(saved.awayGoals),
          qualifiedTeam: saved.qualifiedTeam ?? "",
          goalScorer: saved.goalScorer ?? "",
        }
      : currentValue;
    return draft;
  }, {});
}

function readSavedKnockoutDraft(fixtures: KnockoutFixture[]): SavedKnockoutDraft | null {
  try {
    const raw = window.localStorage.getItem(knockoutDraftStorageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedKnockoutDraft>;
    if (!parsed.predictions) return null;
    const baseDraft = draftFromFixtures(fixtures);
    return {
      name: typeof parsed.name === "string" ? parsed.name : "",
      predictions: fixtures.reduce<KnockoutDraft>((draft, fixture) => {
        const saved = parsed.predictions?.[fixture.id];
        draft[fixture.id] = saved ? { ...baseDraft[fixture.id], ...saved } : baseDraft[fixture.id];
        return draft;
      }, {}),
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export default function EliminatoriasPage() {
  const [fixtures, setFixtures] = useState<KnockoutFixture[]>([]);
  const [fixtureStatus, setFixtureStatus] = useState<Record<string, { kickoffAt: string; editDeadline: string; open: boolean }>>({});
  const [predictions, setPredictions] = useState<KnockoutDraft>({});
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [loginStatus, setLoginStatus] = useState<"idle" | "checking">("idle");
  const [loginMessage, setLoginMessage] = useState("");
  const [status, setStatus] = useState<"loading" | "idle" | "saving" | "done">("loading");
  const [errors, setErrors] = useState<string[]>([]);
  const [draftReady, setDraftReady] = useState(false);
  const [, setDraftStatus] = useState("Buscando guardado provisorio...");
  const [savedCount, setSavedCount] = useState(0);
  const [submitReminder, setSubmitReminder] = useState("");
  const [highlightSubmit, setHighlightSubmit] = useState(false);
  const submitDockRef = useRef<HTMLDivElement | null>(null);

  const openFixtures = fixtures.filter((fixture) => fixtureStatus[fixture.id]?.open ?? true);
  const requiredOpenFixtures = openFixtures.filter((fixture) => {
    if (!isOptionalLateKnockoutFixture(fixture)) return true;
    return isKnockoutPredictionComplete(fixture, predictions[fixture.id]);
  });
  const completed = requiredOpenFixtures.reduce(
    (total, fixture) => total + (isKnockoutPredictionComplete(fixture, predictions[fixture.id]) ? 1 : 0),
    0,
  );
  const missingName = name.trim().length < 2;
  const missingLogin = !isUnlocked;
  const missingFixtures = requiredOpenFixtures.length - completed;
  const canSubmit = !missingName && !missingLogin && requiredOpenFixtures.length > 0 && missingFixtures === 0 && status !== "saving";
  const shouldWarnBeforeLeaving = isUnlocked && status !== "done" && status !== "saving" && requiredOpenFixtures.length > 0 && completed > 0;
  const validationMessages = [
    ...(missingName ? ["Poné el mismo nombre que usaste en fase de grupos."] : []),
    ...(fixtures.length === 0 ? ["Todavía no hay cruces eliminatorios cargados desde admin."] : []),
    ...(missingFixtures > 0 ? [`Faltan ${missingFixtures} marcadores exactos.`] : []),
  ];
  const fixturesByStage = useMemo(() => {
    return fixtures.reduce<Record<string, KnockoutFixture[]>>((acc, fixture) => {
      acc[fixture.stage] = [...(acc[fixture.stage] ?? []), fixture];
      return acc;
    }, {});
  }, [fixtures]);
  const stageGroups = useMemo(
    () =>
      knockoutStages
        .map((stage) => {
          const stageFixtures = (fixturesByStage[stage] ?? []).toSorted((a, b) => a.order - b.order);
          const closed = stageFixtures.length > 0 && stageFixtures.every((fixture) => fixtureStatus[fixture.id]?.open === false && (!isKnockoutSchedulePending(fixture) || !!fixtureStatus[fixture.id]?.editDeadline));
          return { stage, fixtures: stageFixtures, closed };
        })
        .filter((group) => group.fixtures.length > 0),
    [fixtureStatus, fixturesByStage],
  );
  const isClosedFixture = (fixture: KnockoutFixture) => fixtureStatus[fixture.id]?.open === false && (!isKnockoutSchedulePending(fixture) || !!fixtureStatus[fixture.id]?.editDeadline);
  const activeStageGroups = stageGroups.map((group) => ({ ...group, fixtures: group.fixtures.filter((fixture) => !isClosedFixture(fixture)) })).filter((group) => group.fixtures.length > 0);
  const closedFixtures = stageGroups.flatMap((group) => group.fixtures.filter(isClosedFixture));

  const importantPanel = (
    <section className="validationPanel dangerPanel" aria-live="polite">
      <p className="eyebrow">Importante</p>
      <h2>Completá todo el prode de los mano a mano.</h2>
      <p>
        Cada partido se puede editar hasta 10 minutos antes de empezar. Si no completás un partido antes de que cierre,
        ese partido suma 0 puntos. Si dejás 2 partidos de mano a mano sin pronosticar cuando ya cerraron, quedás
        eliminado del prode.
      </p>
    </section>
  );

  const knockoutRulesPanel = (
    <section className="scoreRuleGrid knockoutScoreGrid" aria-label="Puntos de mano a mano">
      {knockoutStages.filter((stage) => fixtures.some((fixture) => fixture.stage === stage)).map((stage) => {
        const scoring = knockoutStageScoring[stage];
        return (
          <article key={stage}>
            <span>
              {knockoutStageLabels[stage]}
              {scoring.bonusMultiplier > 1 ? ` x${scoring.bonusMultiplier}` : ""}
            </span>
            <strong>
              {scoring.exact} / {scoring.winner}
            </strong>
            <p>
              Exacto: {scoring.exact} pts. {scoring.winnerLabel}: {scoring.winner} pts.
              {stage === "SF"
                ? " Exacto y resultado son excluyentes. Goleador +1; en partidos definitorios, clasificado +1 y minoría +2."
                : stage === "FINAL"
                  ? " Exacto y resultado son excluyentes. Goleador +1, clasificado +1 y minoría +2."
                  : stage === "QF" || stage === "THIRD"
                    ? " Se mantienen los bonus por rol del goleador y batacazo de esta etapa."
                    : " Goleador acertado: +1."}
            </p>
          </article>
        );
      })}
    </section>
  );

  useEffect(() => {
    async function loadFixtures() {
      const response = await fetch("/api/knockout-fixtures", { cache: "no-store" });
      const body = await readJsonResponse<FixtureResponse>(response);
      const loadedFixtures = body.fixtures ?? [];
      setFixtureStatus(body.fixtureStatus ?? {});
      const savedDraft = readSavedKnockoutDraft(loadedFixtures);
      setFixtures(loadedFixtures);
      if (savedDraft) {
        setName(savedDraft.name);
        setPredictions(savedDraft.predictions);
        setDraftStatus(`Restaurado: ${formatArgentinaDateTime(savedDraft.savedAt)}`);
      } else {
        setPredictions(draftFromFixtures(loadedFixtures));
        setDraftStatus("Se guarda provisorio en este navegador.");
      }
      setDraftReady(true);
      setStatus("idle");
    }
    void loadFixtures();
  }, []);

  useEffect(() => {
    if (!draftReady || status === "done" || status === "loading") return;
    const timeoutId = window.setTimeout(() => {
      saveDraft("Guardado provisorio automático");
    }, 450);
    return () => window.clearTimeout(timeoutId);
  }, [draftReady, name, predictions, status]);

  useEffect(() => {
    if (!draftReady || status === "done" || status === "loading") return;
    const intervalId = window.setInterval(() => {
      saveDraft("Guardado provisorio automático");
    }, 30000);
    return () => window.clearInterval(intervalId);
  }, [draftReady, status]);

  useEffect(() => {
    if (!shouldWarnBeforeLeaving) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [shouldWarnBeforeLeaving]);

  useEffect(() => {
    if (!shouldWarnBeforeLeaving) return;
    const handlePopState = () => {
      window.history.pushState(null, "", window.location.href);
      focusSubmitDock("Antes de salir, acordate de apretar Enviar prode para que cuente.");
    };
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [shouldWarnBeforeLeaving]);

  useEffect(() => {
    if (!shouldWarnBeforeLeaving) return;
    const handleDocumentClick = (event: globalThis.MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!link) return;
      event.preventDefault();
      focusSubmitDock("Primero revisá el botón Enviar prode. Si no lo apretás, no cuenta como envío oficial.");
    };
    document.addEventListener("click", handleDocumentClick, true);
    return () => document.removeEventListener("click", handleDocumentClick, true);
  }, [shouldWarnBeforeLeaving]);

  function focusSubmitDock(message = "Apretá Enviar prode para que quede oficial.") {
    setSubmitReminder(message);
    setHighlightSubmit(true);
    window.setTimeout(() => setHighlightSubmit(false), 2400);
    submitDockRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function saveDraft(message = "Guardado provisorio listo") {
    const savedAt = new Date().toISOString();
    window.localStorage.setItem(knockoutDraftStorageKey, JSON.stringify({ name, predictions, savedAt }));
    setDraftStatus(`${message}: ${formatArgentinaTime(savedAt)}`);
  }

  function clearDraft() {
    window.localStorage.removeItem(knockoutDraftStorageKey);
    setName("");
    setPredictions(draftFromFixtures(fixtures));
    setDraftStatus("Guardado provisorio borrado.");
  }

  function setScore(fixtureId: string, side: "homeGoals" | "awayGoals", value: string) {
    const cleanValue = value.replace(/\D/g, "").slice(0, 2);
    setPredictions((current) => ({
      ...current,
      [fixtureId]: { ...current[fixtureId], [side]: cleanValue },
    }));
  }

  function setQualifiedTeam(fixtureId: string, value: "home" | "away" | "") {
    setPredictions((current) => ({
      ...current,
      [fixtureId]: { ...current[fixtureId], qualifiedTeam: value },
    }));
  }

  function setGoalScorer(fixtureId: string, value: string) {
    setPredictions((current) => ({
      ...current,
      [fixtureId]: { ...current[fixtureId], goalScorer: value.slice(0, 80) },
    }));
  }

  function renderScorerControl(fixture: KnockoutFixture, value: KnockoutDraft[string], fixtureOpen: boolean) {
    const options = getKnockoutScorerOptions(fixture.home, fixture.away);
    const selectedRole = getKnockoutScorerRole(fixture.home, fixture.away, value.goalScorer ?? "");
    const hasSelectedOption = options.some((option) => option.name === value.goalScorer);
    const disabled = !isUnlocked || !fixtureOpen || status === "saving";

    if (!hasRosterScorerOptions(fixture.stage) || options.length === 0) {
      return (
        <label className="scorerInput">
          <span>Goleador del partido ({fixture.id === doublePointsFinalId ? "+2" : "+1"})</span>
          <input
            value={value.goalScorer ?? ""}
            onChange={(event) => setGoalScorer(fixture.id, event.target.value)}
            disabled={disabled}
            placeholder="Ej: Messi, Haaland, Mbappe. Maximo 1 goleador, maximo 1 punto."
          />
        </label>
      );
    }

    const usesFixedScorerPoints = fixture.stage === "SF" || fixture.stage === "FINAL";
    const fixedScorerPoints = fixture.id === doublePointsFinalId ? 2 : 1;

    return (
      <label className="scorerInput">
        <span>{usesFixedScorerPoints ? `Goleador del partido (+${fixedScorerPoints})` : "Goleador del partido (+1/+2/+3)"}</span>
        <select
          value={value.goalScorer ?? ""}
          onChange={(event) => setGoalScorer(fixture.id, event.target.value)}
          disabled={disabled}
          data-role={selectedRole ?? ""}
        >
          <option value="">Sin goleador / 0-0</option>
          {value.goalScorer && !hasSelectedOption ? <option value={value.goalScorer}>Actual: {value.goalScorer}</option> : null}
          {(["home", "away"] as const).map((side) => {
            const teamOptions = options.filter((option) => option.side === side);
            if (teamOptions.length === 0) return null;
            return (
              <optgroup key={side} label={side === "home" ? fixture.home : fixture.away}>
                {teamOptions.map((option) => (
                  <option className={`scorerRoleOption ${option.role}`} key={`${option.team}-${option.name}`} value={option.name}>
                    {option.name}
                    {usesFixedScorerPoints
                      ? ""
                      : ` - ${knockoutScorerRoleLabels[option.role].split(" +")[0]} +${knockoutScorerRolePoints[option.role]}`}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
        {usesFixedScorerPoints ? null : (
          <small className="scorerLegend">
            <b className="scorerRolePill star">Figura +1</b>
            <b className="scorerRolePill forward">Delantero +2</b>
            <b className="scorerRolePill field">Medio/defensa +3</b>
          </small>
        )}
      </label>
    );
  }

  function renderFixtureRuleNote(fixture: KnockoutFixture) {
    if (fixture.stage === "SF") {
      return (
        <section className="knockoutRuleNote compactRuleNote">
          <strong>Semifinal</strong>
          <span>Exacto 3 o resultado 1. Goleador +1. Si define la serie: clasificado +1 y minoría +2.</span>
        </section>
      );
    }

    if (fixture.stage === "FINAL") {
      return (
        <section className="knockoutRuleNote compactRuleNote">
          <strong>{fixture.id === doublePointsFinalId ? "Final · Puntaje doble" : "Final"}</strong>
          <span>{fixture.id === doublePointsFinalId ? "Exacto 10 o resultado 6. Goleador +2, campeón +2 y minoría +4. Máximo: 18 puntos." : "Exacto 5 o resultado 3. Goleador +1, campeón +1 y minoría +2. Máximo: 9 puntos."}</span>
        </section>
      );
    }

    if (!hasVariableScorerRules(fixture.stage)) return null;

    return (
      <section className="knockoutRuleNote compactRuleNote">
        <strong>Regla de esta etapa</strong>
        <span>Goleador: figura +1, delantero +2, medio/defensa +3. Si 7 o menos eligieron al clasificado correcto, bonus extra +3 por batacazo.</span>
      </section>
    );
  }

  function fixtureLegLabel(fixture: KnockoutFixture) {
    if (isFirstLeg(fixture)) return "Ida";
    if (isSecondLeg(fixture)) return "Vuelta";
    return "Partido único";
  }

  async function handleLogin() {
    setLoginMessage("");
    setErrors([]);
    if (name.trim().length < 2 || !/^\d{4,10}$/.test(pin.trim())) {
      setLoginMessage("Ingresa tu nombre y un PIN de 4 a 10 numeros.");
      return;
    }

    setLoginStatus("checking");
    try {
      const response = await fetch("/api/my-prode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, pin }),
      });
      const body = await readJsonResponse<LoginResponse>(response);
      if (!response.ok || body.errors?.length || !body.submission) {
        throw new Error(body.errors?.[0] ?? "No se pudo validar el PIN.");
      }
      setName(body.submission.name);
      setPredictions((current) => mergeKnockoutPredictions(fixtures, current, body.submission?.knockoutPredictions ?? []));
      setIsUnlocked(true);
      setLoginMessage("Acceso validado. Ya podés cargar los mano a mano.");
    } catch (loginError) {
      setIsUnlocked(false);
      setLoginMessage(loginError instanceof Error ? loginError.message : "No se pudo validar el PIN.");
    } finally {
      setLoginStatus("idle");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      document.getElementById("knockoutValidationSummary")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setErrors([]);
    setStatus("saving");

    const response = await fetch("/api/knockout-submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        pin,
        predictions: fixtures.map((fixture) => ({
          fixtureId: fixture.id,
          homeGoals: predictions[fixture.id]?.homeGoals ?? "",
          awayGoals: predictions[fixture.id]?.awayGoals ?? "",
          qualifiedTeam: needsQualifierSelection(
            fixture,
            predictions[fixture.id]?.homeGoals ?? "",
            predictions[fixture.id]?.awayGoals ?? "",
          )
            ? predictions[fixture.id]?.qualifiedTeam ?? ""
            : "",
          goalScorer: predictions[fixture.id]?.goalScorer ?? "",
        })),
      }),
    });

    const body = await readJsonResponse<SaveKnockoutResponse>(response);
    if (!response.ok || body.errors?.length) {
      setErrors(body.errors ?? ["No se pudo guardar el pronóstico."]);
      setStatus("idle");
      return;
    }

    setSavedCount(body.saved ?? requiredOpenFixtures.length);
    window.localStorage.removeItem(knockoutDraftStorageKey);
    setStatus("done");
  }

  function renderFixtureCard(fixture: KnockoutFixture) {
    const value = predictions[fixture.id] ?? { homeGoals: "", awayGoals: "", qualifiedTeam: "", goalScorer: "" };
    const lock = fixtureStatus[fixture.id];
    const fixtureOpen = lock?.open ?? true;
    const deadline = lock?.editDeadline ? formatArgentinaDateTime(lock.editDeadline) : "10 min antes";
    return (
      <article className="matchCard exact" key={fixture.id}>
        <div className="matchHeader">
          <span>#{fixture.order}</span>
          <strong>{fixtureLegLabel(fixture)}</strong>
        </div>
        <h2>
          <TeamBadge team={fixture.home} />
          <span>vs.</span>
          <TeamBadge team={fixture.away} />
        </h2>
        <small className={fixtureOpen ? "editState open" : "editState closed"}>
          {isKnockoutSchedulePending(fixture) ? (fixture.scheduledDate ? `${fixture.scheduledDate.split("-").reverse().join("/")} · horario a confirmar. ${fixtureOpen ? `Cierre provisorio: ${deadline}.` : lock?.editDeadline ? "Pronósticos cerrados." : "Pronósticos disponibles cuando se confirme."}` : "Fecha y horario a confirmar. Pronósticos disponibles cuando se programe.") : fixtureOpen ? `Partido editable hasta ${deadline}` : "Este partido ya cerro."}
        </small>
        {renderFixtureRuleNote(fixture)}
        <div className="scoreInputs">
          <label>
            <TeamBadge compact team={fixture.home} />
            <input
              inputMode="numeric"
              value={value.homeGoals}
              onChange={(event) => setScore(fixture.id, "homeGoals", event.target.value)}
              disabled={!isUnlocked || !fixtureOpen || status === "saving"}
            />
          </label>
          <b>-</b>
          <label>
            <TeamBadge compact team={fixture.away} />
            <input
              inputMode="numeric"
              value={value.awayGoals}
              onChange={(event) => setScore(fixture.id, "awayGoals", event.target.value)}
              disabled={!isUnlocked || !fixtureOpen || status === "saving"}
            />
          </label>
        </div>
        {value.homeGoals !== "" && value.awayGoals !== "" && needsQualifierSelection(fixture, value.homeGoals, value.awayGoals) ? (
          <div className="penaltyQualifier" role="radiogroup" aria-label="Equipo que clasifica">
            <span>{isSecondLeg(fixture) ? "Equipo que clasifica (serie completa)" : fixture.stage === "FINAL" ? "Equipo campeón" : "Equipo que clasifica"}</span>
            <div>
              {(["home", "away"] as const).map((side) => {
                const selected = value.qualifiedTeam === side;
                return (
                  <button
                    aria-checked={selected}
                    className={selected ? "penaltyOption selected" : "penaltyOption"}
                    disabled={!isUnlocked || !fixtureOpen || status === "saving"}
                    key={side}
                    onClick={() => setQualifiedTeam(fixture.id, side)}
                    role="radio"
                    type="button"
                  >
                    <CheckCircle2 size={18} aria-hidden="true" />
                    {side === "home" ? fixture.home : fixture.away}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        {renderScorerControl(fixture, value, fixtureOpen)}
      </article>
    );
  }

  if (status === "loading") {
    return (
      <section className="compactHero">
        <div>
          <p className="eyebrow">Editar Prode</p>
          <h1>Cargando cruces.</h1>
        </div>
      </section>
    );
  }

  if (status === "done") {
    return (
      <div className="pageStack">
        <section className="compactHero">
          <div>
            <p className="eyebrow">Enviado</p>
            <h1>Prode guardado.</h1>
            <span>{name.trim()} ya tiene los cruces guardados en la base de datos.</span>
          </div>
          <div className="scoreSeal">
            <CheckCircle2 size={34} aria-hidden="true" />
            <strong>{savedCount || completed}</strong>
            <span>guardados</span>
          </div>
        </section>
      </div>
    );
  }

  return (
    <form className="pageStack" onSubmit={handleSubmit}>
      <section className="compactHero">
        <div>
          <p className="eyebrow">Editar Prode</p>
          <h1>Marcador exacto.</h1>
          <span>Exactos, clasificados y goleador. Cada partido cierra 10 minutos antes de su horario.</span>
        </div>
        <div className="heroControl">
          <label htmlFor="knockoutName">Nombre</label>
          <input
            id="knockoutName"
            autoComplete="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setIsUnlocked(false);
              setLoginMessage("");
            }}
            placeholder="Mismo nombre"
            disabled={status === "saving"}
          />
          <label htmlFor="knockoutPin">PIN</label>
          <div className="pinLoginRow">
            <input
              id="knockoutPin"
              autoComplete="current-password"
              inputMode="numeric"
              maxLength={10}
              onChange={(event) => {
                setPin(event.target.value.replace(/\D/g, "").slice(0, 10));
                setIsUnlocked(false);
                setLoginMessage("");
              }}
              placeholder="PIN"
              type="password"
              value={pin}
              disabled={status === "saving"}
            />
            <button className="iconSubmit" disabled={loginStatus === "checking" || status === "saving"} onClick={handleLogin} type="button" aria-label="Entrar">
              {loginStatus === "checking" ? <Loader2 className="spin" size={18} aria-hidden="true" /> : <LogIn size={18} aria-hidden="true" />}
            </button>
          </div>
          <span>{isUnlocked ? `${completed}/${requiredOpenFixtures.length} cruces requeridos completos` : loginMessage || "Entra con nombre y PIN"}</span>
        </div>
      </section>

      {!isUnlocked ? (
        <>
          {importantPanel}
          <section className="validationPanel">
            <p className="eyebrow">Privado</p>
            <h2>Ingresá para ver los cruces.</h2>
            <p>Primero validá tu nombre y PIN. Después de entrar vas a poder ver y cargar los partidos mano a mano.</p>
          </section>
        </>
      ) : (
        <>
      {fixtures.length === 0 ? (
        <section className="emptyState">Todavía no hay cruces cargados desde admin.</section>
      ) : (
        activeStageGroups.map(({ stage, fixtures: stageFixtures }) => (
          <section className="pageStack compactStack" key={stage}>
            <div className="sectionHeader">
              <p className="eyebrow">{knockoutStageLabels[stage]}</p>
              <h2>{stageFixtures.length} cruces</h2>
            </div>
            <div className="matchGrid">
              {stageFixtures.map((fixture) => {
                const value = predictions[fixture.id] ?? { homeGoals: "", awayGoals: "", qualifiedTeam: "", goalScorer: "" };
                const lock = fixtureStatus[fixture.id];
                const fixtureOpen = lock?.open ?? true;
                const deadline = lock?.editDeadline ? formatArgentinaDateTime(lock.editDeadline) : "10 min antes";
                return (
                  <article className="matchCard exact" key={fixture.id}>
                    <div className="matchHeader">
                      <span>#{fixture.order}</span>
                      <strong>{fixtureLegLabel(fixture)}</strong>
                    </div>
                    <h2>
                      <TeamBadge team={fixture.home} />
                      <span>vs.</span>
                      <TeamBadge team={fixture.away} />
                    </h2>
                    <small className={fixtureOpen ? "editState open" : "editState closed"}>
                      {isKnockoutSchedulePending(fixture) ? (fixture.scheduledDate ? `${fixture.scheduledDate.split("-").reverse().join("/")} · horario a confirmar. ${fixtureOpen ? `Cierre provisorio: ${deadline}.` : lock?.editDeadline ? "Pronósticos cerrados." : "Pronósticos disponibles cuando se confirme."}` : "Fecha y horario a confirmar. Pronósticos disponibles cuando se programe.") : fixtureOpen ? `Partido editable hasta ${deadline}` : "Este partido ya cerro."}
                    </small>
                    {renderFixtureRuleNote(fixture)}
                    <div className="scoreInputs">
                      <label>
                        <TeamBadge compact team={fixture.home} />
                        <input
                          inputMode="numeric"
                          value={value.homeGoals}
                          onChange={(event) => setScore(fixture.id, "homeGoals", event.target.value)}
                          disabled={!isUnlocked || !fixtureOpen || status === "saving"}
                        />
                      </label>
                      <b>-</b>
                      <label>
                        <TeamBadge compact team={fixture.away} />
                        <input
                          inputMode="numeric"
                          value={value.awayGoals}
                          onChange={(event) => setScore(fixture.id, "awayGoals", event.target.value)}
                          disabled={!isUnlocked || !fixtureOpen || status === "saving"}
                        />
                      </label>
                    </div>
                    {value.homeGoals !== "" && value.awayGoals !== "" && needsQualifierSelection(fixture, value.homeGoals, value.awayGoals) ? (
                      <div className="penaltyQualifier" role="radiogroup" aria-label="Equipo que clasifica">
                        <span>{isSecondLeg(fixture) ? "Equipo que clasifica (serie completa)" : fixture.stage === "FINAL" ? "Equipo campeón" : "Equipo que clasifica"}</span>
                        <div>
                          {(["home", "away"] as const).map((side) => {
                            const selected = value.qualifiedTeam === side;
                            return (
                              <button
                                aria-checked={selected}
                                className={selected ? "penaltyOption selected" : "penaltyOption"}
                                disabled={!isUnlocked || !fixtureOpen || status === "saving"}
                                key={side}
                                onClick={() => setQualifiedTeam(fixture.id, side)}
                                role="radio"
                                type="button"
                              >
                                <CheckCircle2 size={18} aria-hidden="true" />
                                {side === "home" ? fixture.home : fixture.away}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                    {renderScorerControl(fixture, value, fixtureOpen)}
                  </article>
                );
              })}
            </div>
          </section>
        ))
      )}

      {errors.length > 0 ? (
        <section className="errorPanel" aria-live="polite">
          <p className="eyebrow">Revisar</p>
          <ul>
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className={highlightSubmit ? "submitDock attention" : "submitDock"} ref={submitDockRef}>
        <div>
          <span>{name.trim() || "Sin nombre"}</span>
          <strong>{completed}/{requiredOpenFixtures.length}</strong>
          {submitReminder ? <small>{submitReminder}</small> : null}
        </div>
        <button className="primaryAction" disabled={!canSubmit} type="submit">
          {status === "saving" ? <Loader2 className="spin" size={18} aria-hidden="true" /> : <Send size={18} aria-hidden="true" />}
          {canSubmit ? "Enviar prode" : "Completar para enviar"}
        </button>
      </div>


      {closedFixtures.length > 0 ? (
        <section className="pageStack closedRoundsStack" aria-label="Partidos anteriores">
          <details className="closedRoundFold">
            <summary>
              <span>Partidos anteriores</span>
              <strong>{closedFixtures.length} partidos cerrados</strong>
            </summary>
            <p>Estos partidos ya cerraron. Podés consultar tus pronósticos, pero no editarlos. No impiden enviar los próximos partidos.</p>
            <div className="matchGrid">{closedFixtures.map(renderFixtureCard)}</div>
          </details>
        </section>
      ) : null}
      {importantPanel}
      {knockoutRulesPanel}
        </>
      )}

      <div className="prodeFooterImage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/pavon-story.png" alt="Collage de Cristian Pavón: para todos los que se preocuparon, estoy mejor que nunca." width={941} height={1672} loading="lazy" />
      </div>
    </form>
  );
}
