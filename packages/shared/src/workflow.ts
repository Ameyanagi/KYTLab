import type { SessionMode, WorkflowVersion } from "./contracts";
import type { Hazard, Measure, Round, Scenario, SessionState, WorkflowGate } from "./index";

const standardV2Sequence = [0, 1, 2, 3, 4] as const;
const dailyV2Sequence = [0, 1, 3, 4] as const;
const legacySequence = [0, 1, 2, 3, 4] as const;

const compact = (value: string | null | undefined) => value?.trim().replace(/\s+/g, " ") ?? "";
const withoutEndingPunctuation = (value: string) => value.replace(/[\s,.;:!?]+$/g, "");
const withTerminalPeriod = (value: string) => {
  const text = withoutEndingPunctuation(compact(value));
  return text ? `${text}.` : "";
};
const lowerFirstWord = (value: string) =>
  /^[A-Z](?:[a-z]|\s)/.test(value) ? `${value[0].toLowerCase()}${value.slice(1)}` : value;

export function buildCanonicalHazardSentence(cause: string, phenomenon: string) {
  const cleanCause = withoutEndingPunctuation(compact(cause));
  const cleanPhenomenon = withoutEndingPunctuation(compact(phenomenon));
  if (!cleanCause || !cleanPhenomenon) return "";
  return `Because ${cleanCause}, ${lowerFirstWord(cleanPhenomenon)}.`;
}

export const canonicalHazardSentence = buildCanonicalHazardSentence;

export type PracticalActionParts = Pick<Measure, "owner" | "title" | "timing" | "verification">;

export function buildPracticalActionText(action: PracticalActionParts) {
  return withTerminalPeriod(action.title);
}

export const practicalActionText = buildPracticalActionText;

export function buildCommitmentText(action: PracticalActionParts) {
  const owner = compact(action.owner);
  const title = lowerFirstWord(withoutEndingPunctuation(compact(action.title)));
  const timing = lowerFirstWord(withoutEndingPunctuation(compact(action.timing)));
  const verification = lowerFirstWord(withoutEndingPunctuation(compact(action.verification)));
  if (!title) return "";
  if (owner && timing && verification)
    return `${owner} will ${title} ${timing}, and the team will confirm: ${verification}.`;
  return `We will ${title}.`;
}

export const commitmentText = buildCommitmentText;

const checkSuffix = /(?:\s*(?:—|–|-)\s*)?check\s*!?\s*$/i;

export function normalizeCheckCall(value: string) {
  const text = compact(value);
  const withoutCheck = text.replace(checkSuffix, "");
  const instruction = withoutEndingPunctuation(withoutCheck.replace(/[—–-]+$/g, "").trim());
  if (!instruction || !/[\p{L}\p{N}]/u.test(instruction)) return "";
  return `${instruction} — CHECK!`;
}

export const normalizeCheckCallout = normalizeCheckCall;

export function isValidCheckCall(value: string) {
  const text = compact(value);
  const normalized = normalizeCheckCall(text);
  return normalized.length > 0 && text === normalized;
}

export const isValidCheckCallout = isValidCheckCall;

export function buildScenarioAltText(
  scenario: Pick<Scenario, "title" | "situation" | "location" | "people" | "tools">,
) {
  const title = withoutEndingPunctuation(compact(scenario.title)) || "work activity";
  const details = [
    withTerminalPeriod(scenario.situation),
    compact(scenario.location) ? withTerminalPeriod(`Location: ${compact(scenario.location)}`) : "",
    compact(scenario.people) ? withTerminalPeriod(`People: ${compact(scenario.people)}`) : "",
    compact(scenario.tools) ? withTerminalPeriod(`Equipment: ${compact(scenario.tools)}`) : "",
  ].filter(Boolean);
  return `Worksite illustration for ${title}.${details.length ? ` ${details.join(" ")}` : ""}`;
}

export const scenarioAltText = buildScenarioAltText;

export function getWorkflowSequence(
  mode: SessionMode = "standard",
  version: WorkflowVersion = 2,
): readonly Round[] {
  if (version === 1) return legacySequence;
  return mode === "daily" ? dailyV2Sequence : standardV2Sequence;
}

