import {
  buildCommitmentText,
  buildScenarioAltText,
  type ControlCategory,
  controlLabels,
  enContent,
  gateForCompletion,
  gateForRound,
  getDeterministicFeedback,
  getEnContent,
  getNextWorkflowRound,
  getWorkflowSequence,
  type Hazard,
  isCompletePracticalAction,
  isCompleteStructuredHazard,
  type Measure,
  normalizeCheckCall,
  parseSessionEvent,
  type Round,
  reduceSessionEvent,
  riskBand,
  type SessionState,
} from "@kytlab/shared";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  CircleHelp,
  ClipboardCheck,
  CloudOff,
  FileText,
  Flag,
  Image,
  Layers3,
  Lightbulb,
  Loader2,
  MapPin,
  Menu,
  MessageSquareText,
  Moon,
  PenLine,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  ThumbsUp,
  Users,
  Vote,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

type Mutate = (path: string, options?: RequestInit) => Promise<boolean>;

const editableCheckCall = (value: string) => value.replace(/\s*[—-]\s*CHECK!?\s*$/i, "").trim();

const splitKytAssessment = (value: string) => {
  const assessment = value.trim();
  const parts = assessment.match(
    /^(?:(?:KYT lesson|Why it helps|Why it matters):\s*)?([\s\S]*?)\s*\bAsk(?: the team)?:\s*([\s\S]+)$/i,
  );

  if (!parts) return { lesson: assessment, question: "" };

  return {
    lesson: parts[1].trim(),
    question: parts[2].trim(),
  };
};

const setAnnotationHighlight = (annotationId: string, active: boolean) => {
  for (const element of document.querySelectorAll<HTMLElement>(
    `[data-annotation-id="${annotationId}"]`,
  ))
    element.classList.toggle("annotation-highlight", active);
};

type Review = {
  summary: string;
  suggestions: {
    title: string;
    reason: string;
    riskLevel: "low" | "medium" | "high";
  }[];
  questions: string[];
  demo?: boolean;
  suggestionId?: string;
};

type HazardAdvice = {
  improved_body: string;
  improved_hazard_factor: string;
  unsafe_state: string;
  unsafe_act: string;
  accident_type: string;
  praise: string;
  fix_target: string;
  assessment: string;
  suggestionId?: string;
};

const hazardAdviceSnapshot = (hazard: Hazard, session: SessionState) => {
  const annotation = hazard.annotationId
    ? session.annotations.find((item) => item.id === hazard.annotationId)
    : undefined;
  return JSON.stringify({
    annotationId: hazard.annotationId,
    annotation: annotation
      ? {
          xRatio: annotation.xRatio,
          yRatio: annotation.yRatio,
          label: annotation.label,
          updatedAt: annotation.updatedAt,
        }
      : null,
    body: hazard.body,
    updatedAt: hazard.updatedAt,
    cause: hazard.cause ?? null,
    phenomenon: hazard.phenomenon ?? null,
    hazardFactor: hazard.hazardFactor,
    unsafeState: hazard.unsafeState,
    unsafeAction: hazard.unsafeAction,
    accidentType: hazard.accidentType,
  });
};

const api = async <T,>(path: string, options?: RequestInit): Promise<T> => {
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
  const raw = await response.text();
  let data: Record<string, unknown> = {};
  if (raw) {
    try {
      data = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      if (!response.ok) throw new Error("Something went wrong. Please try again.");
      throw new Error("KYTLab received an invalid response. Please try again.");
    }
  }
  if (!response.ok)
    throw new Error(
      typeof data.error === "string" ? data.error : "Something went wrong. Please try again.",
    );
  return data as T;
};

async function waitForSuggestion<T>(sessionId: string, suggestionId: string): Promise<T> {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const state = await api<{ status: string; result: T | null; review?: T; error?: string }>(
      `/api/sessions/${sessionId}/ai/suggestions/${suggestionId}`,
    );
    if (state.status === "completed")
      return { ...((state.review ?? state.result) as object), suggestionId } as T;
    if (state.status === "failed")
      throw new Error(state.error ?? "AI assistance could not complete this request.");
    await new Promise((resolve) => window.setTimeout(resolve, 1_000));
  }
  throw new Error(
    "AI assistance is taking longer than expected. You can close this message and check the saved suggestion history later.",
  );
}

const decideSuggestion = (
  sessionId: string,
  suggestionId: string | undefined,
  decision: "adopted" | "rejected",
) =>
  suggestionId
    ? api(`/api/sessions/${sessionId}/ai/suggestions/${suggestionId}/${decision}`, {
        method: "PATCH",
      })
    : Promise.resolve();

const mutationNotice = (path: string) => {
  if (path === "/api/session/round") return "Round updated";
  if (path === "/api/session/status") return "Session completed";
  if (path.includes("/votes")) return "Vote updated";
  if (path.includes("/key") || path.includes("/risk")) return "Key hazard updated";
  if (path.includes("/hazards")) return "Hazard saved";
  if (path.includes("/measures")) return "Countermeasure updated";
  if (path.includes("/goals")) return "Team goal saved";
  return "Changes saved";
};

function Avatar({
  name,
  initials,
  color,
  online = false,
}: {
  name: string;
  initials: string;
  color: string;
  online?: boolean;
}) {
  return (
    <span
      className="avatar"
      style={{ background: color }}
      role="img"
      aria-label={`${name}${online ? ", online" : ""}`}
    >
      {initials}
      {online && <i aria-hidden="true" />}
    </span>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <span />
      </span>
      <span>
        kyt<span>lab</span>
      </span>
    </div>
  );
}

export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  active = true,
) {
  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const focusable = () =>
      Array.from(
        node?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    focusable()[0]?.focus();
    const handle = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handle);
    return () => {
      document.removeEventListener("keydown", handle);
      previous?.focus();
    };
  }, [active, onClose, ref]);
}

