export type Round = 0 | 1 | 2 | 3 | 4;
export type RiskScore = 1 | 2 | 3;
export type ImageStatus = "pending" | "generating" | "ready" | "failed";
export type SessionStatus = "active" | "completed" | "archived";
export type ControlCategory =
  | "equipment"
  | "procedure"
  | "signage"
  | "training"
  | "ppe"
  | "call"
  | "isolation"
  | "other";

export interface Participant {
  id: string;
  name: string;
  initials: string;
  color: string;
  role: "facilitator" | "member";
  online: boolean;
}

export interface ParticipantHealth {
  userId: string;
  fitForWork: boolean;
  ready: boolean;
  note: string;
  checkedAt: string;
}

export interface Annotation {
  id: string;
  round: 1;
  xRatio: number;
  yRatio: number;
  label: string;
  authorId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionNote {
  id: string;
  body: string;
  authorId: string;
  authorName: string;
  createdAt: string;
}

export interface AiSuggestion {
  id: string;
  round: number;
  suggestionType: string;
  status: "pending" | "adopted" | "rejected";
  result: unknown;
  modelId: string;
  createdAt: string;
}

export interface Hazard {
  id: string;
  annotationId: string | null;
  body: string;
  hazardFactor: string;
  accidentType: string;
  unsafeState: string;
  unsafeAction: string;
  authorId: string;
  voterIds: string[];
  isKey: boolean;
  severity: RiskScore | null;
  likelihood: RiskScore | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Measure {
  id: string;
  hazardId: string;
  title: string;
  detail: string;
  category: ControlCategory;
  adopted: boolean;
  authorId: string;
  owner?: string | null;
  dueDate?: string | null;
}

export interface ActionGoal {
  id: string;
  authorId: string;
  body: string;
  callout: string;
  measureId: string | null;
  primary: boolean;
  position?: number;
  owner?: string | null;
  dueDate?: string | null;
}

export interface Scenario {
  id?: string;
  title: string;
  situation: string;
  location: string;
  people: string;
  tools: string;
  notes: string;
  imageUrl: string;
  background?: string;
  imageStatus?: ImageStatus;
  imageError?: string | null;
  imageVersion?: number;
}

export interface Viewer {
  id: string;
  role: "facilitator" | "member" | "readonly";
}

export interface ActiveTeamCall {
  goalId: string;
  goal: string;
  callout: string;
  startedAt: string;
}

export interface AiActivity {
  key: string;
  status: "pending" | "completed" | "failed";
  round: number;
  itemId?: string;
  error?: string;
}

export interface SessionState {
  id: string;
  title: string;
  teamName: string;
  status: SessionStatus;
  round: Round;
  scenario: Scenario;
  participants: Participant[];
  healthChecks: ParticipantHealth[];
  annotations: Annotation[];
  hazards: Hazard[];
  measures: Measure[];
  goals: ActionGoal[];
  facilitatorId: string;
  viewer: Viewer;
  shareToken?: string;
  notes?: SessionNote[];
  suggestions?: AiSuggestion[];
  aiActivity?: Record<string, AiActivity>;
  activeTeamCall?: ActiveTeamCall | null;
  completedAt?: string | null;
  imageConfirmedAt?: string | null;
  startedAt?: string | null;
  review?: unknown;
  createdAt?: string;
  updatedAt: string;
}

export interface TeamSummary {
  id: string;
  name: string;
  role: "owner" | "member";
  memberCount: number;
}

export interface TaskSummary {
  id: string;
  title: string;
  situation: string;
  imageUrl: string | null;
  imageStatus: ImageStatus;
  sessionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  teamName: string;
  taskTitle: string;
  currentRound: number;
  status: SessionStatus;
  participantCount: number;
  updatedAt: string;
}

export interface DashboardData {
  user: { id: string; name: string; email: string };
  teams: TeamSummary[];
  tasks: TaskSummary[];
  sessions: SessionSummary[];
}

export const controlLabels: Record<ControlCategory, string> = {
  equipment: "Engineering / equipment",
  procedure: "Work procedure",
  signage: "Signs and markings",
  training: "Training and competency",
  ppe: "Personal protective equipment",
  call: "Verification and verbal callout",
  isolation: "Isolation / restricted access",
  other: "Other",
};

export function riskBand(severity: RiskScore | null, likelihood: RiskScore | null) {
  if (!severity || !likelihood) return { level: "—", label: "Not rated", tone: "muted" };
  const product = severity * likelihood;
  if (product <= 2) return { level: "I", label: "Low", tone: "low" };
  if (product <= 4) return { level: "II", label: "Moderate", tone: "moderate" };
  if (product === 6) return { level: "III", label: "High", tone: "high" };
  return { level: "IV", label: "Critical", tone: "critical" };
}

export { enContent } from "./content/en";
export { enContent as messages } from "./content/en";
import { enContent } from "./content/en";
export const roundMeta = enContent.rounds satisfies Record<
  Round,
  { eyebrow: string; title: string; question: string }
>;

export type WorkflowGate = { allowed: true } | { allowed: false; reason: string };

export function gateForRound(session: SessionState, target: Round): WorkflowGate {
  if (target === 0) return { allowed: true };
  if (target === 1) {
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

export function gateForCompletion(session: SessionState): WorkflowGate {
  const roundFour = gateForRound(session, 4);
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

export function canTransitionImageStatus(from: ImageStatus, to: ImageStatus) {
  if (from === to) return true;
  const transitions: Record<ImageStatus, readonly ImageStatus[]> = {
    pending: ["generating"],
    generating: ["pending", "ready", "failed"],
    ready: ["pending", "generating"],
    failed: ["pending", "generating"],
  };
  return transitions[from].includes(to);
}

export * from "./contracts";
export * from "./events";
export * from "./imagePrompt";