export const workflowSequence = getWorkflowSequence;

export function getNextWorkflowRound(
  currentRound: Round,
  mode: SessionMode = "standard",
  version: WorkflowVersion = 2,
): Round | null {
  const sequence = getWorkflowSequence(mode, version);
  const index = sequence.indexOf(currentRound);
  return index < 0 || index === sequence.length - 1 ? null : sequence[index + 1];
}

export const nextWorkflowRound = getNextWorkflowRound;

export function nextRoundForSession(
  session: Pick<SessionState, "round" | "mode" | "workflowVersion">,
) {
  return getNextWorkflowRound(
    session.round,
    session.mode ?? "standard",
    session.workflowVersion ?? 1,
  );
}

const legacyLabels: Record<Round, string> = {
  0: "Preparation",
  1: "Identify the hazards",
  2: "Select the key hazards",
  3: "Develop countermeasures",
  4: "Set the team action goal",
};

const standardV2Labels: Record<Round, string> = {
  0: "Preparation",
  1: "Understand the situation",
  2: "Identify the priority hazard",
  3: "Develop control actions",
  4: "Set the team action goal",
};

const dailyV2Labels: Record<Round, string> = {
  0: "Prepare",
  1: "Choose today's danger",
  2: "Choose today's danger",
  3: "Plan one practical action",
  4: "Make a team commitment",
};

export function getWorkflowStepLabel(
  round: Round,
  mode: SessionMode = "standard",
  version: WorkflowVersion = 2,
) {
  if (version === 1) return legacyLabels[round];
  return mode === "daily" ? dailyV2Labels[round] : standardV2Labels[round];
}

export const workflowStepLabel = getWorkflowStepLabel;

function preparationGate(session: SessionState): WorkflowGate {
  if (session.scenario.imageStatus !== "ready")
    return { allowed: false, reason: "Wait for the worksite illustration to be ready." };
  if (!session.imageConfirmedAt)
    return { allowed: false, reason: "The facilitator must confirm the generated illustration." };
  if (
    session.participants.some(
      (participant) =>
        !session.healthChecks.some(
          (check) => check.userId === participant.id && check.fitForWork && check.ready,
        ),
    )
  )
    return { allowed: false, reason: "Confirm that every participant is fit and ready." };
  return { allowed: true };
}

function legacyGateForRound(session: SessionState, target: Round): WorkflowGate {
  if (target === 0) return { allowed: true };
  if (target === 1) return preparationGate(session);
  if (session.hazards.length < 3)
    return { allowed: false, reason: "Identify at least three hazards before continuing." };
  if (target === 2) return { allowed: true };

  const keyHazards = session.hazards.filter((hazard) => hazard.isKey);
  if (keyHazards.length < 1 || keyHazards.length > 2)
    return { allowed: false, reason: "Confirm one or two key hazards before continuing." };
  if (keyHazards.some((hazard) => !hazard.severity || !hazard.likelihood))
    return { allowed: false, reason: "Rate severity and likelihood for every key hazard." };
  if (target === 3) return { allowed: true };

  const missingControl = keyHazards.some(
    (hazard) =>
      !session.measures.some((measure) => measure.hazardId === hazard.id && measure.adopted),
  );
  if (missingControl)
    return { allowed: false, reason: "Adopt at least one countermeasure for every key hazard." };
  return { allowed: true };
}

export function isCompleteDangerSentence(hazard: Hazard) {
  const body = compact(hazard.body);
  if (!body || hazard.body.includes("\n") || hazard.body.includes("\r")) return false;
  const cause = compact(hazard.cause);
  const phenomenon = compact(hazard.phenomenon);
  if (!cause && !phenomenon) return true;
  return Boolean(cause && phenomenon && body === buildCanonicalHazardSentence(cause, phenomenon));
}

/** @deprecated Use isCompleteDangerSentence for the sentence-first workflow. */
export const isCompleteStructuredHazard = isCompleteDangerSentence;

