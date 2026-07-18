import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import {
  AlertTriangle,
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
  controlLabels,
  enContent,
  gateForCompletion,
  gateForRound,
  riskBand,
  roundMeta,
  parseSessionEvent,
  reduceSessionEvent,
  type ControlCategory,
  type Hazard,
  type Measure,
  type Round,
  type SessionState,
} from "@kytlab/shared";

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
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data;
};

async function waitForSuggestion<T>(sessionId: string, suggestionId: string): Promise<T> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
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
  const [panel, setPanel] = useState<"illustration" | "activities">("activities");
  const [showCall, setShowCall] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting" | "offline">(
    navigator.onLine ? "connecting" : "offline",
  );
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const mutationQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const queuedMutationKeysRef = useRef(new Set<string>());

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
          if (message.type === "closing-call.started") setShowCall(true);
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
  const currentRound = roundMeta[session.round];
  const readOnly = session.status !== "active" || session.viewer.role === "readonly";
  const canFacilitate = session.viewer.role === "facilitator";
  const nextGate =
    session.round < 4
      ? gateForRound(session, (session.round + 1) as Round)
      : gateForCompletion(session);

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
              </div>
              <h1>{session.title}</h1>
            </div>
          </div>
          <div className="session-actions">
            <div className="presence">
              <span className="avatar-stack">
                {session.participants.slice(0, 3).map((p) => (
                  <Avatar key={p.id} {...p} />
                ))}
              </span>
              <span>
                <b>{session.participants.filter((p) => p.online).length} online</b>
                <small>{session.participants.length} participants</small>
              </span>
            </div>
            <span className={`connection-pill ${connection}`} aria-live="polite">
              {connection === "live" ? (
                <Wifi />
              ) : connection === "offline" ? (
                <WifiOff />
              ) : (
                <RefreshCw className="spin" />
              )}
              {connection === "live"
                ? "Live"
                : connection === "offline"
                  ? "Offline"
                  : "Reconnecting"}
            </span>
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

        <section className="round-rail" aria-label="Training progress">
          {[0, 1, 2, 3, 4].map((number) => {
            const round = number as Round;
            const meta = roundMeta[round];
            const active = session.round === round;
            const passed = session.round > round;
            const gate = gateForRound(session, round);
            const disabled = readOnly || !canFacilitate || !gate.allowed;
            return (
              <button
                key={round}
                className={`${active ? "active" : ""} ${passed ? "passed" : ""}`}
                disabled={disabled}
                title={
                  !gate.allowed
                    ? gate.reason
                    : readOnly
                      ? "Completed sessions are read-only."
                      : undefined
                }
                onClick={() => changeRound(round)}
                aria-label={`${meta.eyebrow} ${meta.title}`}
                aria-current={active ? "step" : undefined}
              >
                <span className="round-number">
                  {passed ? <Check /> : round === 0 ? <ClipboardCheck /> : round}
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
            <button
              onClick={() => {
                setShowShare(true);
                setShowMobileMenu(false);
              }}
            >
              <Users /> Invite team
            </button>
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

        <div className="mobile-tabs">
          <button
            className={panel === "illustration" ? "active" : ""}
            onClick={() => setPanel("illustration")}
          >
            Illustration
          </button>
          <button
            className={panel === "activities" ? "active" : ""}
            onClick={() => setPanel("activities")}
          >
            Activities
          </button>
        </div>

        <section className="workspace">
          <div className={`visual-column ${panel === "illustration" ? "mobile-active" : ""}`}>
            <ScenarioCard session={session} mutate={mutate} />
            <div className="disclaimer">
              <ShieldCheck />
              <p>
                <b>Training support, not a safety authority.</b> Verify the illustration and all
                AI-generated content. Local procedures and requirements take precedence.
              </p>
            </div>
          </div>

          <aside className={`activity-panel ${panel === "activities" ? "mobile-active" : ""}`}>
            <div className="round-heading">
              <span>{currentRound.eyebrow}</span>
              <h2>{currentRound.title}</h2>
              <p>{currentRound.question}</p>
            </div>
            {readOnly && (
              <div className="read-only-banner">
                <CheckCircle2 />
                <span>
                  <b>Session complete</b>This record is read-only. You can still review, print, or
                  lead the team call.
                </span>
              </div>
            )}
            {session.round === 0 && (
              <PreparationRound session={session} mutate={mutate} canFacilitate={canFacilitate} />
            )}
            {session.round === 1 && <RoundOne session={session} mutate={mutate} />}
            {session.round === 2 && (
              <RoundTwo session={session} mutate={mutate} canFacilitate={canFacilitate} />
            )}
            {session.round === 3 && <RoundThree session={session} mutate={mutate} />}
            {session.round === 4 && (
              <RoundFour
                session={session}
                mutate={mutate}
                canFacilitate={canFacilitate}
                onStartCall={async () => {
                  try {
                    await api(`/api/sessions/${sessionId}/chant`, { method: "POST" });
                    setShowCall(true);
                    setError("");
                  } catch (reason) {
                    setError(
                      reason instanceof Error ? reason.message : "Could not start the team call",
                    );
                  }
                }}
              />
            )}
            <div className="panel-footer">
              {!nextGate.allowed && (
                <p className="gate-message">
                  <AlertTriangle />
                  {nextGate.reason}
                </p>
              )}
              <div className="footer-actions">
                {session.round !== 0 && session.round !== 2 && (
                  <button
                    className="button ai-button"
                    onClick={requestReview}
                    disabled={reviewing || pendingAction !== null}
                  >
                    {reviewing ? <Loader2 className="spin" /> : <Sparkles />}{" "}
                    {reviewing ? "Reviewing…" : "Improve with AI"}
                  </button>
                )}
                {session.round < 4 ? (
                  <button
                    className="button primary"
                    disabled={
                      readOnly || !canFacilitate || !nextGate.allowed || pendingAction !== null
                    }
                    onClick={() =>
                      session.round === 0
                        ? mutate(`/api/sessions/${sessionId}/start`, { method: "POST" })
                        : changeRound((session.round + 1) as Round)
                    }
                  >
                    {pendingAction === "/api/session/round" ? <Loader2 className="spin" /> : null}
                    {canFacilitate
                      ? session.round === 0
                        ? "Start Round 1"
                        : `Continue to Round ${session.round + 1}`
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
      {showCall && <TeamCallModal session={session} onClose={() => setShowCall(false)} />}
      {showShare && <ShareModal session={session} onClose={() => setShowShare(false)} />}
      {showReport && <ReportModal session={session} onClose={() => setShowReport(false)} />}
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
        <b>Review before discussion</b>
        <p>
          Confirm that the illustration is suitable discussion material and that everyone is fit and
          ready. Check the real workplace before work begins.
        </p>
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
          <h3>Fit and ready check</h3>
          <span>The facilitator records each participant’s verbal confirmation.</span>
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
                {ready ? <CheckCircle2 /> : <CircleHelp />}{" "}
                {ready ? "Fit and ready" : "Confirm ready"}
              </button>
            </div>
          );
        })}
      </div>
      {!canFacilitate && (
        <p className="gate-message">
          <Radio /> Waiting for the facilitator to complete preparation.
        </p>
      )}
      {canFacilitate && (!session.imageConfirmedAt || !allReady) && (
        <p className="gate-message">
          <AlertTriangle /> Confirm the illustration and every participant before starting Round 1.
        </p>
      )}
    </div>
  );
}

function ScenarioCard({
  session,
  mutate,
}: {
  session: SessionState;
  mutate: (path: string, options?: RequestInit) => Promise<boolean>;
}) {
  const [draftPoint, setDraftPoint] = useState<{ x: number; y: number } | null>(null);
  const [body, setBody] = useState("");
  const [detailsExpanded, setDetailsExpanded] = useState(true);
  const quickRef = useRef<HTMLFormElement>(null);
  const closeQuickAdd = useCallback(() => {
    setDraftPoint(null);
    setBody("");
  }, []);
  useDialogFocus(quickRef, closeQuickAdd, Boolean(draftPoint));
  const editable =
    session.round === 1 && session.status === "active" && session.viewer.role !== "readonly";
  const addAtPoint = (event: MouseEvent<HTMLDivElement>) => {
    if (!editable) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setDraftPoint({
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    });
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
          {editable && (
            <button className="button ghost" onClick={() => setDraftPoint({ x: 0.5, y: 0.5 })}>
              <MapPin /> Place center marker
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
        className={`worksite ${editable ? "placeable" : ""}`}
        onClick={addAtPoint}
        aria-label="Worksite illustration and hazard markers"
      >
        <img
          src={session.scenario.imageUrl}
          alt="Forklift with a raised load approaching a pedestrian in a warehouse aisle with an obstructed view."
        />
        {session.annotations.map((annotation, index) => {
          const hazards = session.hazards.filter((hazard) => hazard.annotationId === annotation.id);
          return (
            <button
              type="button"
              key={annotation.id}
              className={`marker ${hazards.some((hazard) => hazard.isKey) && session.round > 1 ? "key" : ""}`}
              style={{
                left: `${annotation.xRatio * 100}%`,
                top: `${annotation.yRatio * 100}%`,
              }}
              aria-label={`Hazard marker ${index + 1}: ${hazards.map((hazard) => hazard.body).join("; ")}`}
              title={editable ? "Drag this marker, or use the arrow keys to move it." : undefined}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => {
                if (editable) event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerUp={(event) => {
                event.stopPropagation();
                if (!editable) return;
                const canvas = event.currentTarget.closest(".worksite")?.getBoundingClientRect();
                if (!canvas) return;
                mutate(`/api/annotations/${annotation.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({
                    xRatio: Math.max(0, Math.min(1, (event.clientX - canvas.left) / canvas.width)),
                    yRatio: Math.max(0, Math.min(1, (event.clientY - canvas.top) / canvas.height)),
                  }),
                });
              }}
              onKeyDown={(event) => {
                if (
                  !editable ||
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
              <b>{index + 1}</b>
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
            <Plus />
          </span>
        )}
        {editable && !draftPoint && (
          <span className="image-hint">
            <MapPin /> Click the image or use “Place center marker”
          </span>
        )}
      </section>
      {draftPoint && (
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
  const [suggestion, setSuggestion] = useState<{
    improved_body: string;
    improved_hazard_factor: string;
    unsafe_state: string;
    unsafe_act: string;
    accident_type: string;
    praise: string;
    assessment: string;
    suggestionId?: string;
  } | null>(null);
  const review = async () => {
    setReviewing(true);
    try {
      const queued = await api<{ suggestionId: string }>(
        `/api/sessions/${session.id}/ai/hazards/${hazard.id}`,
        { method: "POST" },
      );
      setSuggestion(await waitForSuggestion(session.id, queued.suggestionId));
    } finally {
      setReviewing(false);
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
        {reviewing ? <Loader2 className="spin" /> : <Sparkles />} Review with AI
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
          <blockquote>{suggestion.improved_body}</blockquote>
          <details>
            <summary>Why this is clearer</summary>
            <p>
              <b>{suggestion.praise}</b> {suggestion.assessment}
            </p>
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
              onClick={async () => {
                if (
                  await mutate(`/api/hazards/${hazard.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({
                      body: suggestion.improved_body,
                      hazardFactor: suggestion.improved_hazard_factor,
                      unsafeState: suggestion.unsafe_state,
                      unsafeAction: suggestion.unsafe_act,
                      accidentType: suggestion.accident_type,
                    }),
                  })
                ) {
                  await decideSuggestion(session.id, suggestion.suggestionId, "adopted");
                  setSuggestion(null);
                }
              }}
            >
              Apply suggestion
            </button>
          </div>
        </div>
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
              <p>Score this session against the eight-point four-round checklist.</p>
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

function TeamCallModal({ session, onClose }: { session: SessionState; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const goal = session.goals.find((item) => item.primary) ?? session.goals[0];
  const steps = [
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
        <div className="call-progress">
          {steps.map((item, index) => (
            <i key={item.eyebrow} className={index <= step ? "active" : ""} />
          ))}
        </div>
        <div className="call-stage">
          <span>{current.eyebrow}</span>
          <blockquote>{current.title}</blockquote>
          <p>{current.instruction}</p>
        </div>
        <footer>
          <button className="button ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </button>
          {step < steps.length - 1 ? (
            <button className="button call-button" onClick={() => setStep(step + 1)}>
              Call complete · Next
            </button>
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

function ShareModal({ session, onClose }: { session: SessionState; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const dialogRef = useRef<HTMLElement>(null);
  useDialogFocus(dialogRef, onClose);
  const shareUrl = `${location.origin}/sessions/${session.id}?t=${session.shareToken ?? ""}`;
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
          Share this link with authenticated team members. They will join as participants before
          collaborative controls are enabled.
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
            <img src={session.scenario.imageUrl} alt="Worksite scenario" />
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