export function SessionApp({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<SessionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [theme, setTheme] = useState(() => localStorage.getItem("kyt-theme") ?? "light");
  const [review, setReview] = useState<Review | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [viewedRound, setViewedRound] = useState<Round | null>(null);
  const [panel, setPanel] = useState<"illustration" | "activities">("activities");
  const [showCall, setShowCall] = useState(false);
  const [callRevision, setCallRevision] = useState<number | null>(null);
  const [showShare, setShowShare] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting" | "offline">(
    navigator.onLine ? "connecting" : "offline",
  );
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const mutationQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const queuedMutationKeysRef = useRef(new Set<string>());
  const evidenceReturnRef = useRef<HTMLElement | null>(null);
  const teamCallRevisionRef = useRef(0);

  useEffect(() => {
    teamCallRevisionRef.current = session?.teamCallRevision ?? 0;
  }, [session?.teamCallRevision]);

  useEffect(() => {
    if (
      !showCall ||
      callRevision === null ||
      session?.workflowVersion !== 2 ||
      (session.teamCallRevision ?? 0) === callRevision
    )
      return;
    setShowCall(false);
    setCallRevision(null);
    setError("The team commitment changed. Start the CHECK! call again.");
  }, [callRevision, session?.teamCallRevision, session?.workflowVersion, showCall]);

  useEffect(() => {
    if (panel === "activities" && evidenceReturnRef.current) {
      evidenceReturnRef.current.focus();
      evidenceReturnRef.current = null;
    }
  }, [panel]);

  const refresh = useCallback(async () => {
    try {
      setSession(await api<SessionState>(`/api/sessions/${sessionId}`));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load session");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("kyt-theme", theme);
  }, [theme]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      setConnection("reconnecting");
    };
    const onOffline = () => {
      setOnline(false);
      setConnection("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  useEffect(() => {
    let socket: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let reconnectTimer = 0;
    let pingTimer = 0;
    let hydrationTimer = 0;
    const scheduleHydration = () => {
      window.clearTimeout(hydrationTimer);
      hydrationTimer = window.setTimeout(refresh, 120);
    };
    const connect = () => {
      if (stopped || !navigator.onLine) {
        setConnection("offline");
        return;
      }
      setConnection(attempt ? "reconnecting" : "connecting");
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${location.host}/api/ws/sessions/${sessionId}`);
      socket.onopen = () => {
        attempt = 0;
        setConnection("live");
        refresh();
        pingTimer = window.setInterval(
          () => socket?.readyState === 1 && socket.send("ping"),
          25_000,
        );
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === "closing-call.started") {
            setCallRevision(teamCallRevisionRef.current);
            setShowCall(true);
          }
          const parsed = parseSessionEvent(message);
          if (parsed) {
            setSession((current) => (current ? reduceSessionEvent(current, parsed) : current));
            if (parsed.type === "participant.joined" && !parsed.payload.participant)
              scheduleHydration();
          } else if (message.type !== "pong") scheduleHydration();
        } catch {
          scheduleHydration();
        }
      };
      socket.onclose = () => {
        window.clearInterval(pingTimer);
        if (stopped) return;
        attempt += 1;
        setConnection(navigator.onLine ? "reconnecting" : "offline");
        const base = Math.min(15_000, 500 * 2 ** Math.min(attempt, 5));
        const delay = base * (0.7 + Math.random() * 0.6);
        reconnectTimer = window.setTimeout(connect, delay);
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(pingTimer);
      window.clearTimeout(hydrationTimer);
      socket?.close();
    };
  }, [refresh, sessionId]);

  const scopedPath = (path: string) => {
    if (path === "/api/session/round") return `/api/sessions/${sessionId}/round`;
    if (path === "/api/session/status") return `/api/sessions/${sessionId}/status`;
    if (path === "/api/ai/review") return `/api/sessions/${sessionId}/ai/review`;
    for (const resource of ["annotations", "hazards", "measures", "goals", "notes"] as const) {
      if (path === `/api/${resource}` || path.startsWith(`/api/${resource}/`)) {
        return `/api/sessions/${sessionId}/${path.slice(5)}`;
      }
    }
    return path;
  };

  const mutate = (path: string, options?: RequestInit): Promise<boolean> => {
    if (!navigator.onLine) {
      setError("You’re offline. Edits cannot be saved until the connection returns.");
      return Promise.resolve(false);
    }
    const key = `${options?.method ?? "GET"}:${path}:${String(options?.body ?? "")}`;
    if (queuedMutationKeysRef.current.has(key)) return Promise.resolve(false);
    queuedMutationKeysRef.current.add(key);
    const perform = async () => {
      setPendingAction(path);
      try {
        await api(scopedPath(path), options);
        await refresh();
        setError("");
        setNotice(mutationNotice(path));
        return true;
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Something went wrong");
        return false;
      } finally {
        setPendingAction(null);
      }
    };
    const queued = mutationQueueRef.current.then(perform, perform);
    mutationQueueRef.current = queued.then(
      () => undefined,
      () => undefined,
    );
    return queued.finally(() => queuedMutationKeysRef.current.delete(key));
  };

  const changeRound = (round: Round) =>
    mutate("/api/session/round", {
      method: "PATCH",
      body: JSON.stringify({ round }),
    });
  const returnToRound = async (round: Round, title: string) => {
    if (
      !window.confirm(
        `Return the live session to “${title}”?\n\nSaved entries stay, but the team must continue through the later steps again.`,
      )
    )
      return;
    if (await changeRound(round)) setViewedRound(null);
  };
  const requestReview = async () => {
    setReviewing(true);
    setError("");
    try {
      const queued = await api<{ suggestionId: string }>(scopedPath("/api/ai/review"), {
        method: "POST",
      });
      setReview(await waitForSuggestion<Review>(sessionId, queued.suggestionId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "AI assistance is unavailable");
    } finally {
      setReviewing(false);
    }
  };

  if (loading)
    return (
      <div className="loading-screen">
        <Brand />
        <Loader2 className="spin" />
        <p>Preparing your training session…</p>
      </div>
    );
  if (!session)
    return (
      <div className="loading-screen">
        <AlertTriangle />
        <h1>Session unavailable</h1>
        <p>{error}</p>
        <button className="button primary" onClick={refresh}>
          Try again
        </button>
      </div>
    );

  const facilitator = session.participants.find((p) => p.id === session.facilitatorId)!;
  const mode = session.mode ?? "standard";
  const version = session.workflowVersion ?? 1;
  const v2 = version === 2;
  const daily = v2 && mode === "daily";
  const content = getEnContent(mode, version);
  const sequence = getWorkflowSequence(mode, version);
  const viewingPast = viewedRound !== null && viewedRound !== session.round;
  const moveMobileTab = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    current: "illustration" | "activities",
  ) => {
    const next =
      event.key === "Home"
        ? "illustration"
        : event.key === "End"
          ? "activities"
          : event.key === "ArrowLeft" || event.key === "ArrowRight"
            ? current === "illustration"
              ? "activities"
              : "illustration"
            : null;
    if (!next) return;
    event.preventDefault();
    setPanel(next);
    window.requestAnimationFrame(() => document.getElementById(`${next}-tab`)?.focus());
  };
  const visibleSession: SessionState = viewingPast
    ? {
        ...session,
        round: viewedRound,
        viewer: { ...session.viewer, role: "readonly" },
      }
    : session;
  const currentRound = content.rounds[visibleSession.round];
  const sessionReadOnly = session.status !== "active" || session.viewer.role === "readonly";
  const readOnly = sessionReadOnly || viewingPast;
  const canFacilitate = session.viewer.role === "facilitator" && !viewingPast;
  const nextRound = v2
    ? getNextWorkflowRound(visibleSession.round, mode, version)
    : visibleSession.round < 4
      ? ((visibleSession.round + 1) as Round)
      : null;
  const nextGate =
    nextRound !== null
      ? gateForRound(visibleSession, nextRound)
      : gateForCompletion(visibleSession);
  const showFooterAi = !v2 && visibleSession.round !== 0 && visibleSession.round !== 2;
  const feedback = v2 && visibleSession.round > 0 ? getDeterministicFeedback(visibleSession) : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          className="brand-button"
          aria-label="Back to dashboard"
          onClick={() => {
            location.href = "/";
          }}
        >
          <Brand />
        </button>
        <div className="top-actions">
          <button
            className="icon-button"
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          >
            {theme === "light" ? <Moon /> : <Sun />}
          </button>
          <Avatar {...facilitator} online />
          <button
            className="icon-button mobile-menu"
            aria-label={`${showMobileMenu ? "Close" : "Open"} session menu`}
            aria-expanded={showMobileMenu}
            onClick={() => setShowMobileMenu(!showMobileMenu)}
          >
            {showMobileMenu ? <X /> : <Menu />}
          </button>
        </div>
      </header>

      <main>
        <section className="session-heading">
          <div className="heading-left">
            <div>
              <div className="eyebrow-line">
                <span className={`live-dot ${session.status === "completed" ? "completed" : ""}`}>
                  {session.status === "completed" ? <CheckCircle2 /> : <Radio />}{" "}
                  {session.status === "completed" ? "Completed" : "Live session"}
                </span>
                <span>·</span>
                <span>{session.teamName}</span>
                {v2 && (
                  <span className="mode-badge">
                    {daily ? "Legacy Daily session" : "Basic Four-Round KYT"}
                  </span>
                )}
              </div>
              <h1>{session.title}</h1>
            </div>
          </div>
          <div className="session-actions">
            <details className="presence-menu">
              <summary className="presence" aria-label="Show participant status">
                <span className="avatar-stack">
                  {session.participants.slice(0, 3).map((p) => (
                    <Avatar key={p.id} {...p} />
                  ))}
                </span>
                <span>
                  <b>{session.participants.filter((p) => p.online).length} online</b>
                  <small>
                    {session.participants.length}{" "}
                    {session.participants.length === 1 ? "participant" : "participants"}
                  </small>
                </span>
              </summary>
              <div className="participant-popover">
                <header>
                  <b>Live team</b>
                  <small>Connection and readiness</small>
                </header>
                {session.participants.map((participant) => {
                  const check = session.healthChecks.find((item) => item.userId === participant.id);
                  return (
                    <div className="participant-status-row" key={participant.id}>
                      <Avatar {...participant} />
                      <span>
                        <b>{participant.name}</b>
                        <small>
                          {participant.role === "facilitator" ? "Facilitator" : "Participant"}
                        </small>
                      </span>
                      <span
                        className={`participant-state ${participant.online ? "online" : "offline"}`}
                      >
                        {participant.online ? "Online" : "Offline"}
                      </span>
                      <span
                        className={`participant-state ${check?.ready && check.fitForWork ? "ready" : "pending"}`}
                      >
                        {check?.ready && check.fitForWork ? "Ready" : "Readiness pending"}
                      </span>
                    </div>
                  );
                })}
                <p>
                  <Wifi aria-hidden="true" /> Changes sync live while this indicator says Live.
                </p>
              </div>
            </details>
            <span className={`connection-pill ${connection}`} aria-live="polite">
              {connection === "live" ? (
                <Wifi />
              ) : connection === "offline" ? (
                <WifiOff />
              ) : (
                <RefreshCw className="spin" />
              )}
              {connection === "live"
                ? session.status === "active"
                  ? "Live"
                  : "Connected"
                : connection === "offline"
                  ? "Offline"
                  : "Reconnecting"}
            </span>
            <button className="button secondary session-help" onClick={() => setShowTutorial(true)}>
              <CircleHelp /> How it works
            </button>
            {session.shareToken && (
              <button className="button secondary" onClick={() => setShowShare(true)}>
                <Users /> Invite team
              </button>
            )}
            <button
              className="button secondary"
              onClick={() => window.open(`/report/${session.id}`, "_blank")}
            >
              <FileText /> Report
            </button>
            {canFacilitate && session.status !== "active" && (
              <button
                className="button secondary"
                onClick={() =>
                  mutate("/api/session/status", {
                    method: "PATCH",
                    body: JSON.stringify({ status: "active" }),
                  })
                }
              >
                <RefreshCw /> Reopen
              </button>
            )}
            {canFacilitate && session.status === "completed" && (
              <button
                className="button secondary"
                onClick={() =>
                  mutate("/api/session/status", {
                    method: "PATCH",
                    body: JSON.stringify({ status: "archived" }),
                  })
                }
              >
                Archive
              </button>
            )}
            {canFacilitate && (
              <button
                className="button ghost danger-text"
                onClick={async () => {
                  if (!window.confirm("Delete this training session and its collaborative record?"))
                    return;
                  if (await mutate(`/api/sessions/${session.id}`, { method: "DELETE" }))
                    location.href = "/";
                }}
              >
                Delete
              </button>
            )}
          </div>
        </section>

        <section
          className="round-rail"
          aria-label="Training progress"
          style={{ gridTemplateColumns: `repeat(${sequence.length}, 1fr)` }}
        >
          {sequence.map((round, index) => {
            const meta = content.rounds[round];
            const active = visibleSession.round === round;
            const currentIndex = sequence.indexOf(session.round);
            const passed = currentIndex > index;
            const gate = gateForRound(session, round);
            const isLiveStep = session.round === round;
            const reachable = !v2 || passed || isLiveStep || (round === nextRound && gate.allowed);
            const disabled =
              active ||
              (v2
                ? !reachable ||
                  (!passed &&
                    !isLiveStep &&
                    (sessionReadOnly || session.viewer.role !== "facilitator"))
                : sessionReadOnly || session.viewer.role !== "facilitator" || !gate.allowed);
            return (
              <button
                key={round}
                className={`${active ? "active" : ""} ${passed ? "passed" : ""} ${round === 0 ? "preparation-step" : ""}`}
                disabled={disabled}
                title={
                  viewingPast
                    ? "Reviewing saved work. Return to the live step to continue."
                    : sessionReadOnly
                      ? "Completed sessions are read-only."
                      : !gate.allowed && (!v2 || round === nextRound)
                        ? gate.reason
                        : v2 && !reachable && !active
                          ? "Complete the current training step before moving forward."
                          : undefined
                }
                onClick={() => {
                  if (passed) setViewedRound(round);
                  else if (isLiveStep) setViewedRound(null);
                  else void changeRound(round);
                }}
                aria-label={`${passed ? "Review" : isLiveStep ? "Return to live step" : meta.eyebrow}: ${meta.title}`}
                aria-current={active ? "step" : undefined}
              >
                <span className="round-number">
                  {passed ? <Check /> : round === 0 ? <ClipboardCheck /> : index}
                </span>
                <span>
                  <small>{meta.eyebrow}</small>
                  <b>{meta.title}</b>
                </span>
              </button>
            );
          })}
        </section>

        {!online && (
          <div className="offline-banner" role="status">
            <CloudOff />
            <span>
              <b>You’re offline.</b> Live updates will resume when the connection returns. Edits
              cannot be saved while offline.
            </span>
          </div>
        )}
        {notice && (
          <div className="toast-success" role="status">
            <CheckCircle2 />
            {notice}
          </div>
        )}
        {error && (
          <div className="toast-error" role="alert">
            <AlertTriangle />
            {error}
            <button onClick={() => setError("")}>
              <X />
            </button>
          </div>
        )}
        {showMobileMenu && (
          <div className="mobile-session-menu">
            <div>
              <span className={`connection-pill ${connection}`}>
                {connection === "live" ? <Wifi /> : <WifiOff />}
                {connection === "live" ? "Live collaboration" : "Connection unavailable"}
              </span>
            </div>
            {session.shareToken && (
              <button
                onClick={() => {
                  setShowShare(true);
                  setShowMobileMenu(false);
                }}
              >
                <Users /> Invite team
              </button>
            )}
            <button
              onClick={() => {
                window.open(`/report/${session.id}`, "_blank");
                setShowMobileMenu(false);
              }}
            >
              <FileText /> Open report
            </button>
            <button onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
              {theme === "light" ? <Moon /> : <Sun />} {theme === "light" ? "Dark" : "Light"} theme
            </button>
          </div>
        )}

        <div className="mobile-tabs" role="tablist" aria-label="Session workspace">
          <button
            id="illustration-tab"
            role="tab"
            aria-selected={panel === "illustration"}
            aria-controls="illustration-panel"
            tabIndex={panel === "illustration" ? 0 : -1}
            className={panel === "illustration" ? "active" : ""}
            onClick={() => setPanel("illustration")}
            onKeyDown={(event) => moveMobileTab(event, "illustration")}
          >
            Illustration
          </button>
          <button
            id="activities-tab"
            role="tab"
            aria-selected={panel === "activities"}
            aria-controls="activities-panel"
            tabIndex={panel === "activities" ? 0 : -1}
            className={panel === "activities" ? "active" : ""}
            onClick={() => setPanel("activities")}
            onKeyDown={(event) => moveMobileTab(event, "activities")}
          >
            Activities
          </button>
        </div>

        <section className="workspace">
          <div
            id="illustration-panel"
            role="tabpanel"
            aria-labelledby="illustration-tab"
            className={`visual-column ${panel === "illustration" ? "mobile-active" : ""}`}
          >
            <ScenarioCard session={visibleSession} mutate={mutate} />
            <div className="disclaimer">
              <ShieldCheck />
              <p>
                <b>Training only.</b> Check the real task, procedure, and required controls before
                work.
              </p>
            </div>
          </div>

          <aside
            id="activities-panel"
            role="tabpanel"
            aria-labelledby="activities-tab"
            className={`activity-panel ${panel === "activities" ? "mobile-active" : ""}`}
          >
            <div className="round-heading">
              <span>{currentRound.eyebrow}</span>
              <h2>{currentRound.title}</h2>
              <p>{currentRound.question}</p>
            </div>
            {readOnly && (
              <div className="read-only-banner">
                <CheckCircle2 />
                <span>
                  <b>{viewingPast ? "Reviewing saved work" : "Session complete"}</b>
                  {viewingPast
                    ? `The live session is still at ${content.rounds[session.round].title}.`
                    : "This record is read-only. You can still review or print it."}
                </span>
                {viewingPast && (
                  <div className="review-step-actions">
                    <button className="button secondary" onClick={() => setViewedRound(null)}>
                      Return to live step
                    </button>
                    {session.viewer.role === "facilitator" && session.status === "active" && (
                      <button
                        className="button ghost"
                        onClick={() => void returnToRound(visibleSession.round, currentRound.title)}
                      >
                        Edit this step
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {!viewingPast && session.status === "completed" && (
              <section className="completion-card" aria-labelledby="completion-title">
                <CheckCircle2 aria-hidden="true" />
                <div>
                  <small>TRAINING RECORD READY</small>
                  <h3 id="completion-title">Review the team’s report</h3>
                  <p>
                    Check the annotated hazards, chosen control, attendance, and team call record.
                  </p>
                </div>
                <button
                  className="button primary"
                  onClick={() => window.open(`/report/${session.id}`, "_blank")}
                >
                  <FileText /> Open report
                </button>
              </section>
            )}
            {v2 && visibleSession.round > 0 && (
              <MobileEvidenceStrip
                session={visibleSession}
                onViewImage={(trigger) => {
                  evidenceReturnRef.current = trigger;
                  setPanel("illustration");
                }}
              />
            )}
            {visibleSession.round === 0 && (
              <PreparationRound
                session={visibleSession}
                mutate={mutate}
                canFacilitate={canFacilitate}
              />
            )}
            {visibleSession.round === 1 &&
              (v2 ? (
                <GuidedRoundOne session={visibleSession} mutate={mutate} daily={daily} />
              ) : (
                <RoundOne session={visibleSession} mutate={mutate} />
              ))}
            {visibleSession.round === 2 &&
              (v2 ? (
                <GuidedRoundTwo
                  session={visibleSession}
                  mutate={mutate}
                  canFacilitate={canFacilitate}
                />
              ) : (
                <RoundTwo session={visibleSession} mutate={mutate} canFacilitate={canFacilitate} />
              ))}
            {visibleSession.round === 3 &&
              (v2 ? (
                <GuidedRoundThree session={visibleSession} mutate={mutate} daily={daily} />
              ) : (
                <RoundThree session={visibleSession} mutate={mutate} />
              ))}
            {visibleSession.round === 4 &&
              (v2 ? (
                <GuidedRoundFour
                  session={visibleSession}
                  mutate={mutate}
                  canFacilitate={canFacilitate}
                  daily={daily}
                  onStartCall={async () => {
                    try {
                      await api(`/api/sessions/${sessionId}/chant`, { method: "POST" });
                      setCallRevision(session.teamCallRevision ?? 0);
                      setShowCall(true);
                      setError("");
                    } catch (reason) {
                      setError(
                        reason instanceof Error ? reason.message : "Could not start the team call",
                      );
                    }
                  }}
                />
              ) : (
                <RoundFour
                  session={visibleSession}
                  mutate={mutate}
                  canFacilitate={canFacilitate}
                  onStartCall={async () => {
                    try {
                      await api(`/api/sessions/${sessionId}/chant`, { method: "POST" });
                      setCallRevision(session.teamCallRevision ?? 0);
                      setShowCall(true);
                      setError("");
                    } catch (reason) {
                      setError(
                        reason instanceof Error ? reason.message : "Could not start the team call",
                      );
                    }
                  }}
                />
              ))}
            {feedback && <FeedbackPanel feedback={feedback} content={content} />}
            {!viewingPast && (
              <div className="panel-footer">
                {!nextGate.allowed && (
                  <p className="gate-message" role="status" aria-live="polite" aria-atomic="true">
                    <AlertTriangle aria-hidden="true" />
                    {nextGate.reason}
                  </p>
                )}
                <div className="footer-actions">
                  {showFooterAi && (
                    <button
                      className="button ai-button"
                      onClick={requestReview}
                      disabled={reviewing || pendingAction !== null}
                    >
                      {reviewing ? <Loader2 className="spin" /> : <Sparkles />}{" "}
                      {reviewing ? "Reviewing…" : "Improve with AI"}
                    </button>
                  )}
                  {nextRound !== null ? (
                    <button
                      className="button primary"
                      disabled={
                        readOnly || !canFacilitate || !nextGate.allowed || pendingAction !== null
                      }
                      onClick={() =>
                        visibleSession.round === 0
                          ? mutate(`/api/sessions/${sessionId}/start`, { method: "POST" })
                          : changeRound(nextRound)
                      }
                    >
                      {pendingAction === "/api/session/round" ? <Loader2 className="spin" /> : null}
                      {canFacilitate
                        ? visibleSession.round === 0
                          ? v2
                            ? `Start: ${content.rounds[nextRound].title}`
                            : "Start Round 1"
                          : v2
                            ? `Continue: ${content.rounds[nextRound].title}`
                            : `Continue to Round ${visibleSession.round + 1}`
                        : "Waiting for facilitator"}
                    </button>
                  ) : (
                    <button
                      className="button primary"
                      disabled={
                        readOnly || !canFacilitate || !nextGate.allowed || pendingAction !== null
                      }
                      onClick={() =>
                        mutate("/api/session/status", {
                          method: "PATCH",
                          body: JSON.stringify({ status: "completed" }),
                        })
                      }
                    >
                      {readOnly ? (
                        <CheckCircle2 />
                      ) : pendingAction === "/api/session/status" ? (
                        <Loader2 className="spin" />
                      ) : (
                        <Flag />
                      )}{" "}
                      {readOnly
                        ? "Session complete"
                        : canFacilitate
                          ? "Complete session"
                          : "Waiting for facilitator"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        </section>
      </main>
      {review && (
        <AiReviewModal
          review={review}
          round={session.round}
          onClose={() => setReview(null)}
          onDecision={
            review.suggestionId
              ? async (decision) => {
                  await api(
                    `/api/sessions/${session.id}/ai/suggestions/${review.suggestionId}/${decision}`,
                    { method: "PATCH" },
                  );
                  setReview(null);
                  refresh();
                }
              : undefined
          }
        />
      )}
      {showCall && (
        <TeamCallModal
          session={session}
          canFacilitate={canFacilitate}
          onClose={() => {
            setShowCall(false);
            setCallRevision(null);
          }}
          onComplete={
            v2
              ? async () => {
                  if (callRevision === null)
                    throw new Error("The team commitment changed. Start the CHECK! call again.");
                  await api(`/api/sessions/${sessionId}/team-call/complete`, {
                    method: "POST",
                    body: JSON.stringify({ revision: callRevision }),
                  });
                  await refresh();
                }
              : undefined
          }
        />
      )}
      {showShare && session.shareToken && (
        <ShareModal
          session={session}
          shareToken={session.shareToken}
          onClose={() => setShowShare(false)}
        />
      )}
      {showReport && <ReportModal session={session} onClose={() => setShowReport(false)} />}
      {showTutorial && (
        <SessionTutorial
          canFacilitate={session.viewer.role === "facilitator"}
          onClose={() => {
            localStorage.setItem("kyt-session-tutorial-seen", "1");
            setShowTutorial(false);
          }}
        />
      )}
    </div>
  );
}

function PreparationRound({
  session,
  mutate,
  canFacilitate,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
  canFacilitate: boolean;
}) {
  const allReady = session.participants.every((participant) =>
    session.healthChecks.some(
      (check) => check.userId === participant.id && check.fitForWork && check.ready,
    ),
  );
  return (
    <div className="round-content preparation-round">
      <GuideCard>
        <b>Check each session attendee</b>
        <p>Ask: Fit for this task? Role clear? Need help? Pause or reassign if not ready.</p>
      </GuideCard>
      <div className="preparation-check">
        <div>
          <Image aria-hidden="true" />
          <span>
            <b>Worksite illustration</b>
            <small>
              {session.scenario.imageStatus === "ready"
                ? "Ready for facilitator confirmation"
                : "Generation is not complete"}
            </small>
          </span>
        </div>
        <button
          className={`button ${session.imageConfirmedAt ? "secondary" : "primary"}`}
          disabled={!canFacilitate || session.scenario.imageStatus !== "ready"}
          onClick={() =>
            mutate(`/api/sessions/${session.id}/preparation/image`, {
              method: "PATCH",
              body: JSON.stringify({ confirmed: !session.imageConfirmedAt }),
            })
          }
        >
          {session.imageConfirmedAt ? <CheckCircle2 /> : <ClipboardCheck />}{" "}
          {session.imageConfirmedAt ? "Illustration confirmed" : "Confirm illustration"}
        </button>
      </div>
      <div className="section-header">
        <div>
          <h3>Session attendees ready?</h3>
          <span>Record only “Ready”—no medical details.</span>
        </div>
        <span className="count-pill">
          {session.healthChecks.filter((check) => check.fitForWork && check.ready).length}/
          {session.participants.length}
        </span>
      </div>
      <div className="card-list health-list">
        {session.participants.map((participant) => {
          const check = session.healthChecks.find((item) => item.userId === participant.id);
          const ready = Boolean(check?.fitForWork && check?.ready);
          return (
            <div className="health-row" key={participant.id}>
              <span>
                <Avatar {...participant} />
                <span>
                  <b>{participant.name}</b>
                  <small>{participant.role}</small>
                </span>
              </span>
              <button
                className={`button ${ready ? "secondary" : "ghost"}`}
                disabled={!canFacilitate}
                onClick={() =>
                  mutate(`/api/sessions/${session.id}/preparation/health/${participant.id}`, {
                    method: "PUT",
                    body: JSON.stringify({ fitForWork: !ready, ready: !ready }),
                  })
                }
              >
                {ready ? <CheckCircle2 /> : <CircleHelp />} {ready ? "Ready" : "Confirm ready"}
              </button>
            </div>
          );
        })}
      </div>
      {!canFacilitate && (
        <p className="gate-message" role="status" aria-live="polite" aria-atomic="true">
          <Radio aria-hidden="true" /> Waiting for the facilitator to complete preparation.
        </p>
      )}
      {canFacilitate && (!session.imageConfirmedAt || !allReady) && (
        <p className="gate-message" role="status" aria-live="polite" aria-atomic="true">
          <AlertTriangle aria-hidden="true" /> Confirm the illustration and each participant before
          Round 1.
        </p>
      )}
    </div>
  );
}

function ScenarioCard({ session, mutate }: { session: SessionState; mutate: Mutate }) {
  const [draftPoint, setDraftPoint] = useState<{ x: number; y: number } | null>(null);
  const [body, setBody] = useState("");
  const [detailsExpanded, setDetailsExpanded] = useState(session.round <= 1);
  const [markersVisible, setMarkersVisible] = useState(true);
  const quickRef = useRef<HTMLFormElement>(null);
  const v2 = (session.workflowVersion ?? 1) === 2;
  const daily = v2 && session.mode === "daily";
  const closeQuickAdd = useCallback(() => {
    setDraftPoint(null);
    setBody("");
  }, []);
  useDialogFocus(quickRef, closeQuickAdd, Boolean(draftPoint) && !v2);
  const canMoveMarkers =
    session.round === 1 && session.status === "active" && session.viewer.role !== "readonly";
  const canPlaceMarker = canMoveMarkers && !(daily && session.hazards.length >= 1);
  const unmarkedHazards = session.hazards.filter((hazard) => !hazard.annotationId);
  const placeMarker = (x: number, y: number) => {
    if (!canPlaceMarker) return;
    setDraftPoint({ x: Math.max(0.02, Math.min(0.98, x)), y: Math.max(0.02, Math.min(0.98, y)) });
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    if (
      await mutate("/api/hazards", {
        method: "POST",
        body: JSON.stringify({
          body,
          xRatio: draftPoint?.x,
          yRatio: draftPoint?.y,
        }),
      })
    )
      closeQuickAdd();
  };
  return (
    <article className="scenario-card">
      <header>
        <div>
          <span className="section-kicker">
            <MapPin /> Scenario
          </span>
          <h2>{session.scenario.title}</h2>
        </div>
        <span className="scenario-card-actions">
          {canPlaceMarker && (
            <button className="button ghost" onClick={() => placeMarker(0.5, 0.5)}>
              <MapPin /> Add marker
            </button>
          )}
          {session.annotations.length > 0 && (
            <button
              className="button ghost marker-visibility"
              aria-pressed={markersVisible}
              onClick={() => setMarkersVisible(!markersVisible)}
            >
              {markersVisible ? "Hide markers" : "Show markers"}
            </button>
          )}
          <button
            className="icon-button"
            aria-label={`${detailsExpanded ? "Hide" : "Show"} scenario details`}
            aria-expanded={detailsExpanded}
            onClick={() => setDetailsExpanded(!detailsExpanded)}
          >
            <CircleHelp />
          </button>
        </span>
      </header>
      <section
        className={`worksite ${canPlaceMarker ? "placeable" : ""}`}
        aria-label="Worksite illustration and hazard markers"
        tabIndex={canPlaceMarker ? 0 : undefined}
        onClick={(event: ReactMouseEvent<HTMLElement>) => {
          if (
            !canPlaceMarker ||
            (event.target !== event.currentTarget &&
              event.target !== event.currentTarget.querySelector("img"))
          )
            return;
          const canvas = event.currentTarget.getBoundingClientRect();
          placeMarker(
            (event.clientX - canvas.left) / canvas.width,
            (event.clientY - canvas.top) / canvas.height,
          );
        }}
        onKeyDown={(event) => {
          if (!canPlaceMarker || !["Enter", " "].includes(event.key)) return;
          event.preventDefault();
          placeMarker(0.5, 0.5);
        }}
      >
        <img src={session.scenario.imageUrl} alt={buildScenarioAltText(session.scenario)} />
        {markersVisible &&
          session.annotations.map((annotation, index) => {
            const hazards = session.hazards.filter(
              (hazard) => hazard.annotationId === annotation.id,
            );
            return (
              <button
                type="button"
                key={annotation.id}
                className={`marker marker-offset-${index % 4} ${hazards.some((hazard) => hazard.isKey) && session.round > 1 ? "key" : ""}`}
                data-annotation-id={annotation.id}
                style={{
                  left: `${annotation.xRatio * 100}%`,
                  top: `${annotation.yRatio * 100}%`,
                }}
                aria-label={`Hazard marker ${index + 1}: ${hazards.map((hazard) => hazard.body).join("; ")}`}
                title={
                  canMoveMarkers ? "Drag this marker, or use the arrow keys to move it." : undefined
                }
                onMouseEnter={() => setAnnotationHighlight(annotation.id, true)}
                onMouseLeave={() => setAnnotationHighlight(annotation.id, false)}
                onFocus={() => setAnnotationHighlight(annotation.id, true)}
                onBlur={() => setAnnotationHighlight(annotation.id, false)}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => {
                  if (canMoveMarkers) event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={(event) => {
                  event.stopPropagation();
                  if (!canMoveMarkers) return;
                  const canvas = event.currentTarget.closest(".worksite")?.getBoundingClientRect();
                  if (!canvas) return;
                  mutate(`/api/annotations/${annotation.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      xRatio: Math.max(
                        0,
                        Math.min(1, (event.clientX - canvas.left) / canvas.width),
                      ),
                      yRatio: Math.max(
                        0,
                        Math.min(1, (event.clientY - canvas.top) / canvas.height),
                      ),
                    }),
                  });
                }}
                onKeyDown={(event) => {
                  if (
                    !canMoveMarkers ||
                    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  const dx =
                    event.key === "ArrowLeft" ? -0.02 : event.key === "ArrowRight" ? 0.02 : 0;
                  const dy = event.key === "ArrowUp" ? -0.02 : event.key === "ArrowDown" ? 0.02 : 0;
                  mutate(`/api/annotations/${annotation.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      xRatio: Math.max(0, Math.min(1, annotation.xRatio + dx)),
                      yRatio: Math.max(0, Math.min(1, annotation.yRatio + dy)),
                    }),
                  });
                }}
              >
                <span className="marker-hotspot" aria-hidden="true" />
                <span className="marker-leader" aria-hidden="true" />
                <b className="marker-badge">{index + 1}</b>
              </button>
            );
          })}
        {draftPoint && (
          <span
            className="marker draft"
            style={{
              left: `${draftPoint.x * 100}%`,
              top: `${draftPoint.y * 100}%`,
            }}
          >
            <span className="marker-hotspot" aria-hidden="true" />
            <span className="marker-leader" aria-hidden="true" />
            <b className="marker-badge">
              <Plus />
            </b>
          </span>
        )}
        {canPlaceMarker && !draftPoint && (
          <span className="image-hint">
            <MapPin /> Click the exact hazard location
          </span>
        )}
      </section>
      {draftPoint && v2 && (
        <HazardSentenceBuilder
          session={session}
          mutate={mutate}
          markerPoint={draftPoint}
          attachableHazards={unmarkedHazards}
          onClose={closeQuickAdd}
        />
      )}
      {draftPoint && !v2 && (
        <>
          <div className="quick-add-scrim" />
          <form
            ref={quickRef}
            className="quick-add"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-add-title"
            onSubmit={submit}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <b id="quick-add-title">Hazard at this marker</b>
              <button type="button" aria-label="Cancel marker" onClick={closeQuickAdd}>
                <X />
              </button>
            </div>
            <textarea
              autoFocus
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Unsafe condition + unsafe action, resulting in incident type…"
            />
            <button className="button primary" type="submit" disabled={!body.trim()}>
              Add hazard
            </button>
          </form>
        </>
      )}
      {detailsExpanded && (
        <div className="scenario-details">
          <p>{session.scenario.situation}</p>
          <dl>
            <div>
              <dt>Work area</dt>
              <dd>{session.scenario.location}</dd>
            </div>
            <div>
              <dt>People</dt>
              <dd>{session.scenario.people}</dd>
            </div>
            <div>
              <dt>Equipment</dt>
              <dd>{session.scenario.tools}</dd>
            </div>
          </dl>
          <div className="context-note">
            <Lightbulb />
            <span>
              <b>Additional context</b>
              {session.scenario.notes}
            </span>
          </div>
          <SessionNotes session={session} mutate={mutate} />
        </div>
      )}
    </article>
  );
}

function SessionNotes({
  session,
  mutate,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
}) {
  const [body, setBody] = useState("");
  const writable = session.status === "active" && session.viewer.role !== "readonly";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (
      await mutate("/api/notes", {
        method: "POST",
        body: JSON.stringify({ body }),
      })
    )
      setBody("");
  };
  return (
    <div className="session-notes">
      <div className="section-header">
        <div>
          <h3>Shared context notes</h3>
          <span>Visible to everyone in this session</span>
        </div>
      </div>
      {session.notes?.map((note) => (
        <div className="session-note" key={note.id}>
          <span>
            <b>{note.authorName}</b>
            {note.body}
          </span>
          {note.authorId === session.viewer.id && writable && (
            <button
              aria-label="Delete note"
              onClick={() => mutate(`/api/notes/${note.id}`, { method: "DELETE" })}
            >
              <X />
            </button>
          )}
        </div>
      ))}
      {writable && (
        <form onSubmit={submit}>
          <input
            aria-label="Shared context note"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Add information that is not visible in the illustration…"
            maxLength={2000}
          />
          <button className="button secondary" disabled={!body.trim()}>
            <Plus /> Add note
          </button>
        </form>
      )}
    </div>
  );
}

function GuideCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="guide-card">
      <MessageSquareText /> <div>{children}</div>
    </div>
  );
}

function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="empty-state">
      <span>{icon}</span>
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

type WorkflowContent = ReturnType<typeof getEnContent>;

function MobileEvidenceStrip({
  session,
  onViewImage,
}: {
  session: SessionState;
  onViewImage: (trigger: HTMLElement) => void;
}) {
  const focus = session.hazards.find((hazard) => hazard.isKey);
  const markerState =
    session.round === 1
      ? `${session.annotations.length} marker${session.annotations.length === 1 ? "" : "s"} placed`
      : focus
        ? "Priority hazard chosen"
        : `${session.annotations.length} marker${session.annotations.length === 1 ? "" : "s"}`;
  return (
    <div className="evidence-strip">
      <img src={session.scenario.imageUrl} alt="" aria-hidden="true" />
      <span>
        <b>{session.scenario.title}</b>
        <small>{markerState}</small>
      </span>
      <button
        type="button"
        className="button ghost"
        onClick={(event) => onViewImage(event.currentTarget)}
      >
        View full image
      </button>
    </div>
  );
}

function FeedbackPanel({
  feedback,
  content,
}: {
  feedback: ReturnType<typeof getDeterministicFeedback>;
  content: WorkflowContent;
}) {
  return (
    <details className="feedback-panel">
      <summary>
        <span>
          <CheckCircle2 aria-hidden="true" /> Progress feedback
        </span>
        <small>
          {feedback.nextDecision
            ? "Open for the next decision and examples"
            : "All guided checks are complete"}
        </small>
      </summary>
      <div className="feedback-panel-body">
        {feedback.strengths.length > 0 && (
          <div className="feedback-strengths">
            <h3>{content.feedback.strengthsTitle}</h3>
            <ul>
              {feedback.strengths.map((strength) => (
                <li key={strength}>
                  <CheckCircle2 aria-hidden="true" /> {strength}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="feedback-live" role="status" aria-live="polite" aria-atomic="true">
          {feedback.nextDecision ? (
            <div className="feedback-next">
              <h3>
                <ArrowRight aria-hidden="true" /> {content.feedback.nextDecisionTitle}
              </h3>
              <p>{feedback.nextDecision.message}</p>
              {feedback.nextDecision.example && (
                <p className="feedback-example">
                  Example: <em>{feedback.nextDecision.example}</em>
                </p>
              )}
            </div>
          ) : (
            <div className="feedback-complete">
              <ShieldCheck aria-hidden="true" />
              <p>{content.feedback.completionNote}</p>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

function HazardSentenceBuilder({
  session,
  mutate,
  hazard,
  markerPoint,
  attachableHazards = [],
  onClose,
}: {
  session: SessionState;
  mutate: Mutate;
  hazard?: Hazard;
  markerPoint?: { x: number; y: number } | null;
  attachableHazards?: Hazard[];
  onClose: () => void;
}) {
  const [targetHazardId, setTargetHazardId] = useState(
    hazard?.id ?? attachableHazards[0]?.id ?? "",
  );
  const targetHazard = hazard ?? session.hazards.find((item) => item.id === targetHazardId);
  const [sentence, setSentence] = useState(targetHazard?.body ?? "");
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const linkedAnnotation = targetHazard?.annotationId
    ? session.annotations.find((annotation) => annotation.id === targetHazard.annotationId)
    : undefined;
  const evidencePoint = markerPoint
    ? markerPoint
    : linkedAnnotation
      ? { x: linkedAnnotation.xRatio, y: linkedAnnotation.yRatio }
      : null;
  const save = async () => {
    const payload: Record<string, unknown> = {
      body: sentence.trim(),
    };
    if (markerPoint) {
      payload.xRatio = markerPoint.x;
      payload.yRatio = markerPoint.y;
    }
    const saved = targetHazard
      ? await mutate(`/api/hazards/${targetHazard.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        })
      : await mutate("/api/hazards", { method: "POST", body: JSON.stringify(payload) });
    if (saved) onClose();
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="builder-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hazard-builder-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <small>{markerPoint ? "At the selected marker" : "One clear sentence"}</small>
            <h2 id="hazard-builder-title">
              {markerPoint ? "Link marker to danger" : hazard ? "Edit danger" : "Add a danger"}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close danger builder">
            <X />
          </button>
        </header>
        <div className="builder-evidence">
          <div className="builder-evidence-visual">
            <img src={session.scenario.imageUrl} alt={buildScenarioAltText(session.scenario)} />
            {evidencePoint && (
              <i
                className="builder-evidence-marker"
                style={{ left: `${evidencePoint.x * 100}%`, top: `${evidencePoint.y * 100}%` }}
                aria-hidden="true"
              >
                <MapPin />
              </i>
            )}
          </div>
          <span>
            <b>{session.scenario.title}</b>
            <small>{session.scenario.situation}</small>
            {evidencePoint && (
              <small className="builder-marker-description">
                Selected marker: {Math.round(evidencePoint.x * 100)}% from the left and{" "}
                {Math.round(evidencePoint.y * 100)}% from the top of the image.
              </small>
            )}
          </span>
        </div>
        {markerPoint && attachableHazards.length > 0 && !hazard && (
          <label className="marker-target-choice">
            Link this marker to
            <select
              value={targetHazardId}
              onChange={(event) => {
                const nextId = event.target.value;
                setTargetHazardId(nextId);
                setSentence(
                  nextId ? (session.hazards.find((item) => item.id === nextId)?.body ?? "") : "",
                );
              }}
            >
              {attachableHazards.map((item) => (
                <option key={item.id} value={item.id}>
                  Existing danger: {item.body}
                </option>
              ))}
              <option value="">Create a new danger</option>
            </select>
            <small>Existing unmarked dangers are suggested first to avoid duplicates.</small>
          </label>
        )}
        <div className="builder-step">
          <label htmlFor="danger-sentence">Danger sentence</label>
          <textarea
            id="danger-sentence"
            value={sentence}
            onChange={(event) => setSentence(event.target.value)}
            maxLength={1000}
            autoFocus
            placeholder="The blocked view could cause the forklift to strike a pedestrian."
          />
          <small>Say what creates the danger and what could happen.</small>
        </div>
        <footer>
          <button className="button ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" disabled={!sentence.trim()} onClick={save}>
            <PenLine /> {markerPoint ? "Save marker and danger" : "Save danger"}
          </button>
        </footer>
      </section>
    </div>
  );
}

function StructuredHazardCard({
  hazard,
  session,
  mutate,
  readOnly,
  focusLabel,
  managementActions = true,
  footer,
}: {
  hazard: Hazard;
  session: SessionState;
  mutate: Mutate;
  readOnly: boolean;
  focusLabel?: string;
  managementActions?: boolean;
  footer?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [requestedSnapshot, setRequestedSnapshot] = useState<string | null>(null);
  const [adviceError, setAdviceError] = useState("");
  const [undoBody, setUndoBody] = useState<string | null>(null);
  const [advice, setAdvice] = useState<{
    result: HazardAdvice;
    snapshot: string;
    wording: string;
    expectedUpdatedAt?: string;
    expectedAnnotationUpdatedAt: string | null;
  } | null>(null);
  const author = session.participants.find((p) => p.id === hazard.authorId);
  const linkedAnnotation = hazard.annotationId
    ? session.annotations.find((annotation) => annotation.id === hazard.annotationId)
    : undefined;
  const markerIndex = hazard.annotationId
    ? session.annotations.findIndex((annotation) => annotation.id === hazard.annotationId) + 1
    : 0;
  const complete = isCompleteStructuredHazard(hazard);
  const currentSnapshot = hazardAdviceSnapshot(hazard, session);
  const adviceStale = Boolean(advice && advice.snapshot !== currentSnapshot);
  const requestStale = Boolean(
    reviewing && requestedSnapshot && requestedSnapshot !== currentSnapshot,
  );
  const coachingPoints = advice ? splitKytAssessment(advice.result.assessment) : null;
  const coachingFocus = advice?.result.fix_target.trim() || coachingPoints?.lesson || "";
  const coachingReason = advice?.result.fix_target.trim() ? coachingPoints?.lesson : "";
  const requestAdvice = async () => {
    const snapshot = currentSnapshot;
    setReviewing(true);
    setRequestedSnapshot(snapshot);
    setAdviceError("");
    try {
      if (advice?.result.suggestionId) {
        await decideSuggestion(session.id, advice.result.suggestionId, "rejected");
        setAdvice(null);
      }
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/hazards/${hazard.id}`,
        { method: "POST" },
      );
      const result = await waitForSuggestion<HazardAdvice>(session.id, queued.suggestionId);
      setAdvice({
        result,
        snapshot,
        wording: result.improved_body,
        expectedUpdatedAt: hazard.updatedAt,
        expectedAnnotationUpdatedAt: linkedAnnotation?.updatedAt ?? null,
      });
    } catch (reason) {
      setAdviceError(reason instanceof Error ? reason.message : "AI advice is unavailable.");
    } finally {
      setReviewing(false);
      setRequestedSnapshot(null);
    }
  };
  return (
    <div
      className={`hazard-card structured ${hazard.isKey ? "is-key" : ""}`}
      data-annotation-id={hazard.annotationId ?? undefined}
      onMouseEnter={() => hazard.annotationId && setAnnotationHighlight(hazard.annotationId, true)}
      onMouseLeave={() => hazard.annotationId && setAnnotationHighlight(hazard.annotationId, false)}
      onFocus={() => hazard.annotationId && setAnnotationHighlight(hazard.annotationId, true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node))
          hazard.annotationId && setAnnotationHighlight(hazard.annotationId, false);
      }}
    >
      <div className="hazard-top">
        <span className="hazard-id">{markerIndex > 0 ? markerIndex : <AlertTriangle />}</span>
        <p>{hazard.body}</p>
      </div>
      <div className="hazard-meta">
        {author && (
          <span>
            <Avatar {...author} /> {author.name}
          </span>
        )}
        {hazard.isKey && (
          <span className="key-label">
            <Target /> {focusLabel ?? "Priority hazard"}
          </span>
        )}
        {!complete && <span className="coverage-tag">Sentence incomplete</span>}
      </div>
      {(footer || !readOnly) && (
        <div className="hazard-footer">
          {footer}
          {!readOnly && managementActions && (
            <button
              className="mini-action icon-labeled-action"
              onClick={() => setEditing(true)}
              aria-label="Edit danger"
              title="Edit danger"
            >
              <PenLine aria-hidden="true" /> Edit
            </button>
          )}
          {!readOnly && (
            <div className="hazard-advice">
              {!advice && (
                <button
                  className="button ai-button"
                  onClick={requestAdvice}
                  disabled={reviewing}
                  aria-label="Open the KYT coach"
                >
                  {reviewing ? <Loader2 className="spin" /> : <Sparkles />}
                  {reviewing ? "Coaching…" : adviceStale ? "Refresh coaching" : "KYT coach"}
                </button>
              )}
              {requestStale && (
                <p className="advice-stale" role="status" aria-live="polite" aria-atomic="true">
                  This danger changed while advice was being prepared. Request advice again before
                  applying the result.
                </p>
              )}
              {adviceError && (
                <p className="advice-error" role="alert">
                  {adviceError}
                </p>
              )}
              {advice && (
                <div className="advice-draft">
                  <div className="advice-ready">
                    <CheckCircle2 aria-hidden="true" />{" "}
                    {advice.result.improved_body ? "KYT coach" : "Clear as written"}
                  </div>
                  <div className="advice-lesson">
                    <small>What works</small>
                    <p>{advice.result.praise}</p>
                    <small>Make one improvement</small>
                    <div className="advice-coaching">
                      <div className="advice-coaching-focus">
                        <span className="advice-coaching-icon" aria-hidden="true">
                          <Target />
                        </span>
                        <div>
                          <small>Add this detail</small>
                          <p>{coachingFocus}</p>
                        </div>
                      </div>
                      {coachingReason && (
                        <p className="advice-coaching-reason">
                          <b>Why it helps:</b> {coachingReason}
                        </p>
                      )}
                      <div className="advice-statement-guide">
                        <small>Build a clear danger statement</small>
                        <ol aria-label="Three parts of a clear danger statement">
                          <li>
                            <b>What starts it</b>
                            <span>The source or action</span>
                          </li>
                          <li>
                            <b>How it reaches someone</b>
                            <span>The contact or event</span>
                          </li>
                          <li>
                            <b>What harm could happen</b>
                            <span>The injury or incident</span>
                          </li>
                        </ol>
                      </div>
                      {coachingPoints?.question && (
                        <div className="advice-coaching-question">
                          <MessageSquareText aria-hidden="true" />
                          <div>
                            <small>Talk it through</small>
                            <p>{coachingPoints.question}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  {advice.result.improved_body && (
                    <label className="advice-wording">
                      Example wording
                      <small>Edit this example to match what your team observed.</small>
                      <textarea
                        value={advice.wording}
                        onChange={(event) =>
                          setAdvice((current) =>
                            current ? { ...current, wording: event.target.value } : current,
                          )
                        }
                        maxLength={500}
                        disabled={adviceStale}
                      />
                    </label>
                  )}
                  {adviceStale && (
                    <p className="advice-stale" role="status" aria-live="polite" aria-atomic="true">
                      This advice is stale because the saved danger changed. Request fresh advice to
                      continue.
                    </p>
                  )}
                  <div className="advice-actions">
                    <button
                      className="button ghost"
                      onClick={async () => {
                        try {
                          await decideSuggestion(
                            session.id,
                            advice.result.suggestionId,
                            "rejected",
                          );
                          setAdvice(null);
                          setAdviceError("");
                        } catch (reason) {
                          setAdviceError(
                            reason instanceof Error ? reason.message : "Could not dismiss advice.",
                          );
                        }
                      }}
                    >
                      Keep my wording
                    </button>
                    {advice.result.improved_body && (
                      <button
                        className="button primary"
                        disabled={adviceStale || !advice.wording.trim()}
                        onClick={async () => {
                          setUndoBody(hazard.body);
                          const saved = await mutate(`/api/hazards/${hazard.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({
                              body: advice.wording.trim(),
                              expectedUpdatedAt: advice.expectedUpdatedAt,
                              expectedAnnotationUpdatedAt: advice.expectedAnnotationUpdatedAt,
                            }),
                          });
                          if (!saved) return;
                          try {
                            await decideSuggestion(
                              session.id,
                              advice.result.suggestionId,
                              "adopted",
                            );
                            setAdviceError("");
                          } catch (reason) {
                            setAdviceError(
                              reason instanceof Error
                                ? reason.message
                                : "The danger was saved, but the advice decision was not recorded.",
                            );
                          } finally {
                            setAdvice(null);
                          }
                        }}
                      >
                        <Check aria-hidden="true" /> Use this wording
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {undoBody && (
            <button
              className="mini-action undo-action"
              onClick={async () => {
                if (
                  await mutate(`/api/hazards/${hazard.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ body: undoBody }),
                  })
                )
                  setUndoBody(null);
              }}
            >
              Undo coach change
            </button>
          )}
          {!readOnly && managementActions && (
            <button
              className="mini-action danger"
              onClick={() => mutate(`/api/hazards/${hazard.id}`, { method: "DELETE" })}
            >
              Delete
            </button>
          )}
        </div>
      )}
      {editing && (
        <HazardSentenceBuilder
          session={session}
          mutate={mutate}
          hazard={hazard}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function GuidedRoundOne({
  session,
  mutate,
  daily,
}: {
  session: SessionState;
  mutate: Mutate;
  daily: boolean;
}) {
  const [building, setBuilding] = useState(false);
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const completeCount = session.hazards.filter(isCompleteStructuredHazard).length;
  const atDailyLimit = daily && session.hazards.length >= 1;
  return (
    <div className="round-content">
      <div className="section-header">
        <div>
          <h3>{daily ? "Today's hazard" : "Hazards found"}</h3>
          <span>
            {daily
              ? atDailyLimit
                ? "One danger saved — that is all this practice needs."
                : "Save exactly one complete danger sentence."
              : `${completeCount} of 3 minimum hazard statements`}
          </span>
        </div>
        <span className="count-pill">{session.hazards.length}</span>
      </div>
      {session.hazards.length === 0 && (
        <EmptyState
          icon={<AlertTriangle />}
          title={daily ? "No hazard chosen yet" : "No hazards yet"}
          body="Mark the image or add a statement."
        />
      )}
      <div className="card-list">
        {session.hazards.map((hazard) => (
          <StructuredHazardCard
            key={hazard.id}
            hazard={hazard}
            session={session}
            mutate={mutate}
            readOnly={readOnly}
            focusLabel={daily ? "Today's priority hazard" : "Priority hazard"}
          />
        ))}
      </div>
      {!readOnly && !atDailyLimit && (
        <button className="text-button" onClick={() => setBuilding(true)}>
          <PenLine /> Add a hazard
        </button>
      )}
      {building && (
        <HazardSentenceBuilder
          session={session}
          mutate={mutate}
          onClose={() => setBuilding(false)}
        />
      )}
    </div>
  );
}

function GuidedRoundTwo({
  session,
  mutate,
  canFacilitate,
}: {
  session: SessionState;
  mutate: Mutate;
  canFacilitate: boolean;
}) {
  const [showVoting, setShowVoting] = useState(
    session.hazards.some((hazard) => hazard.voterIds.length > 0),
  );
  const currentUserVotes = session.hazards.filter((h) =>
    h.voterIds.includes(session.viewer.id),
  ).length;
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  return (
    <div className="round-content">
      <GuideCard>
        <b>Choose one priority</b>
        <p>Discuss the hazards. The facilitator confirms the one that matters most now.</p>
        <button className="text-button" type="button" onClick={() => setShowVoting(!showVoting)}>
          <Vote /> {showVoting ? "Hide optional vote" : "Use optional quick vote"}
        </button>
      </GuideCard>
      {showVoting && (
        <div className="vote-summary">
          <span>
            <Vote /> Your optional votes remaining
          </span>
          <strong>
            {3 - currentUserVotes} <small>of 3</small>
          </strong>
          <p>Votes help discussion; only the facilitator sets the priority.</p>
        </div>
      )}
      <div className="card-list">
        {[...session.hazards]
          .sort((a, b) => b.voterIds.length - a.voterIds.length)
          .map((hazard) => {
            const mine = hazard.voterIds.includes(session.viewer.id);
            return (
              <StructuredHazardCard
                key={hazard.id}
                hazard={hazard}
                session={session}
                mutate={mutate}
                readOnly={readOnly}
                managementActions={false}
                footer={
                  <>
                    {showVoting && (
                      <button
                        className={`vote-button ${mine ? "selected" : ""}`}
                        disabled={readOnly || (!mine && currentUserVotes >= 3)}
                        title={
                          !mine && currentUserVotes >= 3
                            ? "You have used all three votes."
                            : undefined
                        }
                        onClick={() => mutate(`/api/hazards/${hazard.id}/vote`, { method: "POST" })}
                      >
                        <ThumbsUp /> {mine ? "Remove my vote" : "Vote for discussion"}
                        <b>
                          {hazard.voterIds.length} {hazard.voterIds.length === 1 ? "vote" : "votes"}
                        </b>
                      </button>
                    )}
                    <button
                      className={`confirm-button ${hazard.isKey ? "selected" : ""}`}
                      disabled={readOnly || !canFacilitate}
                      title={
                        !canFacilitate
                          ? "Only the facilitator confirms the priority hazard."
                          : hazard.isKey
                            ? "Remove this priority hazard."
                            : "Choose as the priority hazard."
                      }
                      onClick={() =>
                        mutate(`/api/hazards/${hazard.id}/key`, {
                          method: "PATCH",
                          body: JSON.stringify({ isKey: !hazard.isKey }),
                        })
                      }
                    >
                      {hazard.isKey ? <CheckCircle2 /> : <Target />}
                      {hazard.isKey ? "Facilitator priority" : "Set facilitator priority"}
                    </button>
                  </>
                }
              />
            );
          })}
      </div>
    </div>
  );
}

function PracticalActionBuilder({
  session,
  mutate,
  hazardId,
  measure,
  daily,
  onClose,
}: {
  session: SessionState;
  mutate: Mutate;
  hazardId: string;
  measure?: Measure;
  daily: boolean;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(measure?.title ?? "");
  const [owner, setOwner] = useState(measure?.owner ?? "");
  const [timing, setTiming] = useState(measure?.timing ?? "");
  const [verification, setVerification] = useState(measure?.verification ?? "");
  const [category, setCategory] = useState<ControlCategory>(measure?.category ?? "other");
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const focusHazard = session.hazards.find((hazard) => hazard.id === hazardId);
  const focusAnnotation = focusHazard?.annotationId
    ? session.annotations.find((annotation) => annotation.id === focusHazard.annotationId)
    : undefined;
  const save = async () => {
    const payload = {
      title: title.trim(),
      owner: owner.trim() || null,
      timing: timing.trim() || null,
      verification: verification.trim() || null,
      category,
    };
    const saved = measure
      ? await mutate(`/api/measures/${measure.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        })
      : await mutate("/api/measures", {
          method: "POST",
          body: JSON.stringify({ hazardId, ...payload }),
        });
    if (saved) onClose();
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="builder-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="action-builder-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <small>{daily ? "ONE CLEAR ACTION" : "WHO · WHAT · WHEN · CHECK"}</small>
            <h2 id="action-builder-title">
              {measure ? "Edit control action" : "Add a control action"}
            </h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close action builder">
            <X />
          </button>
        </header>
        {focusHazard && (
          <div className="builder-evidence">
            <div className="builder-evidence-visual action-evidence-crop">
              <img src={session.scenario.imageUrl} alt="" aria-hidden="true" />
              {focusAnnotation && (
                <i
                  className="builder-evidence-marker"
                  style={{
                    left: `${focusAnnotation.xRatio * 100}%`,
                    top: `${focusAnnotation.yRatio * 100}%`,
                  }}
                  aria-hidden="true"
                >
                  <Target />
                </i>
              )}
            </div>
            <span>
              <b>Priority hazard</b>
              <small>{focusHazard.body}</small>
            </span>
          </div>
        )}
        <div className="builder-step action-builder-fields">
          <label htmlFor="practical-action">What will we do?</label>
          <textarea
            id="practical-action"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={500}
            autoFocus
            placeholder="Stop at the blind corner and sound the horn."
          />
          {!daily && (
            <>
              <div className="action-field-grid">
                <label>
                  Who?
                  <input
                    value={owner}
                    onChange={(event) => setOwner(event.target.value)}
                    maxLength={200}
                    placeholder="Forklift operator"
                  />
                </label>
                <label>
                  When?
                  <input
                    value={timing}
                    onChange={(event) => setTiming(event.target.value)}
                    maxLength={500}
                    placeholder="Before entering the aisle"
                  />
                </label>
              </div>
              <label>
                How will we check it?
                <input
                  value={verification}
                  onChange={(event) => setVerification(event.target.value)}
                  maxLength={500}
                  placeholder="The route is visibly clear"
                />
                <small>
                  Use something another person can observe, such as “guard locked” or “route visibly
                  clear.”
                </small>
              </label>
            </>
          )}
          <label>
            Control type
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value as ControlCategory)}
            >
              {(Object.entries(controlLabels) as [ControlCategory, string][]).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ),
              )}
            </select>
            <small className="control-hierarchy-help">
              Prefer removing or isolating the hazard before relying on procedures, signs, training,
              or PPE.
            </small>
          </label>
          {title.trim() && (
            <div className="action-live-preview" aria-live="polite">
              <small>LIVE PREVIEW</small>
              <p>
                {owner.trim() || "Someone"} will {title.trim()}{" "}
                {timing.trim() ? timing.trim().toLowerCase() : "at the agreed time"}.
              </p>
              {verification.trim() && (
                <p>
                  <b>Check:</b> {verification.trim()}
                </p>
              )}
            </div>
          )}
        </div>
        <footer>
          <button className="button ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="button primary"
            disabled={
              !title.trim() || (!daily && (!owner.trim() || !timing.trim() || !verification.trim()))
            }
            onClick={save}
          >
            <PenLine /> Save action
          </button>
        </footer>
      </section>
    </div>
  );
}

function PracticalActionCard({
  measure,
  session,
  mutate,
  readOnly,
  daily,
}: {
  measure: Measure;
  session: SessionState;
  mutate: Mutate;
  readOnly: boolean;
  daily: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<{
    title: string;
    detail: string;
    reason: string;
    suggestionId?: string;
  } | null>(null);
  const [adviceError, setAdviceError] = useState("");
  const complete = daily ? Boolean(measure.title.trim()) : isCompletePracticalAction(measure);
  const askAi = async () => {
    setBusy(true);
    setAdviceError("");
    try {
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/measures/${measure.id}`,
        { method: "POST" },
      );
      setSuggestion(await waitForSuggestion(session.id, queued.suggestionId));
    } catch (reason) {
      setAdviceError(reason instanceof Error ? reason.message : "AI advice is unavailable.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`measure-card ${measure.adopted ? "adopted" : ""}`}>
      <div className="measure-icon">
        <Layers3 />
      </div>
      <div className="measure-copy">
        <span>{daily ? "Today's action" : "Control action"}</span>
        <p className="action-sentence">{measure.title}</p>
        {daily && measure.detail && <p className="action-coaching-detail">{measure.detail}</p>}
        {!daily && (
          <dl className="action-parts">
            <div>
              <dt>Who</dt>
              <dd>{measure.owner || "Not set"}</dd>
            </div>
            <div>
              <dt>When</dt>
              <dd>{measure.timing || "Not set"}</dd>
            </div>
            <div>
              <dt>Check</dt>
              <dd>{measure.verification || "Not set"}</dd>
            </div>
          </dl>
        )}
        {!readOnly && (
          <div className="item-actions">
            <button onClick={() => setEditing(true)} aria-label="Edit control action">
              <PenLine aria-hidden="true" /> Edit
            </button>
            <button onClick={askAi} disabled={busy} aria-label="Open the KYT coach for this action">
              {busy ? <Loader2 className="spin" /> : <Sparkles />}{" "}
              {busy ? "Coaching…" : "KYT coach"}
            </button>
            <button
              className="danger"
              onClick={() => mutate(`/api/measures/${measure.id}`, { method: "DELETE" })}
            >
              Delete
            </button>
          </div>
        )}
        {adviceError && (
          <p className="advice-error" role="alert">
            {adviceError}
          </p>
        )}
        {suggestion && (
          <div className="compact-ai-suggestion">
            <small>KYT lesson</small>
            <p>{suggestion.reason}</p>
            <blockquote>
              <b>Editable example</b>
              <span>{suggestion.title}</span>
              <small>{suggestion.detail}</small>
            </blockquote>
            <button
              className="button primary"
              onClick={async () => {
                const saved = await mutate(`/api/measures/${measure.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ title: suggestion.title, detail: suggestion.detail }),
                });
                if (!saved) return;
                await decideSuggestion(session.id, suggestion.suggestionId, "adopted");
                setSuggestion(null);
              }}
            >
              <Check /> Use example
            </button>
            <button
              className="button ghost"
              onClick={async () => {
                await decideSuggestion(session.id, suggestion.suggestionId, "rejected");
                setSuggestion(null);
              }}
            >
              Dismiss
            </button>
          </div>
        )}
      </div>
      {daily ? (
        <span className="adopt-button selected static">
          <Check aria-hidden="true" />
          Adopted
        </span>
      ) : (
        <button
          className={`adopt-button ${measure.adopted ? "selected" : ""}`}
          disabled={readOnly || !complete}
          title={!complete ? "Complete who, what, when, and check first." : undefined}
          onClick={() => mutate(`/api/measures/${measure.id}/adopt`, { method: "PATCH" })}
        >
          {measure.adopted ? <Check /> : <Plus />}
          {measure.adopted ? "Priority" : "Make priority"}
        </button>
      )}
      {editing && (
        <PracticalActionBuilder
          session={session}
          mutate={mutate}
          hazardId={measure.hazardId}
          measure={measure}
          daily={daily}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function GuidedRoundThree({
  session,
  mutate,
  daily,
}: {
  session: SessionState;
  mutate: Mutate;
  daily: boolean;
}) {
  const [buildingFor, setBuildingFor] = useState<string | null>(null);
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const focuses = session.hazards.filter((hazard) => hazard.isKey);
  const atDailyLimit = daily && session.measures.length >= 1;
  return (
    <div className="round-content">
      {!focuses.length && (
        <EmptyState
          icon={<Target />}
          title="No priority hazard yet"
          body={daily ? "Save today's hazard first." : "Choose one priority hazard first."}
        />
      )}
      {focuses.map((focus) => {
        const actions = session.measures.filter((measure) => measure.hazardId === focus.id);
        const atLimit = daily ? atDailyLimit : actions.length >= 3;
        const adopted = actions.some(
          (measure) =>
            measure.adopted &&
            (daily ? Boolean(measure.title.trim()) : isCompletePracticalAction(measure)),
        );
        return (
          <section className="focus-action-group" key={focus.id}>
            <div className="key-hazard-summary">
              <span>
                <Target aria-hidden="true" />
              </span>
              <div>
                <small>{daily ? "Today's priority hazard" : "Priority hazard"}</small>
                <p>{focus.body}</p>
              </div>
            </div>
            <div className="section-header">
              <div>
                <h3>Control actions</h3>
                <span>
                  {daily
                    ? "Add one clear action"
                    : adopted
                      ? `${actions.length} of 2–3 actions · team goal chosen`
                      : `${actions.length} of 2–3 actions`}
                </span>
              </div>
              <span className="count-pill">{actions.length}</span>
            </div>
            <div className="measure-list">
              {actions.map((measure) => (
                <PracticalActionCard
                  key={measure.id}
                  measure={measure}
                  session={session}
                  mutate={mutate}
                  readOnly={readOnly}
                  daily={daily}
                />
              ))}
            </div>
            {!readOnly && !atLimit && (
              <button className="text-button" onClick={() => setBuildingFor(focus.id)}>
                <PenLine /> Add control action
              </button>
            )}
            {buildingFor === focus.id && (
              <PracticalActionBuilder
                session={session}
                mutate={mutate}
                hazardId={focus.id}
                daily={daily}
                onClose={() => setBuildingFor(null)}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}

function GuidedRoundFour({
  session,
  mutate,
  canFacilitate,
  daily,
  onStartCall,
}: {
  session: SessionState;
  mutate: Mutate;
  canFacilitate: boolean;
  daily: boolean;
  onStartCall: () => void;
}) {
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const focusIds = new Set(
    session.hazards.filter((hazard) => hazard.isKey).map((hazard) => hazard.id),
  );
  const adopted = session.measures.filter(
    (measure) =>
      focusIds.has(measure.hazardId) &&
      measure.adopted &&
      (daily ? Boolean(measure.title.trim()) : isCompletePracticalAction(measure)),
  );
  const goal = session.goals.find((item) => item.primary) ?? session.goals[0];
  const [measureId, setMeasureId] = useState(goal?.measureId ?? adopted[0]?.id ?? "");
  const [body, setBody] = useState(goal?.body ?? "");
  const [callout, setCallout] = useState(editableCheckCall(goal?.callout ?? ""));
  const [editingCall, setEditingCall] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [aiCandidate, setAiCandidate] = useState<{
    body: string;
    callout: string;
    feedback?: string;
    suggestionId?: string;
  } | null>(null);
  const [commitmentCandidates, setCommitmentCandidates] = useState<
    Array<{ body: string; callout: string }>
  >([]);
  const [commitmentSuggestionId, setCommitmentSuggestionId] = useState<string>();
  const chosen =
    session.measures.find((measure) => measure.id === (measureId || goal?.measureId)) ?? adopted[0];
  const commitment = chosen
    ? buildCommitmentText({
        owner: chosen.owner ?? "",
        title: chosen.title,
        timing: chosen.timing ?? "",
        verification: chosen.verification ?? "",
      })
    : "";
  const selectedBody = body.trim() || commitment;
  const normalizedCall = normalizeCheckCall(callout);
  const suggestCommitment = async () => {
    if (!chosen) return;
    setSuggesting(true);
    setSuggestionError("");
    try {
      if (commitmentSuggestionId) {
        await decideSuggestion(session.id, commitmentSuggestionId, "rejected");
        setCommitmentCandidates([]);
        setCommitmentSuggestionId(undefined);
      }
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/commitments`,
        {
          method: "POST",
          body: JSON.stringify({ measureId: chosen.id, goal: selectedBody, callout }),
        },
      );
      const result = await waitForSuggestion<{
        candidates: Array<{ body: string; callout: string }>;
        suggestionId?: string;
      }>(session.id, queued.suggestionId);
      setCommitmentCandidates(
        result.candidates.map((candidate) => ({
          body: candidate.body,
          callout: normalizeCheckCall(candidate.callout),
        })),
      );
      setCommitmentSuggestionId(result.suggestionId);
    } catch (reason) {
      setSuggestionError(
        reason instanceof Error ? reason.message : "AI suggestions are unavailable.",
      );
    } finally {
      setSuggesting(false);
    }
  };
  const improveSavedGoal = async () => {
    if (!goal) return;
    setSuggesting(true);
    setSuggestionError("");
    try {
      if (aiCandidate?.suggestionId) {
        await decideSuggestion(session.id, aiCandidate.suggestionId, "rejected");
        setAiCandidate(null);
      }
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/goals/${goal.id}`,
        { method: "POST" },
      );
      const result = await waitForSuggestion<{
        rewrite: string;
        feedback: string;
        suggestionId?: string;
      }>(session.id, queued.suggestionId);
      setAiCandidate({
        body: result.rewrite,
        callout: goal.callout,
        feedback: result.feedback,
        suggestionId: result.suggestionId,
      });
    } catch (reason) {
      setSuggestionError(
        reason instanceof Error ? reason.message : "AI suggestions are unavailable.",
      );
    } finally {
      setSuggesting(false);
    }
  };
  const saveGoal = async (event: FormEvent) => {
    event.preventDefault();
    if (!chosen || !selectedBody || !normalizedCall) return;
    const payload = JSON.stringify({
      measureId: chosen.id,
      body: selectedBody,
      callout: normalizedCall,
    });
    const saved = goal
      ? await mutate(`/api/goals/${goal.id}`, { method: "PATCH", body: payload })
      : await mutate("/api/goals", { method: "POST", body: payload });
    if (saved) {
      if (commitmentSuggestionId) {
        const usedCandidate = commitmentCandidates.some(
          (candidate) =>
            candidate.body === selectedBody &&
            normalizeCheckCall(candidate.callout) === normalizedCall,
        );
        await decideSuggestion(
          session.id,
          commitmentSuggestionId,
          usedCandidate ? "adopted" : "rejected",
        );
      }
      if (
        aiCandidate?.suggestionId &&
        selectedBody === aiCandidate.body &&
        normalizedCall === aiCandidate.callout
      )
        await decideSuggestion(session.id, aiCandidate.suggestionId, "adopted");
      setAiCandidate(null);
      setCommitmentCandidates([]);
      setCommitmentSuggestionId(undefined);
      setEditingCall(false);
    }
  };
  const showForm = !readOnly && (!goal || editingCall);
  return (
    <div className="round-content">
      {!adopted.length && (
        <EmptyState
          icon={<Layers3 />}
          title="No team-goal action yet"
          body={
            daily
              ? "Save one complete practical action in the previous step first."
              : "Choose one complete control action in Round 3 first."
          }
        />
      )}
      {goal && !editingCall && (
        <div className="goal-card">
          <div className="goal-top">
            <span>
              <Flag />
            </span>
            <div>
              <small>Team action goal</small>
              <h3>{goal.body}</h3>
            </div>
          </div>
          {chosen && (
            <div className="linked-control">
              <CheckCircle2 />
              <span>
                <small>{daily ? "Today's action" : "Chosen control action"}</small>
                {chosen.title}
              </span>
            </div>
          )}
          <div className="callout">
            <Target />
            <div>
              <small>Point-and-call</small>
              <strong>{goal.callout}</strong>
            </div>
          </div>
          {!readOnly && (
            <div className="goal-actions">
              <button
                onClick={() => {
                  setCallout(editableCheckCall(goal.callout));
                  setBody(goal.body);
                  setMeasureId(goal.measureId ?? adopted[0]?.id ?? "");
                  setEditingCall(true);
                }}
              >
                Edit
              </button>
              {daily && (
                <button onClick={improveSavedGoal} disabled={suggesting}>
                  {suggesting ? <Loader2 className="spin" /> : <Sparkles />}
                  {suggesting ? "Coaching…" : "KYT coach"}
                </button>
              )}
              {!daily && (
                <button
                  className="danger"
                  onClick={() => mutate(`/api/goals/${goal.id}`, { method: "DELETE" })}
                >
                  Delete
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {daily && suggestionError && !showForm && (
        <p className="advice-error" role="alert">
          {suggestionError}
        </p>
      )}
      {daily && aiCandidate && goal && !editingCall && (
        <div className="compact-ai-suggestion">
          <small>KYT lesson</small>
          <p>{aiCandidate.feedback || "A clearer team goal suggestion."}</p>
          <blockquote>
            <b>Editable example</b>
            <span>{aiCandidate.body}</span>
          </blockquote>
          <button
            className="button primary"
            onClick={() => {
              setBody(aiCandidate.body);
              setCallout(editableCheckCall(aiCandidate.callout));
              setEditingCall(true);
            }}
          >
            <Check /> Use in draft
          </button>
          <button
            className="button ghost"
            onClick={async () => {
              await decideSuggestion(session.id, aiCandidate.suggestionId, "rejected");
              setAiCandidate(null);
            }}
          >
            Dismiss
          </button>
        </div>
      )}
      {showForm && adopted.length > 0 && (
        <form className="goal-form" onSubmit={saveGoal}>
          {!daily && adopted.length > 1 && (
            <fieldset className="measure-choice">
              <legend>Which action is the team's priority?</legend>
              {adopted.map((measure) => (
                <label key={measure.id}>
                  <input
                    type="radio"
                    name="priority-action"
                    checked={(measureId || goal?.measureId) === measure.id}
                    onChange={() => setMeasureId(measure.id)}
                  />
                  <span>{measure.title}</span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="commitment-preview">
            <small>Team action goal</small>
            <textarea
              aria-label="Team action goal"
              value={selectedBody}
              onChange={(event) => setBody(event.target.value)}
              maxLength={1000}
            />
          </div>
          <div className="ai-choice-panel">
            <button
              type="button"
              className="button ai-button"
              onClick={suggestCommitment}
              disabled={suggesting || !chosen}
              aria-label="Suggest team commitments with the KYT coach"
            >
              {suggesting ? <Loader2 className="spin" /> : <Sparkles />}
              {suggesting ? "Coaching…" : "Suggest commitments"}
            </button>
            {suggestionError && (
              <p className="advice-error" role="alert">
                {suggestionError}
              </p>
            )}
            {commitmentCandidates.length > 0 && (
              <div className="ai-candidate-wrap">
                <small>Discussion starters</small>
                {commitmentCandidates.map((candidate, index) => (
                  <button
                    type="button"
                    className="ai-candidate"
                    key={`${candidate.body}:${candidate.callout}`}
                    onClick={() => {
                      setBody(candidate.body);
                      setCallout(editableCheckCall(candidate.callout));
                    }}
                  >
                    <span className="ai-option-number" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span>
                      <small className="candidate-label">Team goal</small>
                      <b>{candidate.body}</b>
                      <small className="candidate-label">Point-and-call</small>
                      <span className="candidate-callout">{candidate.callout}</span>
                    </span>
                    <span>Use</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="text-button"
                  onClick={async () => {
                    await decideSuggestion(session.id, commitmentSuggestionId, "rejected");
                    setCommitmentCandidates([]);
                    setCommitmentSuggestionId(undefined);
                  }}
                >
                  Keep ours
                </button>
              </div>
            )}
          </div>
          <label htmlFor="check-call">
            Point-and-call
            <input
              id="check-call"
              value={callout}
              onChange={(event) => setCallout(event.target.value)}
              maxLength={300}
              placeholder="Travel route clear"
            />
          </label>
          <p className="call-preview" aria-live="polite">
            {normalizedCall ? (
              <>
                The team will call: <strong>{normalizedCall}</strong>
              </>
            ) : (
              "Name one visible condition to check. CHECK! is added for you."
            )}
          </p>
          <div>
            {goal && (
              <button type="button" className="button ghost" onClick={() => setEditingCall(false)}>
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="button primary"
              disabled={!chosen || !selectedBody || !normalizedCall}
            >
              <Check /> Save team action goal
            </button>
          </div>
        </form>
      )}
      {goal && (
        <div className="team-call-card">
          <div>
            <span>
              <Radio />
            </span>
            <div>
              <h3>
                {session.teamCallCompletedAt ? "Team call complete" : "Ready for the team call?"}
              </h3>
              <p>
                {session.teamCallCompletedAt
                  ? "The three-repeat call and understanding check are recorded."
                  : "5 prompts · about 60 seconds · everyone participates. Follow the illustrated Look → Point → Check → Call sequence."}
              </p>
            </div>
          </div>
          {session.teamCallCompletedAt ? (
            <span className="count-pill">
              <CheckCircle2 aria-hidden="true" /> Done
            </span>
          ) : canFacilitate ? (
            <button className="button call-button allow-readonly" onClick={onStartCall}>
              <Users /> Start the team call
            </button>
          ) : (
            <span className="count-pill">Facilitator starts the call</span>
          )}
        </div>
      )}
    </div>
  );
}

function HazardCard({
  hazard,
  session,
  footer,
}: {
  hazard: Hazard;
  session: SessionState;
  footer?: React.ReactNode;
}) {
  const author = session.participants.find((p) => p.id === hazard.authorId)!;
  const markerIndex = hazard.annotationId
    ? session.annotations.findIndex((annotation) => annotation.id === hazard.annotationId) + 1
    : 0;
  return (
    <div className={`hazard-card ${hazard.isKey ? "is-key" : ""}`}>
      <div className="hazard-top">
        <span className="hazard-id">{markerIndex > 0 ? markerIndex : <AlertTriangle />}</span>
        <p>{hazard.body}</p>
      </div>
      <div className="hazard-meta">
        <span>
          <Avatar {...author} /> {author.name}
        </span>
        {hazard.isKey && session.round > 1 && (
          <span className="key-label">
            <Target /> Key hazard
          </span>
        )}
        {hazard.accidentType && <span className="coverage-tag">{hazard.accidentType}</span>}
      </div>
      {session.round > 1 && hazard.isKey && <span className="sr-only">Confirmed key hazard.</span>}
      {footer && <div className="hazard-footer">{footer}</div>}
    </div>
  );
}

function RoundOne({
  session,
  mutate,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
}) {
  const [body, setBody] = useState("");
  const [hazardFactor, setHazardFactor] = useState("");
  const [unsafeState, setUnsafeState] = useState("");
  const [unsafeAction, setUnsafeAction] = useState("");
  const [accidentType, setAccidentType] = useState("");
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    if (
      await mutate("/api/hazards", {
        method: "POST",
        body: JSON.stringify({ body, hazardFactor, unsafeState, unsafeAction, accidentType }),
      })
    ) {
      setBody("");
      setHazardFactor("");
      setUnsafeState("");
      setUnsafeAction("");
      setAccidentType("");
    }
  };
  return (
    <div className="round-content">
      <GuideCard>
        <b>Use the complete hazard pattern</b>
        <p>
          <span>Unsafe condition</span>, and <span>unsafe action</span>, resulting in{" "}
          <span>incident type</span>.
        </p>
      </GuideCard>
      <div className="section-header">
        <div>
          <h3>Hazards identified</h3>
          <span>{session.hazards.length} of 3–5 recommended</span>
        </div>
        <span className="count-pill">{session.hazards.length}</span>
      </div>
      <section className="coverage-row" aria-label="Hazard statement coverage">
        <span className={session.hazards.some((hazard) => hazard.unsafeState) ? "covered" : ""}>
          Unsafe conditions
        </span>
        <span className={session.hazards.some((hazard) => hazard.unsafeAction) ? "covered" : ""}>
          Unsafe actions
        </span>
        <span className={session.hazards.some((hazard) => hazard.accidentType) ? "covered" : ""}>
          Incident types
        </span>
      </section>
      <details className="incident-prompts">
        <summary>Check incident types</summary>
        <div>
          {enContent.incidentQuestions.map((item) => (
            <button
              type="button"
              key={item.key}
              title={item.question}
              onClick={() => setAccidentType(item.label)}
            >
              <b>{item.label}</b>
              <span>{item.question}</span>
            </button>
          ))}
        </div>
      </details>
      <div className="card-list">
        {session.hazards.map((hazard) => (
          <HazardCard
            key={hazard.id}
            hazard={hazard}
            session={session}
            footer={
              !readOnly ? (
                <HazardActions hazard={hazard} session={session} mutate={mutate} />
              ) : undefined
            }
          />
        ))}
      </div>
      {!readOnly && (
        <form className="add-form" onSubmit={submit}>
          <label htmlFor="new-hazard">Add a markerless hazard</label>
          <textarea
            id="new-hazard"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Describe what is present, what the person does, and what happens…"
          />
          <details className="hazard-structure">
            <summary>Structure the statement (recommended)</summary>
            <label>
              Hazard source or factor
              <input
                value={hazardFactor}
                onChange={(event) => setHazardFactor(event.target.value)}
                placeholder="Raised guard, wet floor, blocked view…"
              />
            </label>
            <label>
              Unsafe condition
              <input
                value={unsafeState}
                onChange={(event) => setUnsafeState(event.target.value)}
                placeholder="What hazardous state is present?"
              />
            </label>
            <label>
              Unsafe action or exposure
              <input
                value={unsafeAction}
                onChange={(event) => setUnsafeAction(event.target.value)}
                placeholder="What does the person do or encounter?"
              />
            </label>
            <label>
              Incident type
              <select
                value={accidentType}
                onChange={(event) => setAccidentType(event.target.value)}
              >
                <option value="">Choose an incident type…</option>
                {enContent.incidentQuestions.map((item) => (
                  <option key={item.key} value={item.label}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </details>
          <div>
            <span>Be specific and observable.</span>
            <button className="button secondary" type="submit" disabled={!body.trim()}>
              <Plus /> Add hazard
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function HazardActions({
  hazard,
  session,
  mutate,
}: {
  hazard: Hazard;
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(hazard.body);
  const [reviewing, setReviewing] = useState(false);
  const [requestedSnapshot, setRequestedSnapshot] = useState<string | null>(null);
  const [adviceError, setAdviceError] = useState("");
  const [suggestion, setSuggestion] = useState<
    | (HazardAdvice & {
        snapshot: string;
        draftBody: string;
        draftHazardFactor: string;
        draftUnsafeState: string;
        draftUnsafeAction: string;
        draftAccidentType: string;
        expectedUpdatedAt?: string;
        expectedAnnotationUpdatedAt: string | null;
      })
    | null
  >(null);
  const linkedAnnotation = hazard.annotationId
    ? session.annotations.find((annotation) => annotation.id === hazard.annotationId)
    : undefined;
  const currentSnapshot = hazardAdviceSnapshot(hazard, session);
  const suggestionStale = Boolean(suggestion && suggestion.snapshot !== currentSnapshot);
  const requestStale = Boolean(
    reviewing && requestedSnapshot && requestedSnapshot !== currentSnapshot,
  );
  const review = async () => {
    const snapshot = currentSnapshot;
    setReviewing(true);
    setRequestedSnapshot(snapshot);
    setAdviceError("");
    try {
      if (suggestion?.suggestionId) {
        await decideSuggestion(session.id, suggestion.suggestionId, "rejected");
        setSuggestion(null);
      }
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/hazards/${hazard.id}`,
        { method: "POST" },
      );
      const result = await waitForSuggestion<HazardAdvice>(session.id, queued.suggestionId);
      setSuggestion({
        ...result,
        snapshot,
        draftBody: result.improved_body,
        draftHazardFactor: result.improved_hazard_factor,
        draftUnsafeState: result.unsafe_state,
        draftUnsafeAction: result.unsafe_act,
        draftAccidentType: result.accident_type,
        expectedUpdatedAt: hazard.updatedAt,
        expectedAnnotationUpdatedAt: linkedAnnotation?.updatedAt ?? null,
      });
    } catch (reason) {
      setAdviceError(reason instanceof Error ? reason.message : "AI advice is unavailable.");
    } finally {
      setReviewing(false);
      setRequestedSnapshot(null);
    }
  };
  if (editing)
    return (
      <div className="item-editor">
        <textarea value={body} onChange={(event) => setBody(event.target.value)} />
        <div>
          <button
            className="button ghost"
            onClick={() => {
              setEditing(false);
              setBody(hazard.body);
            }}
          >
            Cancel
          </button>
          <button
            className="button primary"
            disabled={!body.trim()}
            onClick={async () => {
              if (
                await mutate(`/api/hazards/${hazard.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ body }),
                })
              )
                setEditing(false);
            }}
          >
            Save
          </button>
        </div>
      </div>
    );
  return (
    <>
      <button className="mini-action" onClick={() => setEditing(true)}>
        Edit
      </button>
      <button className="mini-action" onClick={review} disabled={reviewing}>
        {reviewing ? <Loader2 className="spin" /> : <Sparkles />}{" "}
        {reviewing
          ? "Preparing advice…"
          : suggestionStale
            ? "Request fresh AI advice"
            : "Review with AI"}
      </button>
      <button
        className="mini-action danger"
        onClick={() => mutate(`/api/hazards/${hazard.id}`, { method: "DELETE" })}
      >
        Delete
      </button>
      {suggestion && (
        <div className="inline-suggestion">
          <small>Suggested rewrite</small>
          {suggestionStale && (
            <p className="advice-stale" role="status" aria-live="polite" aria-atomic="true">
              This advice is stale because the saved danger changed. Request fresh advice before
              applying it.
            </p>
          )}
          <label>
            Danger wording
            <textarea
              value={suggestion.draftBody}
              onChange={(event) =>
                setSuggestion((current) =>
                  current ? { ...current, draftBody: event.target.value } : current,
                )
              }
              disabled={suggestionStale}
            />
          </label>
          <details>
            <summary>Review details and structured fields</summary>
            <p>
              <b>{suggestion.praise}</b> {suggestion.assessment}
            </p>
            <div className="advice-fields">
              <label>
                Hazard factor
                <input
                  value={suggestion.draftHazardFactor}
                  onChange={(event) =>
                    setSuggestion((current) =>
                      current ? { ...current, draftHazardFactor: event.target.value } : current,
                    )
                  }
                  disabled={suggestionStale}
                />
              </label>
              <label>
                Unsafe state
                <input
                  value={suggestion.draftUnsafeState}
                  onChange={(event) =>
                    setSuggestion((current) =>
                      current ? { ...current, draftUnsafeState: event.target.value } : current,
                    )
                  }
                  disabled={suggestionStale}
                />
              </label>
              <label>
                Unsafe action or exposure
                <input
                  value={suggestion.draftUnsafeAction}
                  onChange={(event) =>
                    setSuggestion((current) =>
                      current ? { ...current, draftUnsafeAction: event.target.value } : current,
                    )
                  }
                  disabled={suggestionStale}
                />
              </label>
              <label>
                Incident type
                <input
                  value={suggestion.draftAccidentType}
                  onChange={(event) =>
                    setSuggestion((current) =>
                      current ? { ...current, draftAccidentType: event.target.value } : current,
                    )
                  }
                  disabled={suggestionStale}
                />
              </label>
            </div>
          </details>
          <div>
            <button
              className="button ghost"
              onClick={async () => {
                try {
                  await decideSuggestion(session.id, suggestion.suggestionId, "rejected");
                  setSuggestion(null);
                  setAdviceError("");
                } catch (reason) {
                  setAdviceError(
                    reason instanceof Error ? reason.message : "Could not dismiss advice.",
                  );
                }
              }}
            >
              Dismiss
            </button>
            <button
              className="button primary"
              disabled={suggestionStale || !suggestion.draftBody.trim()}
              onClick={async () => {
                if (
                  await mutate(`/api/hazards/${hazard.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      body: suggestion.draftBody.trim(),
                      hazardFactor: suggestion.draftHazardFactor.trim(),
                      unsafeState: suggestion.draftUnsafeState.trim(),
                      unsafeAction: suggestion.draftUnsafeAction.trim(),
                      accidentType: suggestion.draftAccidentType.trim(),
                      expectedUpdatedAt: suggestion.expectedUpdatedAt,
                      expectedAnnotationUpdatedAt: suggestion.expectedAnnotationUpdatedAt,
                    }),
                  })
                ) {
                  try {
                    await decideSuggestion(session.id, suggestion.suggestionId, "adopted");
                    setAdviceError("");
                  } catch (reason) {
                    setAdviceError(
                      reason instanceof Error
                        ? reason.message
                        : "The danger was saved, but the advice decision was not recorded.",
                    );
                  } finally {
                    setSuggestion(null);
                  }
                }
              }}
            >
              Apply suggestion
            </button>
          </div>
        </div>
      )}
      {requestStale && (
        <p className="advice-stale" role="status" aria-live="polite" aria-atomic="true">
          This danger changed while advice was being prepared. Request advice again before applying
          the result.
        </p>
      )}
      {adviceError && (
        <p className="advice-error" role="alert">
          {adviceError}
        </p>
      )}
    </>
  );
}

function RoundTwo({
  session,
  mutate,
  canFacilitate,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
  canFacilitate: boolean;
}) {
  const currentUserVotes = session.hazards.filter((h) =>
    h.voterIds.includes(session.viewer.id),
  ).length;
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  return (
    <div className="round-content">
      <GuideCard>
        <b>Select one or two key hazards</b>
        <p>
          Vote for the hazards that deserve the team's highest attention. Consider both severity and
          likelihood.
        </p>
      </GuideCard>
      <div className="vote-summary">
        <span>
          <Vote /> Votes remaining
        </span>
        <strong>
          {3 - currentUserVotes} <small>/ 3</small>
        </strong>
      </div>
      <div className="card-list">
        {[...session.hazards]
          .sort((a, b) => b.voterIds.length - a.voterIds.length)
          .map((hazard) => {
            const mine = hazard.voterIds.includes(session.viewer.id);
            const band = riskBand(hazard.severity, hazard.likelihood);
            return (
              <HazardCard
                key={hazard.id}
                hazard={hazard}
                session={session}
                footer={
                  <>
                    <button
                      className={`vote-button ${mine ? "selected" : ""}`}
                      disabled={readOnly || (!mine && currentUserVotes >= 3)}
                      title={
                        !mine && currentUserVotes >= 3
                          ? "You have used all three votes."
                          : undefined
                      }
                      onClick={() =>
                        mutate(`/api/hazards/${hazard.id}/vote`, {
                          method: "POST",
                        })
                      }
                    >
                      <ThumbsUp /> {mine ? "Voted" : "Vote"}
                      <b>{hazard.voterIds.length}</b>
                    </button>
                    <button
                      className={`confirm-button ${hazard.isKey ? "selected" : ""}`}
                      disabled={readOnly || !canFacilitate}
                      title={
                        !canFacilitate ? "Only the facilitator can confirm key hazards." : undefined
                      }
                      onClick={() =>
                        mutate(`/api/hazards/${hazard.id}/key`, {
                          method: "PATCH",
                          body: JSON.stringify({ isKey: !hazard.isKey }),
                        })
                      }
                    >
                      {hazard.isKey ? <CheckCircle2 /> : <Target />}
                      {hazard.isKey ? "Confirmed" : "Confirm key hazard"}
                    </button>
                    {hazard.isKey && (
                      <div className="risk-row">
                        <label>
                          Severity
                          <select
                            disabled={readOnly || !canFacilitate}
                            value={hazard.severity ?? ""}
                            onChange={(e) =>
                              mutate(`/api/hazards/${hazard.id}/risk`, {
                                method: "PATCH",
                                body: JSON.stringify({
                                  severity: e.target.value ? Number(e.target.value) : null,
                                  likelihood: hazard.likelihood,
                                }),
                              })
                            }
                          >
                            <option value="">Select…</option>
                            <option value="1">1 · Minor</option>
                            <option value="2">2 · Moderate</option>
                            <option value="3">3 · Severe</option>
                          </select>
                        </label>
                        <span>×</span>
                        <label>
                          Likelihood
                          <select
                            disabled={readOnly || !canFacilitate}
                            value={hazard.likelihood ?? ""}
                            onChange={(e) =>
                              mutate(`/api/hazards/${hazard.id}/risk`, {
                                method: "PATCH",
                                body: JSON.stringify({
                                  severity: hazard.severity,
                                  likelihood: e.target.value ? Number(e.target.value) : null,
                                }),
                              })
                            }
                          >
                            <option value="">Select…</option>
                            <option value="1">1 · Unlikely</option>
                            <option value="2">2 · Possible</option>
                            <option value="3">3 · Likely</option>
                          </select>
                        </label>
                        <span className={`risk-badge ${band.tone}`}>
                          <b>{band.level}</b>
                          {band.label}
                        </span>
                      </div>
                    )}
                  </>
                }
              />
            );
          })}
      </div>
    </div>
  );
}

function MeasureCard({
  measure,
  session,
  mutate,
  readOnly,
}: {
  measure: Measure;
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(measure.title);
  const [detail, setDetail] = useState(measure.detail);
  const [owner, setOwner] = useState(measure.owner ?? "");
  const [dueDate, setDueDate] = useState(measure.dueDate?.slice(0, 10) ?? "");
  const [suggestion, setSuggestion] = useState<{
    title: string;
    detail: string;
    reason: string;
    suggestionId?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const improve = async () => {
    setBusy(true);
    try {
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/measures/${measure.id}`,
        { method: "POST" },
      );
      setSuggestion(await waitForSuggestion(session.id, queued.suggestionId));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`measure-card ${measure.adopted ? "adopted" : ""}`}>
      <div className="measure-icon">
        <Layers3 />
      </div>
      <div className="measure-copy">
        <span>{controlLabels[measure.category]}</span>
        {editing ? (
          <div className="compact-editor">
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              placeholder="Who will do what, when, and how?"
            />
            <div className="two-fields">
              <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" />
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div>
              <button className="button ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button
                className="button primary"
                onClick={async () => {
                  if (
                    await mutate(`/api/measures/${measure.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({
                        title,
                        detail,
                        owner: owner || null,
                        dueDate: dueDate || null,
                      }),
                    })
                  ) {
                    await decideSuggestion(session.id, suggestion?.suggestionId, "adopted");
                    setSuggestion(null);
                    setEditing(false);
                  }
                }}
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <>
            <h4>{measure.title}</h4>
            <p>{measure.detail}</p>
            {(measure.owner || measure.dueDate) && (
              <small>
                {measure.owner || "Unassigned"}
                {measure.dueDate ? ` · ${new Date(measure.dueDate).toLocaleDateString()}` : ""}
              </small>
            )}
          </>
        )}{" "}
        {!readOnly && !editing && (
          <div className="item-actions">
            <button onClick={() => setEditing(true)}>Edit</button>
            <button onClick={improve} disabled={busy}>
              {busy ? "Improving…" : "Improve with AI"}
            </button>
            <button
              className="danger"
              onClick={() => mutate(`/api/measures/${measure.id}`, { method: "DELETE" })}
            >
              Delete
            </button>
          </div>
        )}
        {suggestion && (
          <div className="inline-suggestion">
            <blockquote>
              <b>{suggestion.title}</b>
              {suggestion.detail}
            </blockquote>
            <details>
              <summary>Why this is stronger</summary>
              <p>{suggestion.reason}</p>
            </details>
            <div>
              <button
                className="button ghost"
                onClick={async () => {
                  await decideSuggestion(session.id, suggestion.suggestionId, "rejected");
                  setSuggestion(null);
                }}
              >
                Dismiss
              </button>
              <button
                className="button primary"
                onClick={() => {
                  setTitle(suggestion.title);
                  setDetail(suggestion.detail);
                  setEditing(true);
                }}
              >
                Use in draft
              </button>
            </div>
          </div>
        )}
      </div>
      <button
        className={`adopt-button ${measure.adopted ? "selected" : ""}`}
        disabled={readOnly}
        onClick={() => mutate(`/api/measures/${measure.id}/adopt`, { method: "PATCH" })}
      >
        {measure.adopted ? <Check /> : <Plus />}
        {measure.adopted ? "Adopted" : "Adopt"}
      </button>
    </div>
  );
}

function RoundThree({
  session,
  mutate,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
}) {
  const keyHazards = session.hazards.filter((h) => h.isKey);
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ControlCategory>("procedure");
  const add = async (event: FormEvent, hazardId: string) => {
    event.preventDefault();
    if (!title.trim()) return;
    if (
      await mutate("/api/measures", {
        method: "POST",
        body: JSON.stringify({ hazardId, title, category }),
      })
    ) {
      setTitle("");
      setOpenFor(null);
    }
  };
  return (
    <div className="round-content">
      <GuideCard>
        <b>Make controls specific and practical</b>
        <p>
          State who will do what, when, and how. Prefer elimination, isolation, and engineering
          controls where feasible.
        </p>
      </GuideCard>
      {!keyHazards.length && (
        <EmptyState
          icon={<Target />}
          title="No key hazards yet"
          body="Return to Round 2 and confirm one or two rated key hazards before developing controls."
        />
      )}
      {keyHazards.map((hazard, index) => (
        <div className="control-group" key={hazard.id}>
          <div className="key-hazard-summary">
            <span>{index + 1}</span>
            <div>
              <small>Key hazard</small>
              <p>{hazard.body}</p>
            </div>
          </div>
          <div className="measure-list">
            {session.measures
              .filter((m) => m.hazardId === hazard.id)
              .map((measure) => (
                <MeasureCard
                  key={measure.id}
                  measure={measure}
                  session={session}
                  mutate={mutate}
                  readOnly={readOnly}
                />
              ))}
          </div>
          {!readOnly &&
            (openFor === hazard.id ? (
              <form className="inline-form" onSubmit={(event) => add(event, hazard.id)}>
                <label>
                  <span>Countermeasure</span>
                  <input
                    autoFocus
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Specific countermeasure…"
                  />
                </label>
                <label>
                  <span>Control category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ControlCategory)}
                  >
                    {Object.entries(controlLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <button type="button" className="button ghost" onClick={() => setOpenFor(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="button primary" disabled={!title.trim()}>
                    Add control
                  </button>
                </div>
              </form>
            ) : (
              <button className="text-button" onClick={() => setOpenFor(hazard.id)}>
                <Plus /> Add a countermeasure
              </button>
            ))}
        </div>
      ))}
    </div>
  );
}

function RoundFour({
  session,
  mutate,
  canFacilitate,
  onStartCall,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
  canFacilitate: boolean;
  onStartCall: () => void;
}) {
  const adopted = session.measures.filter((m) => m.adopted);
  const [adding, setAdding] = useState(false);
  const [measureId, setMeasureId] = useState(adopted[0]?.id ?? "");
  const [body, setBody] = useState("");
  const [callout, setCallout] = useState("");
  const [candidates, setCandidates] = useState<string[]>([]);
  const [calloutSuggestionId, setCalloutSuggestionId] = useState<string>();
  const [aiBusy, setAiBusy] = useState(false);
  const [sessionReview, setSessionReview] = useState<{
    overall: string;
    strengths: string[];
    improvements: string[];
    suggestionId?: string;
  } | null>(
    (session.review as
      | { overall: string; strengths: string[]; improvements: string[] }
      | undefined) ?? null,
  );
  const [reviewBusy, setReviewBusy] = useState(false);
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const selectMeasure = (id: string) => {
    setMeasureId(id);
    if (!body) setBody(session.measures.find((m) => m.id === id)?.title ?? "");
  };
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (
      await mutate("/api/goals", {
        method: "POST",
        body: JSON.stringify({
          body,
          callout,
          measureId,
          primary: session.goals.length === 0,
        }),
      })
    ) {
      await decideSuggestion(session.id, calloutSuggestionId, "adopted");
      setAdding(false);
      setBody("");
      setCallout("");
    }
  };
  return (
    <div className="round-content">
      <GuideCard>
        <b>Use a trigger and a commitment</b>
        <p>
          When <span>task or trigger</span>, we will <span>specific action</span> and{" "}
          <span>verification</span>.
        </p>
      </GuideCard>
      <div className="section-header">
        <div>
          <h3>Team action goals</h3>
          <span>
            {session.goals.length} goal{session.goals.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>
      {!adopted.length && (
        <EmptyState
          icon={<Layers3 />}
          title="No adopted controls yet"
          body="Return to Round 3 and adopt a practical control for each key hazard before writing the team goal."
        />
      )}
      {session.goals.map((goal) => {
        const measure = session.measures.find((m) => m.id === goal.measureId);
        return (
          <GoalCard
            key={goal.id}
            goal={goal}
            measure={measure}
            session={session}
            mutate={mutate}
            readOnly={readOnly}
          />
        );
      })}
      {!readOnly &&
        adopted.length > 0 &&
        (adding ? (
          <form className="goal-form" onSubmit={add}>
            <label>
              Priority control
              <select value={measureId} onChange={(e) => selectMeasure(e.target.value)} required>
                {adopted.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Team action goal
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="When…, we will…"
                required
              />
            </label>
            <label>
              Pointing-and-calling phrase
              <input
                value={callout}
                onChange={(e) => setCallout(e.target.value)}
                placeholder="Visible condition — CHECK!"
                required
              />
            </label>
            {candidates.length > 0 && (
              <div className="candidate-list">
                {candidates.map((candidate) => (
                  <button type="button" key={candidate} onClick={() => setCallout(candidate)}>
                    {candidate}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="text-button"
              disabled={!body.trim() || aiBusy}
              onClick={async () => {
                setAiBusy(true);
                try {
                  const queued = await api<{ suggestionId: string }>(
                    `/api/sessions/${session.id}/ai/callouts`,
                    { method: "POST", body: JSON.stringify({ goal: body }) },
                  );
                  const result = await waitForSuggestion<{
                    candidates: string[];
                    suggestionId?: string;
                  }>(session.id, queued.suggestionId);
                  setCandidates(result.candidates);
                  setCalloutSuggestionId(result.suggestionId);
                } finally {
                  setAiBusy(false);
                }
              }}
            >
              <Sparkles />
              {aiBusy ? "Suggesting…" : "Suggest callouts with AI"}
            </button>
            <div>
              <button
                type="button"
                className="button ghost"
                onClick={async () => {
                  await decideSuggestion(session.id, calloutSuggestionId, "rejected");
                  setAdding(false);
                  setCandidates([]);
                  setCalloutSuggestionId(undefined);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={!measureId || !body.trim() || !callout.trim()}
              >
                Save goal
              </button>
            </div>
          </form>
        ) : (
          <button className="text-button add-goal" onClick={() => setAdding(true)}>
            <Plus /> Add another goal
          </button>
        ))}
      {session.goals.length > 0 && (
        <div className="team-call-card">
          <div>
            <span>
              <Radio />
            </span>
            <div>
              <h3>Ready for the team call?</h3>
              <p>
                Read the goal together, then point and call the verification phrase three times.
              </p>
            </div>
          </div>
          {canFacilitate ? (
            <button className="button call-button allow-readonly" onClick={onStartCall}>
              <Users /> Start the team call
            </button>
          ) : (
            <span className="count-pill">Facilitator starts the call</span>
          )}
        </div>
      )}
      {canFacilitate && session.goals.length > 0 && (
        <div className="facilitator-review">
          <div>
            <Bot />
            <span>
              <b>Facilitator review</b>
              <p>Review this session against the Basic Four-Round checklist.</p>
            </span>
          </div>
          <button
            className="button ai-button"
            disabled={reviewBusy}
            onClick={async () => {
              setReviewBusy(true);
              try {
                const queued = await api<{ suggestionId: string }>(
                  `/api/sessions/${session.id}/review`,
                  { method: "POST" },
                );
                setSessionReview(await waitForSuggestion(session.id, queued.suggestionId));
              } finally {
                setReviewBusy(false);
              }
            }}
          >
            {reviewBusy ? <Loader2 className="spin" /> : <Sparkles />}
            {reviewBusy ? "Reviewing…" : "Generate review"}
          </button>
          {sessionReview && (
            <div className="inline-suggestion">
              <p>{sessionReview.overall}</p>
              <details>
                <summary>Strengths and next steps</summary>
                <blockquote>
                  <b>Strengths</b>
                  {sessionReview.strengths.join(" · ")}
                </blockquote>
                <blockquote>
                  <b>Next session</b>
                  {sessionReview.improvements.join(" · ")}
                </blockquote>
              </details>
              {sessionReview.suggestionId && (
                <div>
                  <button
                    className="button ghost"
                    onClick={async () => {
                      await decideSuggestion(session.id, sessionReview.suggestionId, "rejected");
                      setSessionReview(null);
                    }}
                  >
                    Dismiss review
                  </button>
                  <button
                    className="button secondary"
                    onClick={async () => {
                      await decideSuggestion(session.id, sessionReview.suggestionId, "adopted");
                      setSessionReview({ ...sessionReview, suggestionId: undefined });
                    }}
                  >
                    Keep as discussion advice
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function GoalCard({
  goal,
  measure,
  session,
  mutate,
  readOnly,
}: {
  goal: SessionState["goals"][number];
  measure?: Measure;
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(goal.body);
  const [callout, setCallout] = useState(goal.callout);
  const [owner, setOwner] = useState(goal.owner ?? "");
  const [dueDate, setDueDate] = useState(goal.dueDate?.slice(0, 10) ?? "");
  const [suggestion, setSuggestion] = useState<{
    rewrite: string;
    feedback: string;
    suggestionId?: string;
  } | null>(null);
  return (
    <div className="goal-card">
      <div className="goal-top">
        <span>
          <Flag />
        </span>
        <div>
          <small>{goal.primary ? "Primary team goal" : "Team goal"}</small>
          {editing ? (
            <div className="compact-editor">
              <textarea value={body} onChange={(e) => setBody(e.target.value)} />
              <input value={callout} onChange={(e) => setCallout(e.target.value)} />
              <div className="two-fields">
                <input
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  placeholder="Owner"
                />
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <div>
                <button className="button ghost" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button
                  className="button primary"
                  onClick={async () => {
                    if (
                      await mutate(`/api/goals/${goal.id}`, {
                        method: "PATCH",
                        body: JSON.stringify({
                          body,
                          callout,
                          owner: owner || null,
                          dueDate: dueDate || null,
                        }),
                      })
                    ) {
                      await decideSuggestion(session.id, suggestion?.suggestionId, "adopted");
                      setSuggestion(null);
                      setEditing(false);
                    }
                  }}
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <h3>{goal.body}</h3>
          )}
        </div>
      </div>
      {measure && (
        <div className="linked-control">
          <CheckCircle2 />
          <span>
            <small>Priority control</small>
            {measure.title}
          </span>
        </div>
      )}
      <div className="callout">
        <Target />
        <div>
          <small>Pointing and calling</small>
          <strong>{goal.callout}</strong>
        </div>
      </div>
      {!readOnly && !editing && (
        <div className="goal-actions">
          <button onClick={() => setEditing(true)}>Edit</button>
          <button
            onClick={async () => {
              const queued = await api<{ suggestionId: string }>(
                `/api/sessions/${session.id}/ai/goals/${goal.id}`,
                { method: "POST" },
              );
              setSuggestion(await waitForSuggestion(session.id, queued.suggestionId));
            }}
          >
            <Sparkles /> Improve with AI
          </button>
          {!goal.primary && (
            <button
              onClick={() =>
                mutate(`/api/goals/${goal.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ primary: true }),
                })
              }
            >
              Make primary
            </button>
          )}
          <button
            className="danger"
            onClick={() => mutate(`/api/goals/${goal.id}`, { method: "DELETE" })}
          >
            Delete
          </button>
        </div>
      )}
      {suggestion && (
        <div className="inline-suggestion">
          <blockquote>{suggestion.rewrite}</blockquote>
          <details>
            <summary>Why this is clearer</summary>
            <p>{suggestion.feedback}</p>
          </details>
          <div>
            <button
              className="button ghost"
              onClick={async () => {
                await decideSuggestion(session.id, suggestion.suggestionId, "rejected");
                setSuggestion(null);
              }}
            >
              Dismiss
            </button>
            <button
              className="button primary"
              onClick={() => {
                setBody(suggestion.rewrite);
                setEditing(true);
              }}
            >
              Use in draft
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function AiReviewModal({
  review,
  round,
  onClose,
  onDecision,
}: {
  review: Review;
  round: Round;
  onClose: () => void;
  onDecision?: (decision: "adopted" | "rejected") => Promise<void>;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="ai-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header>
          <div>
            <span>
              <Bot />
            </span>
            <div>
              <small>Advisory review · Round {round}</small>
              <h2 id="ai-title">AI facilitator notes</h2>
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close AI review">
            <X />
          </button>
        </header>
        <div className="ai-notice">
          <Sparkles />
          <p>
            {review.demo
              ? "Demo guidance is shown because the AI provider is not configured."
              : "Generated with AI. Review every suggestion before deciding whether to use it."}
          </p>
        </div>
        <div className="ai-body">
          <p className="ai-summary">{review.summary}</p>
          <h3>Suggestions to discuss</h3>
          {review.suggestions.map((suggestion) => (
            <div className="suggestion" key={suggestion.title}>
              <span className={`suggestion-risk ${suggestion.riskLevel}`}>
                {suggestion.riskLevel}
              </span>
              <div>
                <h4>{suggestion.title}</h4>
                <details>
                  <summary>Why it matters</summary>
                  <p>{suggestion.reason}</p>
                </details>
              </div>
            </div>
          ))}
          <h3>Questions for the team</h3>
          <ol>
            {review.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ol>
        </div>
        <footer>
          <p>
            <ShieldCheck /> AI proposes. Your team decides.
          </p>
          <div>
            {onDecision && (
              <>
                <button className="button ghost" onClick={() => onDecision("rejected")}>
                  Dismiss advice
                </button>
                <button className="button secondary" onClick={() => onDecision("adopted")}>
                  Keep as advice
                </button>
              </>
            )}
            <button className="button primary" onClick={onClose}>
              Done
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function TeamCallModal({
  session,
  canFacilitate,
  onClose,
  onComplete,
}: {
  session: SessionState;
  canFacilitate: boolean;
  onClose: () => void;
  onComplete?: () => Promise<void>;
}) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [callError, setCallError] = useState("");
  const [confirmedIds, setConfirmedIds] = useState(() => new Set<string>());
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const goal = session.goals.find((item) => item.primary) ?? session.goals[0];
  const callout = goal?.callout || "Visible condition — CHECK!";
  const steps = onComplete
    ? [
        {
          eyebrow: "Team commitment",
          title: goal?.body ?? "Confirm the team commitment.",
          instruction: "Read the team commitment aloud together.",
        },
        {
          eyebrow: "Repeat 1 of 3",
          title: callout,
          instruction: "Point at the item and say the phrase together. First repeat.",
        },
        {
          eyebrow: "Repeat 2 of 3",
          title: callout,
          instruction: "Point and say the phrase together again. Second repeat.",
        },
        {
          eyebrow: "Repeat 3 of 3",
          title: callout,
          instruction: "Point and say the phrase together one more time. Third repeat.",
        },
        {
          eyebrow: "Understanding check",
          title: "Does everyone understand what we will do, check, and say?",
          instruction: canFacilitate
            ? "Confirm each person's verbal yes, then record the team call as complete."
            : "Give a clear verbal yes. The facilitator records the completion.",
        },
      ]
    : [
        {
          eyebrow: "Team action goal",
          title: goal?.body ?? "Confirm the team's primary action goal.",
          instruction: "Read the goal aloud together and finish with CHECK!",
        },
        {
          eyebrow: "Pointing and calling",
          title: goal?.callout ?? "Visible condition — CHECK!",
          instruction: "Point at the item and repeat the call three times together.",
        },
        {
          eyebrow: "Close",
          title: "Work safely, zero incidents — CHECK!",
          instruction: "Confirm that everyone understands the control before work begins.",
        },
      ];
  const current = steps[step];
  const allConfirmed = session.participants.every((participant) =>
    confirmedIds.has(participant.id),
  );
  const nextLabels = onComplete
    ? [
        "Commitment read · Start pointing",
        "First call done · Repeat",
        "Second call done · Final repeat",
        "Third call done · Check understanding",
      ]
    : ["Goal read · Start pointing", "Three calls done · Close"];
  const finish = async () => {
    if (!onComplete) {
      onClose();
      return;
    }
    setBusy(true);
    setCallError("");
    try {
      await onComplete();
      onClose();
    } catch (reason) {
      setCallError(
        reason instanceof Error ? reason.message : "Could not record the team call completion.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop team-call-backdrop" role="presentation">
      <section
        ref={dialogRef}
        className="team-call-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="team-call-title"
      >
        <header>
          <span className="live-rings">
            <Radio />
          </span>
          <div>
            <small>
              Live team call · {step + 1} of {steps.length}
            </small>
            <h2 id="team-call-title">Point, call, verify</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close team call">
            <X />
          </button>
        </header>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {current.eyebrow}. Step {step + 1} of {steps.length}.
        </p>
        <div className="call-progress" aria-hidden="true">
          {steps.map((item, index) => (
            <i key={item.eyebrow} className={index <= step ? "active" : ""} />
          ))}
        </div>
        <div className="call-stage">
          <figure className="point-call-figure">
            <img
              src="/pointing-and-call-guide.png"
              alt="Four illustrated steps in a car factory: look at the condition, point at it, check aloud with the team, then point and call CHECK."
            />
            <figcaption>LOOK → POINT → CHECK → CALL</figcaption>
          </figure>
          <div className="call-step-copy">
            <span>{current.eyebrow}</span>
            <blockquote>{current.title}</blockquote>
            <p>{current.instruction}</p>
          </div>
        </div>
        {onComplete && step === steps.length - 1 && (
          <fieldset className="team-attestation">
            <legend>Facilitator attestation</legend>
            <p>Check each person only after hearing their verbal confirmation.</p>
            <div>
              {session.participants.map((participant) => (
                <label key={participant.id}>
                  <input
                    type="checkbox"
                    checked={confirmedIds.has(participant.id)}
                    disabled={!canFacilitate}
                    onChange={(event) => {
                      const next = new Set(confirmedIds);
                      if (event.target.checked) next.add(participant.id);
                      else next.delete(participant.id);
                      setConfirmedIds(next);
                    }}
                  />
                  <Avatar {...participant} />
                  <span>
                    {participant.name}
                    <small>{participant.online ? "Online" : "Offline — confirm verbally"}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {callError && (
          <p className="call-error" role="alert">
            <AlertTriangle /> {callError}
          </p>
        )}
        <footer>
          <button className="button ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </button>
          {step < steps.length - 1 ? (
            <button className="button call-button" onClick={() => setStep(step + 1)}>
              {nextLabels[step] ?? "Continue"}
            </button>
          ) : onComplete ? (
            canFacilitate ? (
              <button
                className="button call-button"
                disabled={busy || !allConfirmed}
                onClick={finish}
              >
                {busy ? <Loader2 className="spin" /> : <CheckCircle2 />} Confirm team call complete
              </button>
            ) : (
              <button className="button call-button" onClick={onClose}>
                <CheckCircle2 /> Close (facilitator confirms)
              </button>
            )
          ) : (
            <button className="button call-button" onClick={onClose}>
              <CheckCircle2 /> Finish team call
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function SessionTutorial({
  canFacilitate,
  onClose,
}: {
  canFacilitate: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const steps = [
    {
      title: "Mark the exact danger",
      body: "In Round 1, click the illustration where the danger is. The small crosshair keeps the evidence visible while its numbered badge links to the danger card.",
      tip: "Already wrote the danger? Choose it in the marker dialog so KYTLab links the evidence instead of creating a duplicate.",
    },
    {
      title: "Discuss, then choose one priority",
      body: "Optional votes help the conversation in Round 2. They do not choose the answer automatically.",
      tip: canFacilitate
        ? "As facilitator, use Set facilitator priority after the team discusses the votes."
        : "Your vote is input for the team. The facilitator records the final priority.",
    },
    {
      title: "Turn the priority into an observable action",
      body: "Round 3 captures who will do what, when, and how the team can see that it was done.",
      tip: "The KYT coach is optional and private until someone deliberately replaces saved wording.",
    },
    {
      title: "Point, call, verify, and report",
      body: "Round 4 guides the team through Look → Point → Check → Call. The facilitator confirms each attendee, then opens the annotated report.",
      tip: "You can reopen this guide anytime from How it works in the session header.",
    },
  ];
  const current = steps[step];
  return (
    <div className="modal-backdrop tutorial-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="tutorial-modal session-tutorial"
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-tutorial-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <span>
            <CircleHelp /> Live workflow guide
          </span>
          <button className="icon-button" onClick={onClose} aria-label="Close workflow guide">
            <X />
          </button>
        </header>
        <div
          className="tutorial-progress"
          role="progressbar"
          aria-label="Workflow guide progress"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={step + 1}
        >
          {steps.map((item, index) => (
            <span className={index <= step ? "active" : ""} key={item.title} />
          ))}
        </div>
        <div className="tutorial-content">
          <small>
            STEP {step + 1} OF {steps.length}
          </small>
          <h2 id="session-tutorial-title">{current.title}</h2>
          <p>{current.body}</p>
          {step === 3 && (
            <img
              className="tutorial-point-call-image"
              src="/pointing-and-call-guide.png"
              alt="Illustrated Look, Point, Check, and Call sequence for a car-factory team."
            />
          )}
          <blockquote>{current.tip}</blockquote>
        </div>
        <footer>
          <button className="button ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </button>
          {step < steps.length - 1 ? (
            <button className="button primary" onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <button className="button primary" onClick={onClose}>
              <Check /> Start training
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function ShareModal({
  session,
  shareToken,
  onClose,
}: {
  session: SessionState;
  shareToken: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const shareUrl = `${location.origin}/sessions/${session.id}?t=${shareToken}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setCopyError("");
    } catch {
      setCopyError("Copy failed. Select and copy the link manually.");
    }
  };
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="share-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span>
              <Users />
            </span>
            <div>
              <small>{session.teamName}</small>
              <h2 id="share-title">Invite your team</h2>
            </div>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close invite dialog">
            <X />
          </button>
        </header>
        <p>
          Anyone who signs in with this link joins this team and this training session. Share it
          only with the people who should take part.
        </p>
        <div className="share-field">
          <code tabIndex={0}>{shareUrl}</code>
          <button className="button primary" onClick={copy}>
            {copied ? <Check /> : <ClipboardCheck />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        {copyError && (
          <p className="copy-error" role="alert">
            {copyError}
          </p>
        )}
      </section>
    </div>
  );
}

function ReportModal({ session, onClose }: { session: SessionState; onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const keyHazards = session.hazards.filter((hazard) => hazard.isKey);
  return (
    <div className="modal-backdrop report-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="report-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="report-toolbar">
          <div>
            <FileText />
            <span>
              <small>Session report</small>
              <b>Preview before printing</b>
            </span>
          </div>
          <div>
            <button className="button secondary" onClick={() => window.print()}>
              <FileText /> Print / save PDF
            </button>
            <button className="icon-button" onClick={onClose} aria-label="Close report">
              <X />
            </button>
          </div>
        </header>
        <article className="report-document">
          <header>
            <Brand />
            <span className="report-status">{session.status}</span>
            <h1 id="report-title">{session.title}</h1>
            <p>
              {session.teamName} ·{" "}
              {new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(
                new Date(session.updatedAt),
              )}
            </p>
          </header>
          <section className="report-scenario">
            <div>
              <span>Training scenario</span>
              <h2>{session.scenario.title}</h2>
              <p>{session.scenario.situation}</p>
              <dl>
                <div>
                  <dt>Work area</dt>
                  <dd>{session.scenario.location}</dd>
                </div>
                <div>
                  <dt>People</dt>
                  <dd>{session.scenario.people}</dd>
                </div>
                <div>
                  <dt>Equipment</dt>
                  <dd>{session.scenario.tools}</dd>
                </div>
              </dl>
            </div>
            <img src={session.scenario.imageUrl} alt={buildScenarioAltText(session.scenario)} />
          </section>
          <section>
            <h2>
              <span>1</span> Hazards identified
            </h2>
            <ol className="report-list">
              {session.hazards.map((hazard) => (
                <li key={hazard.id}>{hazard.body}</li>
              ))}
            </ol>
          </section>
          <section>
            <h2>
              <span>2</span> Key hazards and risk
            </h2>
            {keyHazards.map((hazard) => {
              const band = riskBand(hazard.severity, hazard.likelihood);
              return (
                <div className="report-key" key={hazard.id}>
                  <p>{hazard.body}</p>
                  <b className={`risk-badge ${band.tone}`}>
                    {band.level} · {band.label}
                  </b>
                </div>
              );
            })}
          </section>
          <section>
            <h2>
              <span>3</span> Adopted countermeasures
            </h2>
            <div className="report-controls">
              {session.measures
                .filter((measure) => measure.adopted)
                .map((measure) => (
                  <div key={measure.id}>
                    <small>{controlLabels[measure.category]}</small>
                    <b>{measure.title}</b>
                    <p>{measure.detail}</p>
                  </div>
                ))}
            </div>
          </section>
          <section>
            <h2>
              <span>4</span> Team action goal
            </h2>
            {session.goals.map((goal) => (
              <div className="report-goal" key={goal.id}>
                <b>{goal.body}</b>
                <p>{goal.callout}</p>
              </div>
            ))}
          </section>
          <footer>
            <ShieldCheck />
            <p>
              KYTLab supports facilitated safety training. It does not replace a task-specific risk
              assessment, safe work procedure, competent supervision, or applicable requirements.
              Verify all AI-generated content before use.
            </p>
          </footer>
        </article>
      </section>
    </div>
  );
}