export function isCompletePracticalAction(measure: Measure) {
  return Boolean(
    compact(measure.owner) &&
      compact(measure.title) &&
      compact(measure.timing) &&
      compact(measure.verification),
  );
}

function standardV2HazardGate(session: SessionState): WorkflowGate {
  if (session.hazards.filter(isCompleteDangerSentence).length < 3)
    return {
      allowed: false,
      reason: "Save at least three complete danger sentences before continuing.",
    };
  return { allowed: true };
}

function focusHazardGate(session: SessionState): WorkflowGate {
  const focusHazards = session.hazards.filter((hazard) => hazard.isKey);
  if (focusHazards.length !== 1 || focusHazards.some((hazard) => !isCompleteDangerSentence(hazard)))
    return {
      allowed: false,
      reason: "Choose exactly one complete priority hazard.",
    };
  return { allowed: true };
}

function standardV2ActionGate(session: SessionState): WorkflowGate {
  const status = getV2ActionStatus(session, "standard");
  if (!status.hasRequiredNumber)
    return { allowed: false, reason: "Save 2–3 control actions for the priority hazard." };
  if (!status.hasTitles)
    return { allowed: false, reason: "State what each control action will do." };
  if (!status.hasOwners)
    return { allowed: false, reason: "Assign an owner to each control action." };
  if (!status.hasTimings)
    return { allowed: false, reason: "Set the timing for each control action." };
  if (!status.hasVerifications)
    return { allowed: false, reason: "Define how each control action will be verified." };
  if (!status.hasRequiredAdoption)
    return { allowed: false, reason: "Choose one control action for the team goal." };
  return { allowed: true };
}

function dailyV2HazardGate(session: SessionState): WorkflowGate {
  if (session.hazards.length !== 1 || !isCompleteDangerSentence(session.hazards[0]))
    return { allowed: false, reason: "Save exactly one complete danger sentence." };
  return focusHazardGate(session);
}

function dailyV2ActionGate(session: SessionState): WorkflowGate {
  const status = getV2ActionStatus(session, "daily");
  if (!status.hasRequiredNumber)
    return { allowed: false, reason: "Save exactly one control action." };
  if (!status.hasTitles)
    return { allowed: false, reason: "State what the control action will do." };
  if (!status.hasRequiredAdoption) return { allowed: false, reason: "Choose the control action." };
  return { allowed: true };
}

function getV2ActionStatus(session: SessionState, mode: SessionMode) {
  const focuses = session.hazards.filter((hazard) => hazard.isKey);
  const focusIds = new Set(focuses.map((focus) => focus.id));
  const focusActions = session.measures.filter((measure) => focusIds.has(measure.hazardId));
  const completeActions = focusActions.filter((measure) =>
    mode === "daily" ? Boolean(compact(measure.title)) : isCompletePracticalAction(measure),
  );
  const requiredActionCount = mode === "daily" ? 1 : 2;
  const hasRequiredNumber =
    focuses.length === 1 &&
    (mode === "daily"
      ? session.measures.length === 1 && focusActions.length === 1
      : focusActions.length >= 2 && focusActions.length <= 3);
  const hasTitles =
    focusActions.length >= requiredActionCount &&
    focusActions.every((measure) => Boolean(compact(measure.title)));
  const hasOwners =
    mode === "daily" ||
    (focusActions.length >= requiredActionCount &&
      focusActions.every((measure) => Boolean(compact(measure.owner))));
  const hasTimings =
    mode === "daily" ||
    (focusActions.length >= requiredActionCount &&
      focusActions.every((measure) => Boolean(compact(measure.timing))));
  const hasVerifications =
    mode === "daily" ||
    (focusActions.length >= requiredActionCount &&
      focusActions.every((measure) => Boolean(compact(measure.verification))));
  const hasRequiredCount =
    hasRequiredNumber && hasTitles && hasOwners && hasTimings && hasVerifications;
  const adoptedFocusActions = completeActions.filter((measure) => measure.adopted);
  const hasRequiredAdoption = hasRequiredCount && adoptedFocusActions.length === 1;
  return {
    focus: focuses[0],
    focuses,
    focusActions,
    completeActions,
    hasRequiredNumber,
    hasTitles,
    hasOwners,
    hasTimings,
    hasVerifications,
    hasRequiredCount,
    hasRequiredAdoption,
    allowed: hasRequiredCount && hasRequiredAdoption,
  };
}

