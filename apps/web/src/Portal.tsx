import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FileText,
  Image,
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
import {
  controlLabels,
  enContent,
  riskBand,
  roundMeta,
  type DashboardData,
  type SessionState,
  type TeamSummary,
} from "@kytlab/shared";
import { SessionApp, useDialogFocus } from "./App";

type User = { id: string; name: string; email: string };
type Task = {
  id: string;
  title: string;
  situation: string;
  background: string;
  location: string;
  people: string;
  tools: string;
  notes: string;
  imageUrl: string | null;
  imageStatus: "pending" | "generating" | "ready" | "failed";
  imageError?: string | null;
  shareToken?: string;
  shared?: boolean;
  sessions?: Array<{
    id: string;
    title: string;
    status: string;
    team: { name: string };
  }>;
};
type LibraryScenario = Task & { industry: string; modelAnswers: unknown };

const request = async <T,>(path: string, options?: RequestInit): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "include",
      headers: { "Content-Type": "application/json" },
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

const tutorialSteps = [
  {
    eyebrow: "Step 1 · Define the normal work",
    title: "Start with the activity and situation",
    body: "Name the work people will recognize, then describe what normally happens. These two fields are required and anchor both the illustration and the team discussion.",
    example:
      "Example: Forklift operation in a warehouse — carrying a pallet through a shared aisle during normal outbound work.",
    focusId: "scenario-title",
  },
  {
    eyebrow: "Step 2 · Build the scene",
    title: "Add the place, people, and equipment",
    body: "Describe who is present, where they are working, and the machinery or tools in use. Concrete spatial details help the generated illustration feel realistic.",
    example:
      "Example: Outbound aisle; one forklift operator and one pedestrian picker; counterbalance forklift and loaded pallet.",
    focusId: "scenario-location",
  },
  {
    eyebrow: "Step 3 · Add today’s context",
    title: "Explain what is unusual or constrained",
    body: "Use Background for workload, timing, layout, or other conditions that differ from normal. Use Additional notes for anything the facilitator should know.",
    example:
      "Example: Pedestrian and vehicle routes are not clearly separated, and the dispatch area is busier than usual.",
    focusId: "scenario-background",
  },
  {
    eyebrow: "Step 4 · Generate and verify",
    title: "Create the illustration, then review it",
    body: "KYTLab will generate a realistic, text-free scene. Check it with the team before starting Round 1—the image is discussion material, not definitive evidence.",
    example:
      "After generation, confirm the people, equipment, layout, and relevant work conditions are useful for the discussion.",
    focusId: "scenario-title",
  },
] as const;

