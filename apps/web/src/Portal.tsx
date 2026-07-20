import {
  buildPracticalActionText,
  buildScenarioAltText,
  controlLabels,
  type DashboardData,
  enContent,
  getDeterministicFeedback,
  getEnContent,
  getWorkflowSequence,
  getWorkflowStepLabel,
  type Round,
  riskBand,
  roundMeta,
  type SessionMode,
  type SessionState,
  type SessionSummary,
  type TeamSummary,
} from "@kytlab/shared";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  FileText,
  Image,
  ImagePlus,
  Loader2,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { SessionApp, useDialogFocus } from "./App";

type User = { id: string; name: string; email: string };
type TeamRoster = {
  id: string;
  name: string;
  viewerRole: "owner" | "member";
  members: Array<{
    id: string;
    name: string;
    role: "owner" | "member";
    isViewer: boolean;
  }>;
};
type Task = {
  id: string;
  title: string;
  situation: string;
  background: string;
  location: string;
  people: string;
  tools: string;
  notes: string;
  visualStyle?: "illustration" | "photorealistic" | "training_render";
  imageUrl: string | null;
  imageStatus: "pending" | "generating" | "ready" | "failed";
  imageVersion?: number;
  imageError?: string | null;
  sourceImageUrl?: string | null;
  sourceImageName?: string | null;
  shareToken?: string;
  shared?: boolean;
  sessions?: Array<{
    id: string;
    title: string;
    status: string;
    currentRound?: number;
    mode?: SessionMode;
    workflowVersion?: number;
    team: { name: string };
  }>;
};
type LibraryScenario = Task & { industry: string; modelAnswers: unknown };

const countLabel = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

const fallbackTemplates: LibraryScenario[] = [
  {
    id: "template-forklift",
    title: "Forklift operation in a warehouse",
    situation:
      "A loaded forklift travels through an aisle shared with pedestrians, and the load restricts the operator’s forward view.",
    background: "",
    location: "",
    people: "",
    tools: "",
    notes: "",
    visualStyle: "illustration",
    imageUrl: null,
    imageStatus: "pending",
    industry: "Logistics",
    modelAnswers: {},
  },
  {
    id: "template-scaffold",
    title: "Exterior work from a scaffold",
    situation:
      "A worker paints an exterior wall from a scaffold where materials are stored near the platform edge.",
    background: "",
    location: "",
    people: "",
    tools: "",
    notes: "",
    visualStyle: "illustration",
    imageUrl: null,
    imageStatus: "pending",
    industry: "Construction",
    modelAnswers: {},
  },
  {
    id: "template-transfer",
    title: "Transfer from bed to wheelchair",
    situation:
      "A care worker helps a person move from a bed to a wheelchair in a compact patient room.",
    background: "",
    location: "",
    people: "",
    tools: "",
    notes: "",
    visualStyle: "illustration",
    imageUrl: null,
    imageStatus: "pending",
    industry: "Care work",
    modelAnswers: {},
  },
];

const request = async <T,>(path: string, options?: RequestInit): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "include",
      headers:
        options?.body instanceof FormData ? undefined : { "Content-Type": "application/json" },
      ...options,
    });
  } catch {
    throw new Error(
      "KYTLab cannot reach the API. Check that the local services are running, then try again.",
    );
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(new Error(data.error ?? "Request failed"), {
      status: response.status,
    });
  return data as T;
};

const clampRound = (value: number): Round =>
  (value >= 0 && value <= 4 ? Math.trunc(value) : 0) as Round;

const legacyReportControlLabels: typeof controlLabels = {
  equipment: "Engineering / equipment",
  procedure: "Work procedure",
  signage: "Signs and markings",
  training: "Training and competency",
  ppe: "Personal protective equipment",
  call: "Verification and verbal callout",
  isolation: "Isolation / restricted access",
  other: "Other",
};

const aiSuggestionLabels: Record<string, string> = {
  round_review: "Step review",
  hazard_review: "Hazard statement check",
  measure_rewrite: "Control action check",
  goal_rewrite: "Action goal check",
  commitment_candidates: "Team commitment suggestions",
  callout_candidates: "Point-and-call suggestions",
  session_review: "Completed session review",
};

const sessionStageLabel = (
  session: Pick<SessionSummary, "currentRound" | "mode" | "workflowVersion" | "status">,
) => {
  if (session.status === "completed") return "Completed";
  if (session.status === "archived") return "Archived";
  return getWorkflowStepLabel(
    clampRound(session.currentRound),
    session.mode ?? "standard",
    session.workflowVersion ?? 1,
  );
};

const firstOwnedOrAvailableTeamId = (teams: TeamSummary[]) =>
  teams.find((team) => team.role === "owner")?.id ?? teams[0]?.id ?? "";

const go = (path: string) => {
  history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
};

const replace = (path: string) => {
  history.replaceState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
};

function Brand({ link = true }: { link?: boolean }) {
  const content = (
    <>
      <span className="brand-mark">
        <span />
      </span>
      <span>
        kyt<span>lab</span>
      </span>
    </>
  );
  return link ? (
    <a
      className="brand portal-brand"
      href="/"
      onClick={(event) => {
        event.preventDefault();
        go("/");
      }}
    >
      {content}
    </a>
  ) : (
    <div className="brand">{content}</div>
  );
}

function ThemeButton() {
  const [theme, setTheme] = useState(() => localStorage.getItem("kyt-theme") ?? "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("kyt-theme", theme);
  }, [theme]);
  return (
    <button
      className="icon-button"
      aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
    >
      {theme === "light" ? <Moon /> : <Sun />}
    </button>
  );
}

function PortalHeader({ user, onSignOut }: { user?: User | null; onSignOut?: () => void }) {
  return (
    <header className="portal-header">
      <Brand />
      <nav aria-label="Main navigation">
        {user && (
          <>
            <a
              href="/scenarios"
              onClick={(event) => {
                event.preventDefault();
                go("/scenarios");
              }}
            >
              Scenario library
            </a>
            <a
              href="/reference"
              onClick={(event) => {
                event.preventDefault();
                go("/reference");
              }}
            >
              Method guide
            </a>
          </>
        )}
      </nav>
      <div className="portal-header-actions">
        <ThemeButton />
        {user ? (
          <>
            <span className="user-chip">{user.name}</span>
            <button className="button ghost" onClick={onSignOut}>
              <LogOut /> Sign out
            </button>
          </>
        ) : (
          <button className="button secondary" onClick={() => go("/login")}>
            Sign in
          </button>
        )}
      </div>
    </header>
  );
}