function v2GateForRound(session: SessionState, target: Round): WorkflowGate {
  const mode = session.mode ?? "standard";
  if (target === 0) return { allowed: true };
  if (target === 1) return preparationGate(session);
  if (mode === "daily") {
    if (target === 2)
      return {
        allowed: false,
        reason: "Daily one-danger practice skips the voting and rating step.",
      };
    const hazardGate = dailyV2HazardGate(session);
    if (!hazardGate.allowed) return hazardGate;
    if (target === 3) return { allowed: true };
    return dailyV2ActionGate(session);
  }

  const hazardGate = standardV2HazardGate(session);
  if (!hazardGate.allowed) return hazardGate;
  if (target === 2) return { allowed: true };
  const focusGate = focusHazardGate(session);
  if (!focusGate.allowed) return focusGate;
  if (target === 3) return { allowed: true };
  return standardV2ActionGate(session);
}

export function gateForRound(session: SessionState, target: Round): WorkflowGate {
  if (session.status !== "active")
    return { allowed: false, reason: "Completed sessions are read-only." };
  return (session.workflowVersion ?? 1) === 1
    ? legacyGateForRound(session, target)
    : v2GateForRound(session, target);
}

function v2PrimaryGoalGate(session: SessionState): WorkflowGate {
  const primaryGoals = session.goals.filter((goal) => goal.primary);
  if (primaryGoals.length !== 1 || session.goals.length !== 1 || !compact(primaryGoals[0].body))
    return { allowed: false, reason: "Save exactly one team commitment." };
  const primary = primaryGoals[0];
  const isEligibleAction = (measure: Measure) =>
    (session.mode ?? "standard") === "daily"
      ? Boolean(compact(measure.title))
      : isCompletePracticalAction(measure);
  const focusIds = new Set(
    session.hazards.filter((hazard) => hazard.isKey).map((hazard) => hazard.id),
  );
  if (
    focusIds.size < 1 ||
    !primary.measureId ||
    !session.measures.some(
      (measure) =>
        measure.id === primary.measureId &&
        focusIds.has(measure.hazardId) &&
        measure.adopted &&
        isEligibleAction(measure),
    )
  )
    return { allowed: false, reason: "Link the team commitment to the chosen practical action." };
  if (!isValidCheckCall(primary.callout))
    return { allowed: false, reason: "Save a clear point-and-call ending in — CHECK!" };
  if (!session.teamCallCompletedAt)
    return { allowed: false, reason: "Complete and confirm the three-repeat team call." };
  return { allowed: true };
}

export function gateForCompletion(session: SessionState): WorkflowGate {
  if (session.status !== "active")
    return { allowed: false, reason: "Completed sessions are read-only." };
  if ((session.workflowVersion ?? 1) === 1) {
    const roundFour = legacyGateForRound(session, 4);
    if (!roundFour.allowed) return roundFour;
    const primary = session.goals.find((goal) => goal.primary) ?? session.goals[0];
    if (!primary?.body.trim() || !primary.callout.trim())
      return {
        allowed: false,
        reason:
          "Save a team action goal and pointing-and-calling phrase before completing the session.",
      };
    if (
      !primary.measureId ||
      !session.measures.some((measure) => measure.id === primary.measureId && measure.adopted)
    )
      return { allowed: false, reason: "Link the primary goal to an adopted priority control." };
    return { allowed: true };
  }

  const roundFour = v2GateForRound(session, 4);
  return roundFour.allowed ? v2PrimaryGoalGate(session) : roundFour;
}

export type FeedbackCriterion =
  | "cause"
  | "outcome"
  | "sentence"
  | "focus"
  | "who"
  | "action"
  | "timing"
  | "verification"
  | "priority"
  | "commitment"
  | "call"
  | "completed-call";