function ScenarioTutorial({
  open,
  onClose,
}: {
  open: boolean;
  onClose: (focusId?: string) => void;
}) {
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismiss = useCallback(() => onClose(), [onClose]);
  useDialogFocus(dialogRef, dismiss, open);
  useEffect(() => {
    if (open) setStep(0);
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
        <section
          className="tutorial-progress"
          aria-label={`Step ${step + 1} of ${tutorialSteps.length}`}
        >
          {tutorialSteps.map((item, index) => (
            <span key={item.title} className={index <= step ? "active" : ""} />
          ))}
        </section>
        <div className="tutorial-content">
          <small>{current.eyebrow}</small>
          <h2 id="scenario-tutorial-title">{current.title}</h2>
          <p id="scenario-tutorial-description">{current.body}</p>
          <blockquote>{current.example}</blockquote>
          <section className="tutorial-overview" aria-label="Scenario setup steps">
            {tutorialSteps.map((item, index) => (
              <span key={item.title} className={index === step ? "current" : ""}>
                <b>{index + 1}</b>
                {item.title}
              </span>
            ))}
          </section>
        </div>
        <footer>
          <button className="button ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </button>
          <button className="button secondary" onClick={() => onClose(current.focusId)}>
            Go to this field
          </button>
          {step < tutorialSteps.length - 1 ? (
            <button className="button primary" onClick={() => setStep(step + 1)}>
              Next step
            </button>
          ) : (
            <button className="button primary" onClick={() => onClose("scenario-title")}>
              Start my scenario
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function PublicLanding() {
  return (
    <div className="portal-page">
      <PortalHeader />
      <main className="landing">
        <section className="landing-hero">
          <div>
            <span className="section-kicker">
              <ShieldCheck /> Standard four-round KYT
            </span>
            <h1>
              See the work.
              <br />
              <em>Predict the risk.</em>
              <br />
              Act together.
            </h1>
            <p>
              Collaborative Hazard Prediction Training (KYT; from Japanese{" "}
              <i>Kiken Yochi Training</i>) for teams who want practical, observable controls before
              work begins.
            </p>
            <div className="hero-actions">
              <button className="button primary large" onClick={() => go("/login?mode=signup")}>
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
              <b>What hazards are hidden here?</b>
              <p>Mark the scene, describe the exposure, and decide what your team will do.</p>
            </div>
          </div>
        </section>
        <section className="method-strip">
          {([1, 2, 3, 4] as const).map((round) => (
            <article key={round}>
              <span>{round}</span>
              <small>{roundMeta[round].eyebrow}</small>
              <h2>{roundMeta[round].title}</h2>
              <p>{roundMeta[round].question}</p>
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
            KYTLab uses AI to create realistic, text-free discussion scenes and improve safety
            language. Every suggestion remains advisory until your team reviews it. Local procedures
            and requirements always take precedence.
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
  const initialSignUp = new URLSearchParams(location.search).get("mode") === "signup";
  const [signUp, setSignUp] = useState(initialSignUp);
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
          <p>
            Prepare realistic work scenarios, guide the four rounds, and keep a clear training
            record.
          </p>
          <ol>
            <li>Identify observable hazards</li>
            <li>Agree on the key risks</li>
            <li>Adopt practical controls</li>
            <li>Close with a verifiable team goal</li>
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
            <label>
              Password
              <input
                type="password"
                autoComplete={signUp ? "new-password" : "current-password"}
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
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
              setSignUp(!signUp);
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
  const load = useCallback(
    () =>
      request<DashboardData>("/api/dashboard")
        .then(setData)
        .catch((reason) => setError(reason.message)),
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
    await request("/api/teams", {
      method: "POST",
      body: JSON.stringify({ name: teamName }),
    });
    setTeamName("");
    load();
  };
  const addMember = async (event: FormEvent) => {
    event.preventDefault();
    if (!memberEmail || !memberTeamId) return;
    try {
      await request(`/api/teams/${memberTeamId}/members`, {
        method: "POST",
        body: JSON.stringify({ email: memberEmail }),
      });
      setMemberEmail("");
      setError("");
      load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add the team member");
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
            <p>Prepare a worksite scene or continue a team session.</p>
          </div>
          <button className="button primary large" onClick={() => go("/tasks/new?tutorial=1")}>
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
                    <small>LIVE WORK</small>
                    <h2>Training sessions</h2>
                  </div>
                  <span className="count-pill">{data.sessions.length}</span>
                </header>
                {data.sessions.length ? (
                  <div className="dashboard-list">
                    {data.sessions.map((session) => (
                      <button key={session.id} onClick={() => go(`/sessions/${session.id}`)}>
                        <span className={`status-dot ${session.status}`} />
                        <span>
                          <b>{session.title}</b>
                          <small>
                            {session.teamName} · Round {session.currentRound} ·{" "}
                            {session.participantCount} participants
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
                  <button className="text-button" onClick={() => go("/tasks/new?tutorial=1")}>
                    <Plus /> New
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
                            {task.imageStatus} · {task.sessionCount} sessions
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
                </div>
              </header>
              <div className="team-chips">
                {data.teams.map((team) => (
                  <span key={team.id}>
                    <Users />
                    <b>{team.name}</b>
                    <small>
                      {team.memberCount} members · {team.role}
                    </small>
                  </span>
                ))}
              </div>
              <div className="team-forms">
                <form onSubmit={createTeam}>
                  <input
                    aria-label="New team name"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Create a team…"
                    maxLength={100}
                  />
                  <button className="button secondary" disabled={!teamName.trim()}>
                    <Plus /> Add team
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
                    <button className="button secondary" disabled={!memberTeamId || !memberEmail}>
                      <Users /> Add member
                    </button>
                  </form>
                )}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

const fieldNames: Array<[keyof Task, string, string]> = [
  ["title", "Work activity name", "Forklift operation in a warehouse"],
  [
    "situation",
    "Situation description",
    "Describe the work as it normally occurs and the conditions participants should discuss.",
  ],
  ["location", "Work area", "Warehouse loading aisle"],
  ["people", "People involved", "Forklift operator and pedestrian"],
  ["tools", "Machinery and tools", "Counterbalance forklift and pallet"],
  ["background", "Background", "What is unusual, busy, constrained, or different today?"],
  ["notes", "Additional notes", "Anything else the facilitator should know"],
];

function ScenarioForm({ existing, onSaved }: { existing?: Task; onSaved: (task: Task) => void }) {
  const [values, setValues] = useState<Partial<Task>>(existing ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      onSaved(
        await request<Task>(existing ? `/api/tasks/${existing.id}` : "/api/tasks", {
          method: existing ? "PATCH" : "POST",
          body: JSON.stringify(values),
        }),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the scenario");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="scenario-form" onSubmit={submit}>
      {fieldNames.map(([key, label, placeholder], index) => (
        <label key={key} className={index < 2 || key === "notes" ? "wide" : ""}>
          {label}
          {key === "situation" || key === "background" || key === "notes" ? (
            <textarea
              id={`scenario-${key}`}
              value={String(values[key] ?? "")}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              placeholder={placeholder}
              required={key === "situation"}
            />
          ) : (
            <input
              id={`scenario-${key}`}
              value={String(values[key] ?? "")}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              placeholder={placeholder}
              required={key === "title"}
            />
          )}
        </label>
      ))}
      {error && (
        <p className="form-error wide" role="alert">
          <AlertTriangle />
          {error}
        </p>
      )}
      <div className="form-actions wide">
        <button type="button" className="button ghost" onClick={() => history.back()}>
          Cancel
        </button>
        <button className="button primary" disabled={busy}>
          {busy ? <Loader2 className="spin" /> : existing ? <CheckCircle2 /> : <Sparkles />}
          {existing ? "Save changes" : "Generate worksite illustration"}
        </button>
      </div>
    </form>
  );
}

function NewTaskPage({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [showTutorial, setShowTutorial] = useState(
    () => new URLSearchParams(location.search).get("tutorial") === "1",
  );
  const closeTutorial = useCallback((focusId?: string) => {
    setShowTutorial(false);
    const url = new URL(location.href);
    url.searchParams.delete("tutorial");
    history.replaceState({}, "", `${url.pathname}${url.search}`);
    if (focusId) window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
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
              Describe the normal work, the area, people, equipment, and unusual conditions. AI will
              create a realistic, text-free illustration for discussion.
            </p>
          </div>
          <button className="button secondary" onClick={() => setShowTutorial(true)}>
            <BookOpen /> Setup tutorial
          </button>
        </div>
        <ScenarioForm onSaved={(task) => go(`/tasks/${task.id}`)} />
        <div className="disclaimer">
          <ShieldCheck />
          <p>
            <b>Discussion material, not definitive evidence.</b> Review the illustration with the
            team before Round 1.
          </p>
        </div>
      </main>
      <ScenarioTutorial open={showTutorial} onClose={closeTutorial} />
    </div>
  );
}

function TaskPage({ id, user, onSignOut }: { id: string; user: User; onSignOut: () => void }) {
  const [task, setTask] = useState<Task | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [shareCopied, setShareCopied] = useState(false);
  const sharedToken = new URLSearchParams(location.search).get("t");
  const load = useCallback(async () => {
    try {
      const [current, dashboard] = await Promise.all([
        request<Task>(
          sharedToken
            ? `/api/tasks/${id}/shared?token=${encodeURIComponent(sharedToken)}`
            : `/api/tasks/${id}`,
        ),
        request<DashboardData>("/api/dashboard"),
      ]);
      setTask(current);
      setTeams(dashboard.teams);
      setTeamId((value) => value || dashboard.teams[0]?.id || "");
      setError("");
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
      setError(reason instanceof Error ? reason.message : "Could not load the scenario");
    }
  }, [id, sharedToken]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!task || !["pending", "generating"].includes(task.imageStatus)) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [task, load]);
  const createSession = async () => {
    try {
      const state = await request<SessionState>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({ taskId: id, teamId }),
      });
      go(`/sessions/${state.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start the session");
    }
  };
  if (!task && !error) return <Busy label="Loading scenario…" />;
  if (!task && error)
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
              <button className="button ghost" onClick={load}>
                Try this link again
              </button>
            </div>
          </div>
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
              />
            </>
          ) : (
            <>
              <section className="task-hero">
                <div className="task-image">
                  {task.imageUrl ? (
                    <img
                      src={task.imageUrl}
                      alt={`Realistic text-free illustration for ${task.title}`}
                    />
                  ) : (
                    <div>
                      <Loader2 className={task.imageStatus !== "failed" ? "spin" : ""} />
                      <b>
                        {task.imageStatus === "failed"
                          ? "Illustration failed"
                          : "Generating illustration…"}
                      </b>
                      <p>
                        {task.imageStatus === "failed"
                          ? task.imageError
                          : "This may take up to one minute."}
                      </p>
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
                    {!task.shared && (
                      <>
                        <button className="button secondary" onClick={() => setEditing(true)}>
                          <Wrench /> Edit
                        </button>
                        <button
                          className="button secondary"
                          onClick={async () => {
                            await request(`/api/tasks/${id}/generate-image`, {
                              method: "POST",
                            });
                            load();
                          }}
                        >
                          <RefreshCw /> Regenerate
                        </button>
                        {task.shareToken && (
                          <button
                            className="button secondary"
                            onClick={async () => {
                              await navigator.clipboard.writeText(
                                `${location.origin}/tasks/${id}?t=${task.shareToken}`,
                              );
                              setShareCopied(true);
                              window.setTimeout(() => setShareCopied(false), 2000);
                            }}
                          >
                            <Users /> {shareCopied ? "Link copied" : "Share scenario"}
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
                    <small>READY TO FACILITATE?</small>
                    <h2>Start a new training session</h2>
                    <p>Review the scenario with the team before beginning Round 1.</p>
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
                      </label>
                      <button
                        className="button primary large"
                        disabled={task.imageStatus !== "ready" || !teamId}
                        onClick={createSession}
                      >
                        <Users /> Start session
                      </button>
                    </div>
                  ) : (
                    <p className="form-error">Create a team on the dashboard first.</p>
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
                          {session.team.name} · {session.status}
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
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([
      request<LibraryScenario[]>("/api/scenarios"),
      request<DashboardData>("/api/dashboard"),
    ])
      .then(([scenarios, dashboard]) => {
        setItems(scenarios);
        setTeams(dashboard.teams);
      })
      .catch((reason) => setError(reason.message));
  }, []);
  const copyScenario = async (id: string) => {
    const task = await request<Task>(`/api/scenarios/${id}/use`, {
      method: "POST",
    });
    go(`/tasks/${task.id}`);
  };
  const openExample = async (id: string) => {
    if (!teams[0]) {
      setError("Create a team on the dashboard before opening a worked example.");
      return;
    }
    const state = await request<SessionState>(`/api/scenarios/${id}/example`, {
      method: "POST",
      body: JSON.stringify({ teamId: teams[0].id }),
    });
    go(`/sessions/${state.id}`);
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
        <p>Copy a scenario into your workspace or open a completed model-answer session.</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="library-grid">
          {items.map((item) => (
            <article key={item.id}>
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={`Worksite scene for ${item.title}`} />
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
                  <button className="button primary" onClick={() => copyScenario(item.id)}>
                    Use scenario
                  </button>
                  <button className="button secondary" onClick={() => openExample(item.id)}>
                    View worked example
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
    title: "Identify the hazards",
    question: "What hazards are hidden in this work situation?",
    rule: "Connect an unsafe condition and unsafe action to a named incident type.",
    example:
      "The load blocks the driver's view, and the forklift moves forward without a spotter, striking a pedestrian.",
  },
  {
    title: "Select the key hazards",
    question: "Which hazards require the team's highest attention today?",
    rule: "Each member has three votes. The facilitator confirms one or two hazards and rates severity and likelihood.",
    example: "Key hazard: restricted forward visibility and pedestrian exposure — CHECK!",
  },
  {
    title: "Develop countermeasures",
    question: "What will we do to control each key hazard?",
    rule: "State who will do what, when, and how. Consider elimination, isolation, and engineering first.",
    example: "When visibility is blocked, travel in reverse or use a trained spotter.",
  },
  {
    title: "Set the team action goal",
    question: "This is what our team will do.",
    rule: "Link an adopted priority control to a trigger, action, verification, and short callout.",
    example: "Travel route clear — CHECK!",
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
          <BookOpen /> STANDARD FOUR-ROUND KYT
        </span>
        <h1>Facilitator field guide</h1>
        <p className="lead">
          Hazard Prediction Training (KYT; from Japanese <i>Kiken Yochi Training</i>) turns a work
          scene into an observable team commitment.
        </p>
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
        <section className="reference-section">
          <h2>Incident-type self-questions</h2>
          <div className="taxonomy">
            {enContent.incidentQuestions.map(({ key, label, question }) => (
              <div key={key}>
                <b>{label}</b>
                <p>{question}</p>
              </div>
            ))}
          </div>
        </section>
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
  const keyHazards = session.hazards.filter((hazard) => hazard.isKey);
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
          </p>
        </header>
        <section className="report-scenario">
          <div>
            <small>TRAINING SCENARIO</small>
            <h2>{session.scenario.title}</h2>
            <p>{session.scenario.situation}</p>
            <p>{session.scenario.background}</p>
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
              <div>
                <dt>Additional notes</dt>
                <dd>{session.scenario.notes || "None"}</dd>
              </div>
            </dl>
          </div>
          <img
            src={session.scenario.imageUrl}
            alt={`Worksite illustration for ${session.scenario.title}`}
          />
        </section>
        <section>
          <h2>Participants</h2>
          <ul className="report-list">
            {session.participants.map((participant) => (
              <li key={participant.id}>
                {participant.name} — {participant.role}
              </li>
            ))}
          </ul>
        </section>
        {([1, 2, 3, 4] as const).map((round) => (
          <section key={round}>
            <h2>
              <span>{round}</span>
              {roundMeta[round].title}
            </h2>
            {round === 1 && (
              <ol className="report-list">
                {session.hazards.map((hazard) => (
                  <li key={hazard.id}>
                    <b>{hazard.body}</b>
                    <small>
                      Added by {authorName(hazard.authorId)}
                      {hazard.accidentType ? ` · ${hazard.accidentType}` : ""}
                    </small>
                  </li>
                ))}
              </ol>
            )}
            {round === 2 &&
              keyHazards.map((hazard) => {
                const band = riskBand(hazard.severity, hazard.likelihood);
                return (
                  <div className="report-key" key={hazard.id}>
                    <p>{hazard.body}</p>
                    <b>
                      {band.level} · {band.label} ({hazard.severity ?? "—"} ×{" "}
                      {hazard.likelihood ?? "—"}) · {hazard.voterIds.length} vote
                      {hazard.voterIds.length === 1 ? "" : "s"}
                    </b>
                  </div>
                );
              })}
            {round === 3 &&
              session.measures.map((measure) => (
                <div className="report-key" key={measure.id}>
                  <small>
                    {controlLabels[measure.category]} · {measure.adopted ? "Adopted" : "Proposed"} ·{" "}
                    {authorName(measure.authorId)}
                  </small>
                  <p>{measure.title}</p>
                  {measure.detail && <span>{measure.detail}</span>}
                </div>
              ))}
            {round === 4 &&
              session.goals.map((goal) => (
                <div className="report-goal" key={goal.id}>
                  <b>{goal.body}</b>
                  <p>{goal.callout}</p>
                  <small>
                    Added by {authorName(goal.authorId)}
                    {goal.primary ? " · Primary goal" : ""}
                  </small>
                </div>
              ))}
          </section>
        ))}
        {session.review ? (
          <section>
            <h2>Facilitator AI review</h2>
            <p>{(session.review as { overall?: string }).overall}</p>
          </section>
        ) : null}
        <section>
          <h2>Risk matrix used</h2>
          <p>
            Severity and likelihood are scored from 1 to 3. Products 1–2 are Low (I), 3–4 Moderate
            (II), 6 High (III), and 9 Critical (IV). Labels accompany every color.
          </p>
        </section>
        {session.suggestions?.length ? (
          <section>
            <h2>AI advice history</h2>
            {session.suggestions.map((item) => (
              <p key={item.id}>
                <b>
                  Round {item.round} · {item.suggestionType}
                </b>{" "}
                — {item.status} · {item.modelId}
              </p>
            ))}
          </section>
        ) : null}
        <footer>
          <ShieldCheck />
          <p>
            KYTLab supports facilitated safety training. It does not replace a task-specific risk
            assessment, safe work procedure, competent supervision, or applicable requirements. The
            team must verify all AI-generated content before use.
          </p>
          <small>KYTLab English four-round report · model advice remains advisory</small>
        </footer>
      </article>
    </div>
  );
}

function SessionRoute({ id }: { id: string }) {
  const [joining, setJoining] = useState(Boolean(new URLSearchParams(location.search).get("t")));
  const [error, setError] = useState("");
  useEffect(() => {
    const token = new URLSearchParams(location.search).get("t");
    if (!token) return;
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
      path === "/login"
        ? (new URLSearchParams(location.search).get("next") ?? "/")
        : `${path}${location.search}`;
    return <LoginPage onAuthenticated={setUser} next={destination} />;
  }
  if (path === "/login") {
    go("/");
    return <Busy />;
  }
  if (path === "/tasks/new") return <NewTaskPage user={user} onSignOut={signOut} />;
  if (sessionMatch) return <SessionRoute id={sessionMatch[1]} />;
  if (taskMatch) return <TaskPage id={taskMatch[1]} user={user} onSignOut={signOut} />;
  if (reportMatch) return <ReportPage id={reportMatch[1]} user={user} onSignOut={signOut} />;
  if (path === "/scenarios") return <ScenariosPage user={user} onSignOut={signOut} />;
  return <Dashboard user={user} onSignOut={signOut} />;
}