function Busy({ label = "Loading KYTLab…" }: { label?: string }) {
  return (
    <div className="loading-screen">
      <Brand link={false} />
      <Loader2 className="spin" />
      <p>{label}</p>
    </div>
  );
}
function ErrorPanel({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="portal-empty">
      <AlertTriangle />
      <h2>Something needs attention</h2>
      <p>{message}</p>
      {retry && (
        <button className="button primary" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

const GUIDE_DISABLED_KEY = "kyt-scenario-guide-disabled";

const tutorialSteps = [
  {
    eyebrow: "Step 1 of 3",
    title: "Name the work",
    body: "Use the activity your team would say aloud.",
    example: "Forklift operation in a warehouse",
    focusId: "scenario-title",
  },
  {
    eyebrow: "Step 2 of 3",
    title: "Describe the situation",
    body: "Say what is happening and what the team should notice.",
    example: "A loaded forklift travels through an aisle shared with pedestrians.",
    focusId: "scenario-situation",
  },
  {
    eyebrow: "Step 3 of 3",
    title: "Choose an image starting point",
    body: "Choose a style, then generate from text or add an existing image.",
    example: "Review the result before the first step.",
    focusId: "scenario-title",
  },
] as const;

function ScenarioTutorial({
  open,
  onClose,
  disableAutomatic,
  onDisableAutomaticChange,
}: {
  open: boolean;
  onClose: (focusId?: string) => void;
  disableAutomatic: boolean;
  onDisableAutomaticChange: (disabled: boolean) => void;
}) {
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismiss = useCallback(() => onClose(), [onClose]);
  useDialogFocus(dialogRef, dismiss, open);
  useEffect(() => {
    if (open) setStep(0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const background = Array.from(
      document.querySelectorAll<HTMLElement>(".portal-page > header, .portal-page > main"),
    );
    for (const element of background) element.inert = true;
    return () => {
      for (const element of background) element.inert = false;
    };
  }, [open]);
  if (!open) return null;
  const current = tutorialSteps[step];
  return (
    <div
      className="modal-backdrop tutorial-backdrop"
      role="presentation"
      onMouseDown={(event) => event.currentTarget === event.target && onClose()}
    >
      <div
        className="tutorial-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scenario-tutorial-title"
        aria-describedby="scenario-tutorial-description"
      >
        <header>
          <span>
            <BookOpen /> Guided setup
          </span>
          <button className="icon-button" onClick={() => onClose()} aria-label="Close setup guide">
            <X />
          </button>
        </header>
        <section className="tutorial-progress" aria-label={`Step ${step + 1} of 3`}>
          {tutorialSteps.map((item, index) => (
            <span key={item.title} className={index <= step ? "active" : ""} />
          ))}
        </section>
        <div className="tutorial-content">
          <small>{current.eyebrow}</small>
          <h2 id="scenario-tutorial-title">{current.title}</h2>
          <p id="scenario-tutorial-description">{current.body}</p>
          <blockquote>{current.example}</blockquote>
          <label className="tutorial-preference">
            <input
              type="checkbox"
              checked={disableAutomatic}
              onChange={(event) => onDisableAutomaticChange(event.target.checked)}
            />
            Don’t show automatically
          </label>
        </div>
        <footer>
          <button className="button ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </button>
          {step < tutorialSteps.length - 1 ? (
            <button className="button primary" onClick={() => setStep(step + 1)}>
              Next step
            </button>
          ) : (
            <button className="button primary" onClick={() => onClose("scenario-title")}>
              Start
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function PublicLanding() {
  const standardContent = getEnContent("standard", 2);
  return (
    <div className="portal-page">
      <PortalHeader />
      <main className="landing">
        <section className="landing-hero">
          <div>
            <span className="section-kicker">
              <ShieldCheck /> KYT (KIKEN YOCHI TRAINING) LAB
            </span>
            <h1>
              Education that
              <br />
              <em>saves lives.</em>
            </h1>
            <p>
              KYT (Kiken Yochi Training) is the Japanese team practice of seeing the work,
              anticipating danger, and acting together — before work begins. It belongs to the
              training culture that cut Japan’s workplace deaths by nearly 90%.
            </p>
            <div className="hero-actions">
              <button className="button primary large" onClick={() => go("/register")}>
                Create your workspace
              </button>
              <button className="button secondary large" onClick={() => go("/reference")}>
                Explore the method
              </button>
            </div>
          </div>
          <div className="hero-field-card">
            <img
              src="/worksite-realistic.webp"
              alt="Realistic warehouse worksite training scenario showing a forklift and pedestrian hazards."
            />
            <div>
              <span>FIELD GUIDE · LIVE SESSION</span>
              <b>What dangers are hidden here?</b>
              <p>
                Mark the scene, build a cause-and-outcome sentence, and decide what your team will
                do.
              </p>
            </div>
          </div>
        </section>
        <section className="proof-strip" aria-label="Why safety education matters">
          <article>
            <b>2.9M</b>
            <small>THE STAKES · WORLDWIDE</small>
            <p>
              Workers die from work-related causes every year, and 395 million more are injured
              (ILO, 2023). Safety education is education that saves lives.
            </p>
          </article>
          <article>
            <b>−89%</b>
            <small>JAPAN’S PROOF · SINCE 1961</small>
            <p>
              Japan’s workplace deaths fell from 6,712 in 1961 to 746 in 2024 (MHLW). Behind the
              curve is daily, participatory training — KYT since 1974.
            </p>
          </article>
          <article>
            <b>×⅓</b>
            <small>THE HABIT CAN TRAVEL</small>
            <p>
              Japan’s occupational fatality rate is roughly one-third of the US rate. KYT Lab brings
              the practice beyond language and borders.
            </p>
          </article>
        </section>
        <section className="method-strip" aria-label="Basic Four-Round KYT method">
          <article
            className="preparation-step"
            style={{ background: "var(--bg)", borderRight: "3px solid var(--line-strong)" }}
          >
            <span>PREP</span>
            <small>BEFORE THE FOUR ROUNDS</small>
            <h2>{standardContent.rounds[0].title}</h2>
            <p>{standardContent.rounds[0].question}</p>
          </article>
          {([1, 2, 3, 4] as const).map((round) => (
            <article key={round}>
              <span>{round}</span>
              <small>ROUND {round}</small>
              <h2>{standardContent.rounds[round].title}</h2>
              <p>{standardContent.rounds[round].question}</p>
            </article>
          ))}
        </section>
        <section className="principles">
          <div>
            <span className="section-kicker">
              <Sparkles /> Human-led intelligence
            </span>
            <h2>
              AI proposes.
              <br />
              People decide.
            </h2>
          </div>
          <p>
            AI suggestions are advisory; KYT does not replace site checks, work procedures, risk
            assessment, supervision, or legal requirements.
          </p>
        </section>
      </main>
    </div>
  );
}

function LoginPage({
  onAuthenticated,
  next = "/",
}: {
  onAuthenticated: (user: User) => void;
  next?: string;
}) {
  const initialSignUp =
    location.pathname === "/register" ||
    new URLSearchParams(location.search).get("mode") === "signup";
  const signUp = initialSignUp;
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const path = signUp ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
      await request(path, {
        method: "POST",
        body: JSON.stringify(signUp ? { name, email, password } : { email, password }),
      });
      const result = await request<{ user: User }>("/api/me");
      onAuthenticated(result.user);
      const destination = next.startsWith("/") ? next : "/";
      const destinationUrl = new URL(destination, location.origin);
      const isInvitation =
        /^\/(sessions|tasks)\/[^/]+$/.test(destinationUrl.pathname) &&
        Boolean(destinationUrl.searchParams.get("t"));
      // A newly-created identity cannot own a private destination left behind
      // by the previous public demo. Keep real invitations, but start all other
      // new accounts in their own workspace.
      go(signUp && !isInvitation ? "/" : destination);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-page">
      <PortalHeader />
      <main>
        <section className="auth-story">
          <span className="section-kicker">
            <ShieldCheck /> FIELD GUIDE ACCESS
          </span>
          <h1>Bring the team into the conversation.</h1>
          <p>Prepare a scenario, guide the Basic Four-Round KYT method, and keep a clear record.</p>
          <ol>
            <li>Describe at least three hazards</li>
            <li>Choose one priority hazard</li>
            <li>Develop 2–3 control actions</li>
            <li>Set one team action goal and point-and-call</li>
          </ol>
        </section>
        <section className="auth-card">
          <div>
            <small>{signUp ? "CREATE ACCOUNT" : "WELCOME BACK"}</small>
            <h2>{signUp ? "Start your KYT workspace" : "Sign in to KYTLab"}</h2>
            <p>
              {signUp
                ? "Use at least eight characters for your password."
                : "Continue to your teams and training sessions."}
            </p>
          </div>
          <form onSubmit={submit}>
            {signUp && (
              <label>
                Full name
                <input
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <div className="auth-password-field">
              <label htmlFor="auth-password">Password</label>
              <span className="password-field">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={signUp ? "new-password" : "current-password"}
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Conceal entered value" : "Reveal entered value"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </div>
            {error && (
              <p className="form-error" role="alert">
                <AlertTriangle />
                {error}
              </p>
            )}
            <button className="button primary large" disabled={busy}>
              {busy ? <Loader2 className="spin" /> : <ShieldCheck />}
              {signUp ? "Create account" : "Sign in"}
            </button>
          </form>
          <button
            className="auth-switch"
            onClick={() => {
              const destination = new URLSearchParams(location.search).get("next");
              const target = signUp ? "/login" : "/register";
              go(destination ? `${target}?next=${encodeURIComponent(destination)}` : target);
              setError("");
            }}
          >
            {signUp ? "Already have an account? Sign in" : "New to KYTLab? Create an account"}
          </button>
        </section>
      </main>
    </div>
  );
}

function Dashboard({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [routeNotice, setRouteNotice] = useState(
    () => sessionStorage.getItem("kyt-route-notice") ?? "",
  );
  const [teamName, setTeamName] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberTeamId, setMemberTeamId] = useState("");
  const [rosterTeamId, setRosterTeamId] = useState("");
  const [teamBusy, setTeamBusy] = useState<"create" | "member" | "">("");
  const [teamNotice, setTeamNotice] = useState("");
  const load = useCallback(
    () =>
      request<DashboardData>("/api/dashboard")
        .then((dashboard) => {
          setData(dashboard);
          const ownedTeams = dashboard.teams.filter((team) => team.role === "owner");
          setMemberTeamId((value) =>
            ownedTeams.some((team) => team.id === value) ? value : (ownedTeams[0]?.id ?? ""),
          );
          setError("");
        })
        .catch((reason) =>
          setError(reason instanceof Error ? reason.message : "Could not load the dashboard"),
        ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (routeNotice) sessionStorage.removeItem("kyt-route-notice");
  }, [routeNotice]);
  const createTeam = async (event: FormEvent) => {
    event.preventDefault();
    if (!teamName.trim()) return;
    setTeamBusy("create");
    setTeamNotice("");
    try {
      await request("/api/teams", {
        method: "POST",
        body: JSON.stringify({ name: teamName }),
      });
      setTeamName("");
      await load();
      setTeamNotice("Team created.");
    } catch {
      setError("Could not create the team. Check your connection, then try again.");
    } finally {
      setTeamBusy("");
    }
  };
  const addMember = async (event: FormEvent) => {
    event.preventDefault();
    if (!memberEmail || !memberTeamId) return;
    setTeamBusy("member");
    setTeamNotice("");
    try {
      const result = await request<{ added: boolean }>(`/api/teams/${memberTeamId}/members`, {
        method: "POST",
        body: JSON.stringify({ email: memberEmail }),
      });
      setMemberEmail("");
      setError("");
      await load();
      setTeamNotice(result.added ? "Member added." : "This person is already a member.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add the team member");
    } finally {
      setTeamBusy("");
    }
  };
  if (!data && !error) return <Busy label="Preparing your field guide…" />;
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="dashboard-page">
        <section className="dashboard-intro">
          <div>
            <span className="section-kicker">YOUR FIELD GUIDE</span>
            <h1>Good to see you, {user.name.split(" ")[0]}.</h1>
            <p>Prepare a scenario or continue a Basic Four-Round KYT session.</p>
          </div>
          <button className="button primary large" onClick={() => go("/tasks/new")}>
            <Plus /> Prepare a scenario
          </button>
        </section>
        {routeNotice && (
          <div className="route-notice" role="status">
            <AlertTriangle />
            <span>
              <b>Scenario link unavailable</b>
              {routeNotice}
            </span>
            <button className="button secondary" onClick={() => go("/scenarios")}>
              Browse library
            </button>
            <button
              className="icon-button"
              aria-label="Dismiss scenario notice"
              onClick={() => setRouteNotice("")}
            >
              <X />
            </button>
          </div>
        )}
        {error && <ErrorPanel message={error} retry={load} />}
        {data && (
          <>
            <section className="dashboard-grid">
              <article className="dashboard-block sessions-block">
                <header>
                  <div>
                    <small>RECENT WORK</small>
                    <h2>Recent sessions</h2>
                  </div>
                  <button className="text-button" onClick={() => go("/sessions")}>
                    View all
                  </button>
                </header>
                {data.sessions.length ? (
                  <div className="dashboard-list">
                    {data.sessions.map((session) => (
                      <button key={session.id} onClick={() => go(`/sessions/${session.id}`)}>
                        <span className={`status-dot ${session.status}`} />
                        <span>
                          <b>{session.title}</b>
                          <small>
                            {session.teamName} · {sessionStageLabel(session)} ·{" "}
                            {countLabel(session.participantCount, "participant")}
                          </small>
                        </span>
                        <strong>Open →</strong>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="small-empty">
                    <ClipboardList />
                    <p>No sessions yet. Start one from a ready scenario.</p>
                  </div>
                )}
              </article>
              <article className="dashboard-block">
                <header>
                  <div>
                    <small>REUSABLE</small>
                    <h2>Training scenarios</h2>
                  </div>
                  <button className="text-button" onClick={() => go("/tasks/new")}>
                    <Plus /> New
                  </button>
                  <button className="text-button" onClick={() => go("/my-scenarios")}>
                    View all
                  </button>
                </header>
                {data.tasks.length ? (
                  <div className="scenario-mini-grid">
                    {data.tasks.map((task) => (
                      <button key={task.id} onClick={() => go(`/tasks/${task.id}`)}>
                        {task.imageUrl ? (
                          <img src={task.imageUrl} alt="" />
                        ) : (
                          <span className="image-placeholder">
                            <Image />
                          </span>
                        )}
                        <span>
                          <b>{task.title}</b>
                          <small>
                            {task.imageStatus} · {countLabel(task.sessionCount, "session")}
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="small-empty">
                    <Image />
                    <p>Create or copy a scenario from the library.</p>
                  </div>
                )}
              </article>
            </section>
            <section className="teams-panel">
              <header>
                <div>
                  <small>COLLABORATION</small>
                  <h2>Your teams</h2>
                  <p>
                    Open a team to check members. New coworkers can join through a session invite.
                  </p>
                </div>
              </header>
              <div className="team-chips">
                {data.teams.length ? (
                  data.teams.map((team) => (
                    <button
                      key={team.id}
                      type="button"
                      onClick={() => setRosterTeamId(team.id)}
                      aria-label={`View members of ${team.name}`}
                    >
                      <Users />
                      <b>{team.name}</b>
                      <small>
                        {countLabel(team.memberCount, "member")} · {team.role}
                      </small>
                      <strong>View members</strong>
                    </button>
                  ))
                ) : (
                  <div className="team-start-fallback" role="status">
                    <AlertTriangle />
                    <span>
                      <b>Your starter team is not available yet.</b>
                      <small>Check again. If setup did not finish, create a team below.</small>
                    </span>
                    <button className="button secondary" onClick={load}>
                      <RefreshCw /> Check again
                    </button>
                  </div>
                )}
              </div>
              <div className="team-forms">
                {teamNotice && (
                  <p className="team-notice" role="status">
                    <CheckCircle2 /> {teamNotice}
                  </p>
                )}
                <form onSubmit={createTeam}>
                  <input
                    aria-label="New team name"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Create a team…"
                    maxLength={100}
                  />
                  <button
                    className="button secondary"
                    disabled={!teamName.trim() || Boolean(teamBusy)}
                  >
                    {teamBusy === "create" ? <Loader2 className="spin" /> : <Plus />} Add team
                  </button>
                </form>
                {data.teams.some((team) => team.role === "owner") && (
                  <form onSubmit={addMember}>
                    <select
                      aria-label="Team for new member"
                      value={memberTeamId}
                      onChange={(event) => setMemberTeamId(event.target.value)}
                      required
                    >
                      <option value="">Choose team…</option>
                      {data.teams
                        .filter((team) => team.role === "owner")
                        .map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="email"
                      aria-label="Registered member email"
                      value={memberEmail}
                      onChange={(event) => setMemberEmail(event.target.value)}
                      placeholder="Registered member email…"
                      required
                    />
                    <button
                      className="button secondary"
                      disabled={!memberTeamId || !memberEmail || Boolean(teamBusy)}
                    >
                      {teamBusy === "member" ? <Loader2 className="spin" /> : <Users />} Add member
                    </button>
                  </form>
                )}
              </div>
            </section>
            <TeamRosterModal teamId={rosterTeamId} onClose={() => setRosterTeamId("")} />
          </>
        )}
      </main>
    </div>
  );
}

function SessionsPage({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [items, setItems] = useState<SessionSummary[]>([]);
  const [filter, setFilter] = useState<"all" | "active" | "completed" | "archived">("all");
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    return request<{ items: SessionSummary[] }>("/api/sessions?limit=100")
      .then((result) => setItems(result.items))
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "Could not load sessions."),
      );
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const visible = filter === "all" ? items : items.filter((item) => item.status === filter);
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="collection-page">
        <button className="back-link" onClick={() => go("/")}>
          <ArrowLeft /> Dashboard
        </button>
        <header>
          <div>
            <span className="section-kicker">TRAINING RECORDS</span>
            <h1>Sessions</h1>
          </div>
          <select
            aria-label="Filter sessions"
            value={filter}
            onChange={(event) => setFilter(event.target.value as typeof filter)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="completed">Completed</option>
            <option value="archived">Archived</option>
          </select>
        </header>
        {error ? (
          <ErrorPanel message={error} retry={load} />
        ) : (
          <section className="dashboard-block sessions-block collection-list">
            {visible.length ? (
              <div className="dashboard-list">
                {visible.map((session) => (
                  <button key={session.id} onClick={() => go(`/sessions/${session.id}`)}>
                    <span className={`status-dot ${session.status}`} />
                    <span>
                      <b>{session.title}</b>
                      <small>
                        {session.teamName} · {sessionStageLabel(session)} ·{" "}
                        {countLabel(session.participantCount, "participant")}
                      </small>
                    </span>
                    <strong>Open →</strong>
                  </button>
                ))}
              </div>
            ) : (
              <div className="small-empty">
                <ClipboardList />
                <p>No sessions match this filter.</p>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

function MyScenariosPage({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [items, setItems] = useState<Task[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    return request<{ items: Task[] }>("/api/tasks?limit=100")
      .then((result) => setItems(result.items))
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "Could not load scenarios."),
      );
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const normalized = query.trim().toLowerCase();
  const visible = normalized
    ? items.filter((item) => `${item.title} ${item.situation}`.toLowerCase().includes(normalized))
    : items;
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="collection-page">
        <button className="back-link" onClick={() => go("/")}>
          <ArrowLeft /> Dashboard
        </button>
        <header>
          <div>
            <span className="section-kicker">REUSABLE</span>
            <h1>Your scenarios</h1>
          </div>
          <input
            aria-label="Search scenarios"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search scenarios…"
          />
          <button className="button primary" onClick={() => go("/tasks/new")}>
            <Plus /> New scenario
          </button>
        </header>
        {error ? (
          <ErrorPanel message={error} retry={load} />
        ) : (
          <div className="my-scenarios-grid">
            {visible.map((task) => (
              <button key={task.id} onClick={() => go(`/tasks/${task.id}`)}>
                {task.imageUrl ? (
                  <img src={task.imageUrl} alt="" />
                ) : (
                  <span className="image-placeholder">
                    <Image />
                  </span>
                )}
                <span>
                  <b>{task.title}</b>
                  <small>{task.imageStatus}</small>
                  <p>{task.situation}</p>
                </span>
              </button>
            ))}
            {!visible.length && (
              <div className="small-empty">
                <Image />
                <p>No scenarios match your search.</p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function TeamRosterModal({ teamId, onClose }: { teamId: string; onClose: () => void }) {
  const [roster, setRoster] = useState<TeamRoster | null>(null);
  const [error, setError] = useState("");
  const [removingId, setRemovingId] = useState("");
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose, Boolean(teamId));
  const loadRoster = useCallback(() => {
    if (!teamId) return;
    setRoster(null);
    setError("");
    request<TeamRoster>(`/api/teams/${teamId}/members`)
      .then(setRoster)
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : "Could not load team members."),
      );
  }, [teamId]);
  useEffect(() => {
    if (!teamId) {
      setRoster(null);
      setError("");
      return;
    }
    loadRoster();
  }, [loadRoster, teamId]);
  if (!teamId) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="team-roster-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-roster-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <small>TEAM</small>
            <h2 id="team-roster-title">{roster?.name ?? "Team members"}</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            aria-label="Close team members"
          >
            <X />
          </button>
        </header>
        {error ? (
          <ErrorPanel message={error} retry={loadRoster} />
        ) : roster ? (
          <div className="team-roster-list">
            {roster.members.map((member) => (
              <div key={member.id}>
                <span aria-hidden="true">{member.name.trim().charAt(0).toUpperCase()}</span>
                <b>{member.name}</b>
                {member.isViewer && <em>You</em>}
                <small>{member.role === "owner" ? "Owner" : "Member"}</small>
                {roster.viewerRole === "owner" && member.role === "member" && (
                  <button
                    type="button"
                    className="text-button danger-text"
                    disabled={removingId === member.id}
                    onClick={async () => {
                      if (!window.confirm(`Remove ${member.name} from ${roster.name}?`)) return;
                      setRemovingId(member.id);
                      setError("");
                      try {
                        await request(`/api/teams/${teamId}/members/${member.id}`, {
                          method: "DELETE",
                        });
                        await loadRoster();
                      } catch (reason) {
                        setError(
                          reason instanceof Error ? reason.message : "Could not remove the member.",
                        );
                      } finally {
                        setRemovingId("");
                      }
                    }}
                  >
                    {removingId === member.id ? "Removing…" : "Remove"}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <Busy label="Loading members…" />
        )}
      </section>
    </div>
  );
}

function TemplatePicker({
  open,
  templates,
  onChoose,
  onClose,
}: {
  open: boolean;
  templates: LibraryScenario[];
  onChoose: (template: LibraryScenario) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, onClose, open);
  if (!open) return null;
  return (
    <div className="modal-backdrop template-backdrop" role="presentation">
      <div
        className="template-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-picker-title"
      >
        <header>
          <div>
            <small>QUICK START</small>
            <h2 id="template-picker-title">Choose a scenario template</h2>
          </div>
          <button className="icon-button" aria-label="Close template picker" onClick={onClose}>
            <X />
          </button>
        </header>
        <div className="template-options">
          {templates.map((template) => (
            <button key={template.id} type="button" onClick={() => onChoose(template)}>
              {template.imageUrl ? <img src={template.imageUrl} alt="" /> : <Image />}
              <span>
                <small>{template.industry}</small>
                <b>{template.title}</b>
                <p>{template.situation}</p>
              </span>
            </button>
          ))}
          {!templates.length && <p>No templates are available yet.</p>}
        </div>
      </div>
    </div>
  );
}

function ScenarioForm({
  existing,
  templates = [],
  onSaved,
  onCancel,
}: {
  existing?: Task;
  templates?: LibraryScenario[];
  onSaved: (task: Task) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState<Partial<Task>>(existing ?? {});
  const [sourceImage, setSourceImage] = useState<File | null>(null);
  const [sourcePreview, setSourcePreview] = useState<string | null>(
    existing?.sourceImageUrl ?? null,
  );
  const [serverSourceRemoved, setServerSourceRemoved] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imageInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!sourceImage) {
      setSourcePreview(serverSourceRemoved ? null : (existing?.sourceImageUrl ?? null));
      return;
    }
    const preview = URL.createObjectURL(sourceImage);
    setSourcePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [sourceImage, existing?.sourceImageUrl, serverSourceRemoved]);
  const chooseImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Choose a PNG, JPEG, or WebP image.");
      event.target.value = "";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Choose an image that is 10 MB or smaller.");
      event.target.value = "";
      return;
    }
    setError("");
    setSourceImage(file);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    let saved: Task | undefined;
    try {
      saved = await request<Task>(existing ? `/api/tasks/${existing.id}` : "/api/tasks", {
        method: existing ? "PATCH" : "POST",
        body: JSON.stringify({
          ...values,
          ...(!existing && sourceImage ? { deferImageGeneration: true } : {}),
        }),
      });
      if (sourceImage) {
        const upload = new FormData();
        upload.append("image", sourceImage);
        saved = await request<Task>(`/api/tasks/${saved.id}/source-image`, {
          method: "POST",
          body: upload,
        });
        await request(`/api/tasks/${saved.id}/generate-image`, { method: "POST" });
        saved = { ...saved, imageStatus: "generating" };
      } else if (existing?.sourceImageUrl && serverSourceRemoved) {
        await request(`/api/tasks/${saved.id}/source-image`, { method: "DELETE" });
        saved = { ...saved, sourceImageUrl: null, sourceImageName: null };
      }
      onSaved(saved);
    } catch (reason) {
      if (saved && !existing) {
        sessionStorage.setItem(
          "kyt-route-notice",
          "The scenario was saved, but its illustration did not finish. Retry image generation from the scenario page.",
        );
        onSaved(saved);
      } else {
        setError(reason instanceof Error ? reason.message : "Could not save the scenario");
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="scenario-form" onSubmit={submit}>
      {!existing && (
        <div className="scenario-start wide">
          <div>
            <small>OPTIONAL</small>
            <b>Need a starting point?</b>
          </div>
          <button type="button" className="button secondary" onClick={() => setTemplateOpen(true)}>
            <FileText /> Start from a template
          </button>
        </div>
      )}
      <div className="scenario-field wide">
        <label htmlFor="scenario-title">Work activity</label>
        <input
          id="scenario-title"
          value={String(values.title ?? "")}
          onChange={(event) => setValues({ ...values, title: event.target.value })}
          placeholder="Forklift operation in a warehouse"
          required
        />
      </div>
      <div className="scenario-field wide">
        <label htmlFor="scenario-situation">Situation description</label>
        <textarea
          id="scenario-situation"
          value={String(values.situation ?? "")}
          onChange={(event) => setValues({ ...values, situation: event.target.value })}
          placeholder="A loaded forklift travels through an aisle shared with pedestrians."
          required
        />
      </div>
      <details className="scenario-context wide" open={Boolean(existing)}>
        <summary>
          <span>
            <b>Work context</b>
            <small>Recommended for a more accurate scenario</small>
          </span>
          <strong>Optional</strong>
        </summary>
        <div>
          <label>
            Work area
            <input
              value={String(values.location ?? "")}
              onChange={(event) => setValues({ ...values, location: event.target.value })}
              placeholder="Warehouse loading aisle"
              maxLength={500}
            />
          </label>
          <label>
            People and roles
            <input
              value={String(values.people ?? "")}
              onChange={(event) => setValues({ ...values, people: event.target.value })}
              placeholder="Forklift operator and spotter"
              maxLength={500}
            />
          </label>
          <label>
            Equipment or materials
            <textarea
              value={String(values.tools ?? "")}
              onChange={(event) => setValues({ ...values, tools: event.target.value })}
              placeholder="Forklift, pallet, marked pedestrian route"
              maxLength={1000}
            />
          </label>
          <label>
            Conditions or changes
            <textarea
              value={String(values.background ?? "")}
              onChange={(event) => setValues({ ...values, background: event.target.value })}
              placeholder="Busy shift; temporary materials narrow the aisle"
              maxLength={3000}
            />
          </label>
          <label className="wide">
            Required rules or exclusions
            <textarea
              value={String(values.notes ?? "")}
              onChange={(event) => setValues({ ...values, notes: event.target.value })}
              placeholder="Do not assume controls that are not visible or stated"
              maxLength={2000}
            />
          </label>
        </div>
      </details>
      <div className="scenario-style-field wide">
        <label htmlFor="scenario-visual-style">Visual style</label>
        <select
          id="scenario-visual-style"
          value={values.visualStyle ?? "illustration"}
          onChange={(event) =>
            setValues({
              ...values,
              visualStyle: event.target.value as NonNullable<Task["visualStyle"]>,
            })
          }
        >
          <option value="illustration">Safety illustration (recommended)</option>
          <option value="photorealistic">Photorealistic</option>
          <option value="training_render">3D training render</option>
        </select>
        <small>Comic-style simplification keeps attention on the work and hazards.</small>
      </div>
      <section className="reference-image-field wide">
        <div>
          <span className="reference-image-icon">
            <ImagePlus />
          </span>
          <span>
            <b id="reference-image-title">Use an existing image</b>
            <small>Optional · PNG, JPEG, or WebP · up to 10 MB</small>
          </span>
        </div>
        <input
          ref={imageInputRef}
          className="sr-only"
          type="file"
          aria-label="Use an existing image"
          accept="image/png,image/jpeg,image/webp"
          onChange={chooseImage}
        />
        {sourcePreview ? (
          <div className="reference-image-preview">
            <img src={sourcePreview} alt="Reference for the generated worksite illustration" />
            <span>
              <b>{sourceImage?.name ?? existing?.sourceImageName ?? "Current reference image"}</b>
              <small>The generated scene will keep this image as its visual starting point.</small>
            </span>
            <button
              type="button"
              className="button secondary"
              onClick={() => imageInputRef.current?.click()}
            >
              Replace image
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={() => {
                if (existing?.sourceImageUrl) setServerSourceRemoved(true);
                setSourceImage(null);
                setSourcePreview(null);
                if (imageInputRef.current) imageInputRef.current.value = "";
              }}
            >
              Remove image
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="reference-image-drop"
            onClick={() => imageInputRef.current?.click()}
          >
            <ImagePlus />
            <span>
              <b>Add a reference image</b>
              <small>
                AI will adapt it to the situation instead of starting from a blank canvas.
              </small>
            </span>
          </button>
        )}
      </section>
      {error && (
        <p className="form-error wide" role="alert">
          <AlertTriangle />
          {error}
        </p>
      )}
      <div className="form-actions wide">
        <button type="button" className="button ghost" onClick={onCancel}>
          Cancel
        </button>
        <button className="button primary" disabled={busy}>
          {busy ? <Loader2 className="spin" /> : existing ? <CheckCircle2 /> : <Sparkles />}
          {existing ? "Save changes" : "Generate worksite illustration"}
        </button>
      </div>
      <TemplatePicker
        open={templateOpen}
        templates={templates}
        onClose={() => setTemplateOpen(false)}
        onChoose={(template) => {
          setValues({
            title: template.title,
            situation: template.situation,
            background: template.background,
            location: template.location,
            people: template.people,
            tools: template.tools,
            notes: template.notes,
            visualStyle: template.visualStyle ?? "illustration",
          });
          setTemplateOpen(false);
          window.requestAnimationFrame(() => document.getElementById("scenario-title")?.focus());
        }}
      />
    </form>
  );
}

function NewTaskPage({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [templates, setTemplates] = useState<LibraryScenario[]>([]);
  const [disableAutomaticGuide, setDisableAutomaticGuide] = useState(
    () => localStorage.getItem(GUIDE_DISABLED_KEY) === "true",
  );
  const [showTutorial, setShowTutorial] = useState(
    () =>
      new URLSearchParams(location.search).get("tutorial") === "1" &&
      localStorage.getItem(GUIDE_DISABLED_KEY) !== "true",
  );
  useEffect(() => {
    request<LibraryScenario[]>("/api/scenarios")
      .then((items) => setTemplates(items.length ? items : fallbackTemplates))
      .catch(() => setTemplates(fallbackTemplates));
  }, []);
  const closeTutorial = useCallback((focusId?: string) => {
    setShowTutorial(false);
    const url = new URL(location.href);
    url.searchParams.delete("tutorial");
    history.replaceState({}, "", `${url.pathname}${url.search}`);
    if (focusId) window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
  }, []);
  const updateGuidePreference = useCallback((disabled: boolean) => {
    setDisableAutomaticGuide(disabled);
    localStorage.setItem(GUIDE_DISABLED_KEY, String(disabled));
  }, []);
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="form-page">
        <button className="back-link" onClick={() => go("/")}>
          <ArrowLeft /> Dashboard
        </button>
        <div className="form-page-heading">
          <div>
            <span className="section-kicker">
              <Image /> AI-ASSISTED PREPARATION
            </span>
            <h1>Prepare the training scenario</h1>
            <p>
              Name the work and describe the situation. AI will create a realistic, text-free
              illustration for discussion.
            </p>
          </div>
          <button className="button secondary" onClick={() => setShowTutorial(true)}>
            <BookOpen /> Show setup guide
          </button>
        </div>
        <ScenarioForm
          templates={templates}
          onSaved={(task) => go(`/tasks/${task.id}`)}
          onCancel={() => go("/")}
        />
        <div className="disclaimer">
          <ShieldCheck />
          <p>
            <b>Discussion material, not definitive evidence.</b> Review the illustration with the
            team before the first step.
          </p>
        </div>
      </main>
      <ScenarioTutorial
        open={showTutorial}
        onClose={closeTutorial}
        disableAutomatic={disableAutomaticGuide}
        onDisableAutomaticChange={updateGuidePreference}
      />
    </div>
  );
}

function TaskPage({ id, user, onSignOut }: { id: string; user: User; onSignOut: () => void }) {
  const [task, setTask] = useState<Task | null>(null);
  const [taskUnavailable, setTaskUnavailable] = useState(false);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [teamsLoaded, setTeamsLoaded] = useState(false);
  const [taskError, setTaskError] = useState("");
  const [teamsError, setTeamsError] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [editing, setEditing] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [shareCopied, setShareCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [sessionCreating, setSessionCreating] = useState(false);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [imageRetry, setImageRetry] = useState(0);
  const sharedToken = new URLSearchParams(location.search).get("t");
  const currentImageUrl = task?.imageUrl;
  const currentImageVersion = task?.imageVersion;
  const loadTask = useCallback(async () => {
    try {
      const current = await request<Task>(
        sharedToken
          ? `/api/tasks/${id}/shared?token=${encodeURIComponent(sharedToken)}`
          : `/api/tasks/${id}`,
      );
      if (location.pathname !== `/tasks/${id}`) return;
      setTask(current);
      setTaskUnavailable(false);
      setTaskError("");
    } catch (reason) {
      if (location.pathname !== `/tasks/${id}`) return;
      const status =
        typeof reason === "object" && reason && "status" in reason
          ? Number((reason as { status?: unknown }).status)
          : 0;
      if (!sharedToken && status === 404) {
        sessionStorage.setItem(
          "kyt-route-notice",
          "That private scenario may have been removed or may belong to another workspace. You have been returned to your dashboard.",
        );
        replace("/");
        return;
      }
      if (status === 404) {
        setTask(null);
        setTaskUnavailable(true);
        setTaskError("");
        return;
      }
      setTaskError(reason instanceof Error ? reason.message : "Could not load the scenario");
    }
  }, [id, sharedToken]);
  const loadTeams = useCallback(async () => {
    setTeamsLoaded(false);
    try {
      const dashboard = await request<DashboardData>("/api/dashboard");
      if (location.pathname !== `/tasks/${id}`) return;
      setTeams(dashboard.teams);
      setTeamId((value) =>
        dashboard.teams.some((team) => team.id === value)
          ? value
          : firstOwnedOrAvailableTeamId(dashboard.teams),
      );
      setTeamsError("");
      setTeamsLoaded(true);
    } catch {
      if (location.pathname !== `/tasks/${id}`) return;
      setTeamsError("Could not load your teams. Check your connection, then try again.");
    }
  }, [id]);
  useEffect(() => {
    loadTask();
    loadTeams();
  }, [loadTask, loadTeams]);
  useEffect(() => {
    if (currentImageUrl === undefined && currentImageVersion === undefined) return;
    setImageLoadFailed(false);
    setImageRetry(0);
  }, [currentImageUrl, currentImageVersion]);
  useEffect(() => {
    if (!task || !["pending", "generating"].includes(task.imageStatus)) return;
    const timer = setInterval(loadTask, 2000);
    return () => clearInterval(timer);
  }, [task, loadTask]);
  const createSession = async () => {
    setSessionError("");
    setSessionCreating(true);
    try {
      const state = await request<SessionState>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ taskId: id, teamId, mode: "standard" }),
      });
      go(`/sessions/${state.id}`);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not start the session.";
      setSessionError(`${message} Check the selected team, then try again.`);
    } finally {
      setSessionCreating(false);
    }
  };
  if (!task && !taskUnavailable && !taskError) return <Busy label="Loading scenario…" />;
  if (!task && taskUnavailable)
    return (
      <div className="portal-page">
        <PortalHeader user={user} onSignOut={onSignOut} />
        <main className="form-page">
          <div className="portal-empty">
            <AlertTriangle />
            <h1>This scenario is not available</h1>
            <p>
              It may have been removed, belong to another workspace, or need a complete invitation
              link.
            </p>
            <div className="form-actions">
              <button className="button primary" onClick={() => go("/")}>
                Open dashboard
              </button>
              <button className="button secondary" onClick={() => go("/scenarios")}>
                Browse scenario library
              </button>
              <button className="button ghost" onClick={loadTask}>
                Try this link again
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  if (!task && taskError)
    return (
      <div className="portal-page">
        <PortalHeader user={user} onSignOut={onSignOut} />
        <main className="form-page">
          <ErrorPanel message={taskError} retry={loadTask} />
        </main>
      </div>
    );
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="task-page">
        <button className="back-link" onClick={() => go("/")}>
          <ArrowLeft /> Dashboard
        </button>
        {taskError && (
          <p className="form-error" role="alert">
            <AlertTriangle />
            {taskError} Try loading the scenario again.
            <button className="text-button" onClick={loadTask}>
              Try again
            </button>
          </p>
        )}
        {teamsError && teams.length > 0 && !task?.shared && (
          <p className="form-error" role="alert">
            <AlertTriangle />
            {teamsError}
            <button className="text-button" onClick={loadTeams}>
              Try again
            </button>
          </p>
        )}
        {sessionError && (
          <p className="form-error" role="alert">
            <AlertTriangle />
            {sessionError}
          </p>
        )}
        {task &&
          (editing ? (
            <>
              <h1>Edit scenario</h1>
              <ScenarioForm
                existing={task}
                onSaved={(saved) => {
                  setTask({ ...task, ...saved });
                  setEditing(false);
                }}
                onCancel={() => setEditing(false)}
              />
            </>
          ) : (
            <>
              <section className="task-hero">
                <div className="task-image">
                  {task.imageUrl && !imageLoadFailed ? (
                    <img
                      src={`${task.imageUrl}${task.imageUrl.includes("?") ? "&" : "?"}v=${task.imageVersion ?? 0}&retry=${imageRetry}`}
                      alt={buildScenarioAltText(task)}
                      onError={() => setImageLoadFailed(true)}
                    />
                  ) : (
                    <div aria-live="polite">
                      {imageLoadFailed ? (
                        <AlertTriangle />
                      ) : (
                        <Loader2 className={task.imageStatus !== "failed" ? "spin" : ""} />
                      )}
                      <b>
                        {imageLoadFailed
                          ? "Illustration could not be displayed"
                          : task.imageStatus === "failed"
                            ? "Illustration failed"
                            : "Generating illustration…"}
                      </b>
                      <p>
                        {imageLoadFailed
                          ? "The image is ready, but the browser could not load it. Try again."
                          : task.imageStatus === "failed"
                            ? task.imageError
                            : "This may take up to one minute."}
                      </p>
                      {imageLoadFailed && (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => {
                            setImageRetry((value) => value + 1);
                            setImageLoadFailed(false);
                          }}
                        >
                          <RefreshCw /> Try loading again
                        </button>
                      )}
                    </div>
                  )}
                  <span className={`image-status ${task.imageStatus}`}>{task.imageStatus}</span>
                </div>
                <div>
                  <span className="section-kicker">TRAINING SCENARIO</span>
                  <h1>{task.title}</h1>
                  <p>{task.situation}</p>
                  <dl>
                    <div>
                      <dt>Work area</dt>
                      <dd>{task.location || "Not specified"}</dd>
                    </div>
                    <div>
                      <dt>People</dt>
                      <dd>{task.people || "Not specified"}</dd>
                    </div>
                    <div>
                      <dt>Equipment</dt>
                      <dd>{task.tools || "Not specified"}</dd>
                    </div>
                  </dl>
                  <div className="task-buttons">
                    <span className="sr-only" role="status" aria-live="polite">
                      {shareCopied ? "Scenario share link copied." : ""}
                    </span>
                    {!task.shared && (
                      <>
                        <button className="button secondary" onClick={() => setEditing(true)}>
                          <Wrench /> Edit
                        </button>
                        <button
                          className="button secondary"
                          disabled={regenerating || task.imageStatus === "generating"}
                          onClick={async () => {
                            if (
                              !window.confirm(
                                "Generate a replacement illustration? The current illustration will be replaced when the new one is ready.",
                              )
                            )
                              return;
                            setRegenerating(true);
                            try {
                              await request(`/api/tasks/${id}/generate-image`, {
                                method: "POST",
                              });
                              await loadTask();
                            } catch (reason) {
                              setTaskError(
                                reason instanceof Error
                                  ? reason.message
                                  : "Could not regenerate the illustration.",
                              );
                            } finally {
                              setRegenerating(false);
                            }
                          }}
                        >
                          {regenerating ? <Loader2 className="spin" /> : <RefreshCw />}
                          {regenerating ? "Starting…" : "Regenerate image"}
                        </button>
                        {task.shareToken && (
                          <button
                            className="button secondary"
                            aria-label={`Copy share link for ${task.title}`}
                            onClick={async () => {
                              await navigator.clipboard.writeText(
                                `${location.origin}/tasks/${id}?t=${task.shareToken}`,
                              );
                              setShareCopied(true);
                              window.setTimeout(() => setShareCopied(false), 2000);
                            }}
                          >
                            <Users /> {shareCopied ? "Link copied" : "Copy share link"}
                          </button>
                        )}
                      </>
                    )}
                    <button
                      className="button secondary"
                      onClick={async () => {
                        const copy = await request<Task>(
                          `/api/tasks/${id}/duplicate${sharedToken ? `?token=${encodeURIComponent(sharedToken)}` : ""}`,
                          { method: "POST" },
                        );
                        go(`/tasks/${copy.id}`);
                      }}
                    >
                      {task.shared ? "Save a copy" : "Duplicate"}
                    </button>
                    {!task.shared && (
                      <button
                        className="button ghost danger-text"
                        onClick={async () => {
                          if (
                            !window.confirm(
                              "Delete this reusable scenario? Existing session records will be preserved.",
                            )
                          )
                            return;
                          await request(`/api/tasks/${id}`, {
                            method: "DELETE",
                          });
                          go("/");
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </section>
              {!task.shared && (
                <section className="start-session-card">
                  <div>
                    <small>BASIC FOUR-ROUND KYT</small>
                    <h2>Create a team session</h2>
                    <p>You will facilitate. Invite participants after the session is created.</p>
                  </div>
                  {teams.length ? (
                    <div>
                      <label>
                        Team
                        <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                          {teams.map((team) => (
                            <option key={team.id} value={team.id}>
                              {team.name}
                            </option>
                          ))}
                        </select>
                        <small>
                          {countLabel(
                            teams.find((team) => team.id === teamId)?.memberCount ?? 0,
                            "member",
                          )}{" "}
                          in this team
                        </small>
                      </label>
                      <button
                        className="button primary large"
                        disabled={task.imageStatus !== "ready" || !teamId || sessionCreating}
                        onClick={createSession}
                      >
                        {sessionCreating ? <Loader2 className="spin" /> : <Users />}
                        {sessionCreating ? "Creating…" : "Create session"}
                      </button>
                    </div>
                  ) : teamsLoaded ? (
                    <div className="team-start-fallback" role="status">
                      <AlertTriangle />
                      <span>
                        <b>No team is available yet.</b>
                        <small>
                          Check again for your starter team, or open the dashboard if setup did not
                          finish.
                        </small>
                      </span>
                      <button className="button secondary" onClick={loadTeams}>
                        <RefreshCw /> Check again
                      </button>
                      <button className="button ghost" onClick={() => go("/")}>
                        Open dashboard
                      </button>
                    </div>
                  ) : (
                    <div className="team-start-fallback" role="status">
                      {teamsError ? <AlertTriangle /> : <Loader2 className="spin" />}
                      <span>
                        <b>{teamsError ? "Team selection is unavailable." : "Loading teams…"}</b>
                        <small>
                          {teamsError
                            ? "Try again to load your teams before starting a session."
                            : "Team selection will appear when loading finishes."}
                        </small>
                      </span>
                      {teamsError && (
                        <button className="button secondary" onClick={loadTeams}>
                          <RefreshCw /> Try again
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}
              {task.sessions?.length ? (
                <section className="past-sessions">
                  <h2>Previous sessions</h2>
                  {task.sessions.map((session) => (
                    <button key={session.id} onClick={() => go(`/sessions/${session.id}`)}>
                      <span>
                        <b>{session.title}</b>
                        <small>
                          {session.team.name} ·{" "}
                          {sessionStageLabel({
                            currentRound: session.currentRound ?? 0,
                            mode: session.mode === "daily" ? "daily" : "standard",
                            workflowVersion: session.workflowVersion === 2 ? 2 : 1,
                            status:
                              session.status === "completed" || session.status === "archived"
                                ? session.status
                                : "active",
                          })}
                        </small>
                      </span>
                      Open →
                    </button>
                  ))}
                </section>
              ) : null}
            </>
          ))}
      </main>
    </div>
  );
}

function ScenariosPage({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [items, setItems] = useState<LibraryScenario[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [teamId, setTeamId] = useState("");
  const [teamsLoaded, setTeamsLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const load = useCallback(async () => {
    setTeamsLoaded(false);
    setLoadError("");
    const [scenariosResult, dashboardResult] = await Promise.allSettled([
      request<LibraryScenario[]>("/api/scenarios"),
      request<DashboardData>("/api/dashboard"),
    ]);
    const messages: string[] = [];
    if (scenariosResult.status === "fulfilled") {
      setItems(scenariosResult.value);
    } else {
      messages.push("Could not load the scenario library. Check your connection, then try again.");
    }
    if (dashboardResult.status === "fulfilled") {
      setTeams(dashboardResult.value.teams);
      setTeamId((value) =>
        dashboardResult.value.teams.some((team) => team.id === value)
          ? value
          : firstOwnedOrAvailableTeamId(dashboardResult.value.teams),
      );
      setTeamsLoaded(true);
    } else {
      messages.push("Could not load your teams. Check your connection, then try again.");
    }
    setLoadError(messages.join(" "));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const copyScenario = async (id: string) => {
    setActionError("");
    try {
      const task = await request<Task>(`/api/scenarios/${id}/use`, {
        method: "POST",
      });
      go(`/tasks/${task.id}`);
    } catch {
      setActionError("Could not copy the scenario. Check your connection, then try again.");
    }
  };
  const createExampleCopy = async (id: string) => {
    if (!teamId) {
      setActionError(
        "No team is available yet. Check again for your starter team, or open the dashboard if setup did not finish.",
      );
      return;
    }
    setActionError("");
    try {
      const state = await request<SessionState>(`/api/scenarios/${id}/example`, {
        method: "POST",
        body: JSON.stringify({ teamId }),
      });
      go(`/sessions/${state.id}`);
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : "Could not create the worked-example copy",
      );
    }
  };
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="library-page">
        <button className="back-link" onClick={() => go("/")}>
          <ArrowLeft /> Dashboard
        </button>
        <span className="section-kicker">
          <BookOpen /> PRACTICE LIBRARY
        </span>
        <h1>Worked English scenarios</h1>
        <p>Copy a blank scenario or create a prefilled practice copy for your team.</p>
        {teams.length ? (
          <label className="library-team-picker">
            <span>
              <b>Team for practice copies</b>
              <small>
                Creating one adds a scenario and editable practice session to this team.
              </small>
            </span>
            <select value={teamId} onChange={(event) => setTeamId(event.target.value)}>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        ) : teamsLoaded ? (
          <div className="team-start-fallback library-team-fallback" role="status">
            <AlertTriangle />
            <span>
              <b>No team is available yet.</b>
              <small>
                Check again for your starter team, or open the dashboard if setup did not finish.
              </small>
            </span>
            <button className="button secondary" onClick={load}>
              <RefreshCw /> Check again
            </button>
            <button className="button ghost" onClick={() => go("/")}>
              Open dashboard
            </button>
          </div>
        ) : null}
        {loadError && (
          <p className="form-error" role="alert">
            <AlertTriangle />
            {loadError}
            <button className="text-button" onClick={load}>
              Try again
            </button>
          </p>
        )}
        {actionError && (
          <p className="form-error" role="alert">
            <AlertTriangle />
            {actionError}
          </p>
        )}
        <div className="library-grid">
          {items.map((item) => (
            <article key={item.id}>
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={buildScenarioAltText(item)} />
              ) : (
                <div className="image-placeholder">
                  <Image />
                </div>
              )}
              <div>
                <small>{item.industry}</small>
                <h2>{item.title}</h2>
                <p>{item.situation}</p>
                <div>
                  <button
                    className="button primary"
                    aria-label={`Copy blank scenario: ${item.title}`}
                    onClick={() => copyScenario(item.id)}
                  >
                    Copy blank scenario
                  </button>
                  <button
                    className="button secondary"
                    disabled={!teamId}
                    aria-label={`Create worked practice session: ${item.title}`}
                    onClick={() => createExampleCopy(item.id)}
                  >
                    Create worked practice session
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>
    </div>
  );
}

const guideRounds = [
  {
    title: "Understand the situation",
    question: "What hazards are hidden here?",
    rule: "State the cause and possible incident.",
    example:
      "Because the load blocks the driver's view, the forklift could strike a pedestrian in the shared aisle.",
  },
  {
    title: "Identify the priority hazard",
    question: "Which hazard matters most now?",
    rule: "Vote, then confirm exactly one priority.",
    example: "Priority: blocked view and pedestrian exposure.",
  },
  {
    title: "Develop control actions",
    question: "What will control it?",
    rule: "Create 2–3 actions: who, what, when, and check.",
    example:
      "The forklift operator will travel in reverse before entering the aisle and confirm the route is clear.",
  },
  {
    title: "Set the team action goal",
    question: "What will we do and check?",
    rule: "Choose one action, then point-and-call.",
    example: "We will stop and confirm the shared aisle is clear. Route clear — CHECK!",
  },
];

function ReferencePage({ user, onSignOut }: { user?: User | null; onSignOut?: () => void }) {
  return (
    <div className="portal-page">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <main className="reference-page">
        <button className="back-link" onClick={() => go(user ? "/" : "/login")}>
          <ArrowLeft /> Back
        </button>
        <span className="section-kicker">
          <BookOpen /> BASIC FOUR-ROUND KYT
        </span>
        <h1>Facilitator field guide</h1>
        <p className="lead">A Japanese team method for turning hazards into one clear action.</p>
        <section className="reference-section preparation-step">
          <small>BEFORE ROUND 1 · PREPARATION</small>
          <h2>Confirm the real work</h2>
          <p>
            Check the task, site changes, procedures, and safeguards. Ask each person: Fit for this
            task? Role clear? Need help?
          </p>
        </section>
        <div className="reference-rounds">
          {guideRounds.map((round, index) => (
            <article key={round.title}>
              <span>{index + 1}</span>
              <div>
                <small>ROUND {index + 1}</small>
                <h2>{round.title}</h2>
                <blockquote>{round.question}</blockquote>
                <p>
                  <b>Rule:</b> {round.rule}
                </p>
                <p>
                  <b>Example:</b> {round.example}
                </p>
              </div>
            </article>
          ))}
        </div>
        <details className="reference-section reference-prompts">
          <summary>Need hazard prompts?</summary>
          <div className="taxonomy">
            {enContent.incidentQuestions.map(({ key, label, question }) => (
              <div key={key}>
                <b>{label}</b>
                <p>{question}</p>
              </div>
            ))}
          </div>
        </details>
        <div className="disclaimer">
          <ShieldCheck />
          <p>
            <b>Use conditions and actions without blaming workers.</b> Ask what system, design,
            workload, information, or supervision made exposure likely, and prioritize higher-order
            controls.
          </p>
        </div>
      </main>
    </div>
  );
}

function ReportPage({ id, user, onSignOut }: { id: string; user: User; onSignOut: () => void }) {
  const [session, setSession] = useState<SessionState | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    request<SessionState>(`/api/sessions/${id}`)
      .then(setSession)
      .catch((reason) => setError(reason.message));
  }, [id]);
  if (!session && !error) return <Busy label="Preparing the report…" />;
  if (!session) return <ErrorPanel message={error} />;
  const version = session.workflowVersion ?? 1;
  const mode = session.mode ?? "standard";
  const v2 = version === 2;
  const daily = v2 && mode === "daily";
  const content = getEnContent(mode, version);
  const keyHazards = session.hazards.filter((hazard) => hazard.isKey);
  const focusHazard = keyHazards[0] ?? null;
  const feedback = v2 ? getDeterministicFeedback(session) : null;
  const reportRounds = getWorkflowSequence(mode, version).filter((round) => round !== 0);
  const reportMeasures = v2
    ? focusHazard
      ? session.measures.filter((measure) => measure.hazardId === focusHazard.id)
      : []
    : session.measures;
  const primaryGoal = session.goals.find((goal) => goal.primary) ?? session.goals[0] ?? null;
  const adoptedMeasure =
    reportMeasures.find((measure) => measure.adopted) ?? reportMeasures[0] ?? null;
  const normalizeReportText = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  const situationText = normalizeReportText(session.scenario.situation);
  const backgroundText = normalizeReportText(session.scenario.background ?? "");
  const notesText = normalizeReportText(session.scenario.notes ?? "");
  const showBackground = Boolean(backgroundText && backgroundText !== situationText);
  const showNotes = Boolean(
    notesText && notesText !== situationText && notesText !== backgroundText,
  );
  const authorName = (id: string) =>
    session.participants.find((participant) => participant.id === id)?.name ?? "Former participant";
  return (
    <div className="portal-page report-route">
      <PortalHeader user={user} onSignOut={onSignOut} />
      <div className="report-page-toolbar">
        <button className="button ghost" onClick={() => go(`/sessions/${id}`)}>
          <ArrowLeft /> Session
        </button>
        <button className="button primary" onClick={() => window.print()}>
          <FileText /> Print / save PDF
        </button>
      </div>
      <article className="standalone-report">
        <header>
          <Brand link={false} />
          <span>{session.status}</span>
          <h1>{session.title}</h1>
          <p>
            {session.teamName} ·{" "}
            {new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(
              new Date(session.completedAt ?? session.updatedAt),
            )}
            {v2 && (
              <>
                {" "}
                <span className="mode-badge">
                  {daily ? "Legacy Daily session" : "Basic Four-Round KYT"}
                </span>
              </>
            )}
          </p>
        </header>
        <section className="report-executive-summary" aria-labelledby="report-summary-title">
          <div>
            <small>AT A GLANCE</small>
            <h2 id="report-summary-title">Team decision summary</h2>
          </div>
          <dl>
            <div>
              <dt>Priority danger</dt>
              <dd>{focusHazard?.body ?? "Not selected"}</dd>
            </div>
            <div>
              <dt>Priority action</dt>
              <dd>{adoptedMeasure?.title ?? "Not selected"}</dd>
            </div>
            <div>
              <dt>Point-and-call</dt>
              <dd>{primaryGoal?.callout ?? "Not recorded"}</dd>
            </div>
            <div>
              <dt>Team confirmation</dt>
              <dd>
                {session.teamCallCompletedAt ? "Confirmed by facilitator" : "Not yet confirmed"}
              </dd>
            </div>
          </dl>
        </section>
        <section className="report-scenario">
          <div>
            <small>TRAINING SCENARIO</small>
            <h2>{session.scenario.title}</h2>
            <p>{session.scenario.situation}</p>
            {showBackground && <p>{session.scenario.background}</p>}
            <dl>
              <div>
                <dt>Work area</dt>
                <dd>{session.scenario.location || "Not specified"}</dd>
              </div>
              <div>
                <dt>People</dt>
                <dd>{session.scenario.people || "Not specified"}</dd>
              </div>
              <div>
                <dt>Equipment and tools</dt>
                <dd>{session.scenario.tools || "Not specified"}</dd>
              </div>
              {showNotes && (
                <div>
                  <dt>Additional notes</dt>
                  <dd>{session.scenario.notes}</dd>
                </div>
              )}
            </dl>
          </div>
          <figure className="report-annotated-scene">
            <div>
              <img src={session.scenario.imageUrl} alt={buildScenarioAltText(session.scenario)} />
              {session.annotations.map((annotation, index) => (
                <i
                  className="report-scene-marker"
                  key={annotation.id}
                  style={{
                    left: `${annotation.xRatio * 100}%`,
                    top: `${annotation.yRatio * 100}%`,
                  }}
                  aria-hidden="true"
                >
                  {index + 1}
                </i>
              ))}
            </div>
            <figcaption>
              {session.annotations.length
                ? `${session.annotations.length} numbered hazard marker${session.annotations.length === 1 ? "" : "s"}; numbers match Round 1.`
                : "No image markers were recorded."}
            </figcaption>
          </figure>
        </section>
        <section className="report-attendance">
          <h2>Participants</h2>
          <ul>
            {session.participants.map((participant) => (
              <li key={participant.id}>
                <b>{participant.name}</b>
                <span>{participant.role === "facilitator" ? "Facilitator" : "Participant"}</span>
                <span>
                  {session.healthChecks.some(
                    (check) => check.userId === participant.id && check.ready && check.fitForWork,
                  )
                    ? "Ready at preparation"
                    : "Readiness not recorded"}
                </span>
              </li>
            ))}
          </ul>
        </section>
        {reportRounds.map((round, index) => (
          <details className="report-detail" key={round} open={round === 4}>
            <summary>
              <span>{index + 1}</span>
              <h2>{v2 ? content.rounds[round].title : roundMeta[round].title}</h2>
              <small>Open details</small>
            </summary>
            <section>
              {round === 1 &&
                (daily && focusHazard ? (
                  <div className="report-key">
                    <small>Today's priority hazard</small>
                    <p>{focusHazard.body}</p>
                    <span>Added by {authorName(focusHazard.authorId)}</span>
                  </div>
                ) : (
                  <ol className="report-list">
                    {session.hazards.map((hazard) => (
                      <li key={hazard.id}>
                        <b>{hazard.body}</b>
                        <small>
                          Added by {authorName(hazard.authorId)}
                          {hazard.accidentType ? ` · ${hazard.accidentType}` : ""}
                          {v2 && hazard.isKey ? " · Priority hazard" : ""}
                        </small>
                      </li>
                    ))}
                  </ol>
                ))}
              {round === 2 &&
                (v2 ? (focusHazard ? [focusHazard] : []) : keyHazards).map((hazard) => {
                  const band = v2 ? null : riskBand(hazard.severity, hazard.likelihood);
                  return (
                    <div className="report-key" key={hazard.id}>
                      {v2 && <small>Priority hazard</small>}
                      <p>{hazard.body}</p>
                      <b>
                        {v2
                          ? "Confirmed priority"
                          : `${band ? `${band.level} · ${band.label} · ` : ""}${hazard.voterIds.length} vote${hazard.voterIds.length === 1 ? "" : "s"}`}
                      </b>
                    </div>
                  );
                })}
              {round === 3 &&
                reportMeasures.map((measure) => (
                  <div className="report-key" key={measure.id}>
                    <small>
                      {(v2 ? controlLabels : legacyReportControlLabels)[measure.category]} ·{" "}
                      {measure.adopted ? "Adopted" : "Proposed"} · {authorName(measure.authorId)}
                    </small>
                    <p>{v2 ? buildPracticalActionText(measure) || measure.title : measure.title}</p>
                    {v2 ? (
                      <dl className="report-action-parts">
                        <div>
                          <dt>Who</dt>
                          <dd>{measure.owner || "Not stated"}</dd>
                        </div>
                        <div>
                          <dt>What</dt>
                          <dd>{measure.title}</dd>
                        </div>
                        <div>
                          <dt>When</dt>
                          <dd>{measure.timing || "Not stated"}</dd>
                        </div>
                        <div>
                          <dt>How the team confirms it</dt>
                          <dd>{measure.verification || "Not stated"}</dd>
                        </div>
                      </dl>
                    ) : (
                      measure.detail && <span>{measure.detail}</span>
                    )}
                  </div>
                ))}
              {round === 4 &&
                (v2 ? (primaryGoal ? [primaryGoal] : []) : session.goals).map((goal) => (
                  <div className="report-goal" key={goal.id}>
                    {v2 && <small>Team action goal</small>}
                    <b>{goal.body}</b>
                    <p>{goal.callout}</p>
                    <small>
                      Added by {authorName(goal.authorId)}
                      {goal.primary && !v2 ? " · Primary goal" : ""}
                    </small>
                  </div>
                ))}
              {round === 4 && v2 && (
                <p className="report-team-call">
                  {session.teamCallCompletedAt
                    ? `Three-repeat team call confirmed on ${new Intl.DateTimeFormat(undefined, {
                        dateStyle: "long",
                        timeStyle: "short",
                      }).format(new Date(session.teamCallCompletedAt))}.`
                    : "The three-repeat team call has not been confirmed yet."}
                </p>
              )}
            </section>
          </details>
        ))}
        {feedback && (
          <details className="report-detail report-feedback">
            <summary>
              <span>
                <CheckCircle2 />
              </span>
              <h2>Training feedback</h2>
              <small>Open details</small>
            </summary>
            <section>
              <h2>{content.feedback.strengthsTitle}</h2>
              {feedback.strengths.length ? (
                <ul className="report-list">
                  {feedback.strengths.map((strength) => (
                    <li key={strength}>{strength}</li>
                  ))}
                </ul>
              ) : (
                <p>No completed steps were recorded yet.</p>
              )}
              {feedback.nextDecision ? (
                <p>
                  <b>{content.feedback.nextDecisionTitle}:</b> {feedback.nextDecision.message}
                  {feedback.nextDecision.example && (
                    <>
                      <br />
                      <b>Example:</b> {feedback.nextDecision.example}
                    </>
                  )}
                </p>
              ) : (
                <p>{content.feedback.completionNote}</p>
              )}
            </section>
          </details>
        )}
        {session.review ? (
          <section>
            <h2>Facilitator AI review{v2 ? " (optional, advisory)" : ""}</h2>
            <p>{(session.review as { overall?: string }).overall}</p>
          </section>
        ) : null}
        {!v2 && !daily && (
          <section>
            <h2>Risk matrix used</h2>
            <p>
              Severity and likelihood are scored from 1 to 3. Products 1–2 are Low (I), 3–4 Moderate
              (II), 6 High (III), and 9 Critical (IV). Labels accompany every color.
            </p>
          </section>
        )}
        {session.suggestions?.length ? (
          <details className="report-detail report-coach-history">
            <summary>
              <span>
                <Sparkles />
              </span>
              <h2>KYT coach activity</h2>
              <small>Optional · advisory</small>
            </summary>
            <section>
              <h2>KYT coach history{v2 ? " (optional, advisory)" : ""}</h2>
              {v2 && (
                <p>
                  Coaching explains the KYT principle and offers an editable example. The team still
                  discusses and decides.
                </p>
              )}
              {session.suggestions.map((item) => (
                <p key={item.id}>
                  <b>
                    Step {item.round} · {aiSuggestionLabels[item.suggestionType] ?? "AI advice"}
                  </b>{" "}
                  — {item.status === "rejected" ? "viewed — not applied" : item.status}
                </p>
              ))}
            </section>
          </details>
        ) : null}
        <footer>
          <ShieldCheck />
          <p>
            KYTLab supports facilitated safety training. It does not replace a task-specific risk
            assessment, safe work procedure, competent supervision, or applicable requirements. The
            team must verify all AI-generated content before use.
          </p>
          <small>
            {v2
              ? `KYTLab ${content.modes[mode].title} report · model advice remains advisory`
              : "KYTLab English four-round report · model advice remains advisory"}
          </small>
        </footer>
      </article>
    </div>
  );
}

function SessionRoute({ id }: { id: string }) {
  const [joining, setJoining] = useState(Boolean(new URLSearchParams(location.search).get("t")));
  const [error, setError] = useState("");
  const joiningInvitation = useRef("");
  useEffect(() => {
    const token = new URLSearchParams(location.search).get("t");
    if (!token) return;
    const invitation = `${id}:${token}`;
    if (joiningInvitation.current === invitation) return;
    joiningInvitation.current = invitation;
    request(`/api/sessions/${id}/join`, {
      method: "POST",
      body: JSON.stringify({ token }),
    })
      .then(() => {
        history.replaceState({}, "", `/sessions/${id}`);
        setJoining(false);
      })
      .catch((reason) => {
        setError(reason.message);
        setJoining(false);
      });
  }, [id]);
  if (joining) return <Busy label="Joining the training session…" />;
  if (error) return <ErrorPanel message={error} />;
  return <SessionApp sessionId={id} />;
}

export function PortalApp() {
  const [path, setPath] = useState(location.pathname);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    addEventListener("popstate", update);
    return () => removeEventListener("popstate", update);
  }, []);
  useEffect(() => {
    request<{ user: User }>("/api/me")
      .then((value) => setUser(value.user))
      .catch(() => setUser(null));
  }, []);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  const signOut = async () => {
    await request("/api/auth/sign-out", { method: "POST" }).catch(() => undefined);
    setUser(null);
    go("/");
  };
  if (user === undefined) return <Busy />;
  const sessionMatch = path.match(/^\/sessions\/([^/]+)$/);
  const taskMatch = path.match(/^\/tasks\/([^/]+)$/);
  const reportMatch = path.match(/^\/report\/([^/]+)$/);
  if (path === "/reference")
    return <ReferencePage user={user} onSignOut={user ? signOut : undefined} />;
  if (!user) {
    if (path === "/") return <PublicLanding />;
    const destination =
      path === "/login" || path === "/register"
        ? (new URLSearchParams(location.search).get("next") ?? "/")
        : `${path}${location.search}`;
    return <LoginPage key={path} onAuthenticated={setUser} next={destination} />;
  }
  if (path === "/login" || path === "/register") {
    go("/");
    return <Busy />;
  }
  if (path === "/tasks/new") return <NewTaskPage user={user} onSignOut={signOut} />;
  if (path === "/sessions") return <SessionsPage user={user} onSignOut={signOut} />;
  if (path === "/my-scenarios") return <MyScenariosPage user={user} onSignOut={signOut} />;
  if (sessionMatch) return <SessionRoute id={sessionMatch[1]} />;
  if (taskMatch) return <TaskPage id={taskMatch[1]} user={user} onSignOut={signOut} />;
  if (reportMatch) return <ReportPage id={reportMatch[1]} user={user} onSignOut={signOut} />;
  if (path === "/scenarios") return <ScenariosPage user={user} onSignOut={signOut} />;
  return <Dashboard user={user} onSignOut={signOut} />;
}