export interface WorkflowFeedback {
  strengths: string[];
  nextDecision: { criterion: FeedbackCriterion; message: string; example?: string } | null;
}

export function getDeterministicFeedback(session: SessionState): WorkflowFeedback {
  const mode = session.mode ?? "standard";
  const requiredDangers = mode === "daily" ? 1 : 3;
  const focuses = session.hazards.filter((hazard) => hazard.isKey);
  const actionStatus = getV2ActionStatus(session, mode);
  const primaryGoals = session.goals.filter((goal) => goal.primary);
  const primary = primaryGoals[0];
  const linkedCommitment = Boolean(
    primary?.measureId &&
      actionStatus.completeActions.some(
        (measure) => measure.id === primary.measureId && measure.adopted,
      ),
  );
  const checks: Array<{
    criterion: FeedbackCriterion;
    met: boolean;
    strength: string;
    message: string;
    example?: string;
  }> = [
    {
      criterion: "sentence",
      met:
        mode === "daily"
          ? session.hazards.length === 1 &&
            session.hazards.filter(isCompleteDangerSentence).length === 1
          : session.hazards.filter(isCompleteDangerSentence).length >= requiredDangers,
      strength: "You saved clear danger sentences.",
      message: `Save ${requiredDangers === 1 ? "one danger sentence" : `at least ${requiredDangers} danger sentences`}.`,
      example: "Because the route is obstructed, a person could trip and fall.",
    },
    {
      criterion: "focus",
      met: focuses.length === 1 && isCompleteDangerSentence(focuses[0]),
      strength: "You chose the priority hazard.",
      message: mode === "daily" ? "Choose today's priority hazard." : "Choose one priority hazard.",
    },
    {
      criterion: "action",
      met: actionStatus.hasRequiredNumber && actionStatus.hasTitles,
      strength: "You defined the control actions.",
      message: mode === "daily" ? "Save one control action." : "Save 2–3 control actions.",
      example: "Stop the task and isolate the hazard before work continues.",
    },
    ...(mode === "standard"
      ? [
          {
            criterion: "who" as const,
            met: actionStatus.hasOwners,
            strength: "Each action has an owner.",
            message: "Assign an owner to each action.",
          },
          {
            criterion: "timing" as const,
            met: actionStatus.hasTimings,
            strength: "Each action has a time.",
            message: "Set when each action will happen.",
          },
          {
            criterion: "verification" as const,
            met: actionStatus.hasVerifications,
            strength: "Each action can be verified.",
            message: "State how each action will be verified.",
          },
        ]
      : []),
    {
      criterion: "priority",
      met: actionStatus.hasRequiredAdoption,
      strength: "You chose the action for the team goal.",
      message: "Choose one action for the team goal.",
    },
    {
      criterion: "commitment",
      met:
        primaryGoals.length === 1 &&
        session.goals.length === 1 &&
        Boolean(compact(primary?.body) && linkedCommitment),
      strength: "Your team goal uses the chosen action.",
      message: "Save one team goal using the chosen action.",
    },
    {
      criterion: "call",
      met: Boolean(primary && isValidCheckCall(primary.callout)),
      strength: "You saved a clear CHECK! call.",
      message: "Write a short, observable point-and-call ending in — CHECK!",
      example: "Travel route clear — CHECK!",
    },
    {
      criterion: "completed-call",
      met: Boolean(session.teamCallCompletedAt),
      strength: "You completed the three-repeat team call.",
      message: "Repeat the point-and-call three times, then confirm the team call.",
    },
  ];

  const firstMissing = checks.find((check) => !check.met);
  return {
    strengths: checks.filter((check) => check.met).map((check) => check.strength),
    nextDecision: firstMissing
      ? {
          criterion: firstMissing.criterion,
          message: firstMissing.message,
          ...(firstMissing.example ? { example: firstMissing.example } : {}),
        }
      : null,
  };
}

export const deterministicWorkflowFeedback = getDeterministicFeedback;
