# Novice Worker Workflow Guide

This guide explains how new workers complete Hazard Prediction Training (KYT) in KYTLab using the guided version-2 workflow. It covers both session types, the English content rules, the deterministic coaching, the optional AI policy, and the mobile and accessibility behavior.

## Audience

This guide is written for:

- **New workers** taking part in their first training sessions.
- **Facilitators** who guide new workers through a session.
- **Trainers and reviewers** who need to understand what the product asks of a novice and why.

No safety-specialist vocabulary is required. Every question a worker answers is asked in plain English, one at a time, with a visible example.

## English content rules

The product uses plain, employee-facing terms throughout:

| Term used             | Meaning                                                            |
| --------------------- | ------------------------------------------------------------------ |
| **danger**            | A condition or action that could hurt someone                      |
| **what could happen** | The possible accident or injury                                    |
| **focus danger**      | The one danger the team decides to address today                   |
| **practical action**  | A concrete step: who does what, when, and how the team confirms it |
| **team commitment**   | The one sentence the team agrees to act on                         |
| **point and say**     | Pointing at the condition and saying the short phrase aloud        |
| **CHECK!**            | The ending of every point-and-say phrase                           |

Rules:

- All product copy is English only. Japanese terms and specialist wording are avoided.
- The product name KYTLab is kept, and KYT is explained as **Hazard Prediction Training** where an expansion is needed.
- Every pointing call is a short, observable phrase ending in `— CHECK!`. `CHECK!` alone is rejected.
- Completing the training steps is always described as exactly that. It never claims the work has been **approved as safe**.

## The two session types

When a facilitator starts a session from a scenario page, they choose one of two plainly described options. **Standard training** is selected by default.

- **Standard training** — Find several dangers, choose one focus, plan practical actions, and make a team commitment. Five stages: Prepare → Find dangers → Choose one focus danger → Plan practical actions → Make a team commitment.
- **Daily one-danger practice** — Choose one danger and finish with one practical action and a three-repeat call. Four stages: Prepare → Choose today's danger → Plan one practical action → Make a team commitment. Voting and risk rating are skipped.

Sessions created before this release keep their original four-round workflow, rules, and reports unchanged.

## Standard training walkthrough

### 1. Prepare

The team reviews the worksite illustration together. The facilitator confirms the illustration is accurate enough, and every participant confirms they are fit and ready.

### 2. Find dangers

Workers mark the scene or add dangers without a marker. Either way, the same guided sentence builder opens:

1. Choose or review the marker on the illustration.
2. Answer **"What causes the danger?"** — for example, _"A loose cable crosses the walking route."_
3. Answer **"What could happen?"** — short incident-type hints such as _"Could someone fall from height, slip, or trip?"_ help workers think of outcomes.
4. Review the live sentence: **"Because a loose cable crosses the walking route, a worker could trip and fall."**
5. Save.

The cause appears in a rust-colored block, the outcome in a green block, connected by a textual "could lead to" link, so the cause-to-outcome structure is visible without depending on color alone. The scenario image stays visible while answering. At least three complete danger sentences are required before the team continues.

### 3. Choose one focus danger

The team votes, and the facilitator confirms exactly one focus danger. The facilitator then rates how severe and how likely it is through two guided questions, and the risk band is shown with a label, not just a color.

### 4. Plan practical actions

Each practical action is built from four guided questions:

1. **Who** will act? — _"The spotter."_
2. **What** will they do? — _"Stop the forklift and use a spotter."_
3. **When**? — _"Before the forklift enters the shared route."_
4. **How will the team confirm it?** — _"The driver and spotter both say the route is clear."_

Standard training requires at least two complete practical actions, and the team chooses one as the priority.

### 5. Make a team commitment

The commitment sentence is generated from the chosen action and shown for review — a novice never has to write another paragraph. The team then writes one short point-and-say phrase ending in `— CHECK!`, for example:

> Travel route clear — CHECK!

The facilitator opens the team call, the team repeats the phrase three times (repeat 1 of 3, 2 of 3, 3 of 3), confirms understanding, and the facilitator records the completed call. The session cannot be completed before this confirmation.

## Daily one-danger practice walkthrough

Daily practice is the short form for regular use, such as a pre-task talk:

1. **Prepare** — same illustration and fit-and-ready confirmation as standard training.
2. **Choose today's danger** — the team saves exactly one complete cause-to-outcome danger sentence using the same builder. It automatically becomes **Today's focus danger**. There is no voting and no risk rating.
3. **Plan one practical action** — the team answers the same four questions (who, what, when, how confirmed) for one action, which is adopted automatically.
4. **Make a team commitment** — one generated commitment, one `— CHECK!` phrase, and the same three-repeat team call before completion.

## Deterministic strengths-first feedback

During a session and in its report, workers see feedback computed directly from what the team has saved — never from AI:

- **What you did well** lists the steps the team has genuinely completed, such as _"You identified clear causes for the danger."_
- **Next decision** shows exactly one highest-priority missing requirement, with a short example where useful, such as _"State when each practical action will happen. Example: Before the forklift enters the shared route."_

The checks follow the real workflow order: cause, outcome, saved sentence, focus selection, risk rating (standard only), who, action, timing, confirmation method, priority, commitment, `CHECK!` call, completed call. When everything is done, the feedback states that the training steps are complete — and explicitly notes that this does not approve the work as safe.

## AI policy

AI stays optional and advisory everywhere:

- AI advice sits behind a secondary **Optional AI advice** disclosure, after the deterministic feedback. Daily practice keeps per-danger wording advice available, while broader step reviews stay out of the shortened flow.
- AI may populate an editable draft, but it never unlocks a gate, never overwrites an answer, and never decides whether work is safe.
- Reports list AI advice history after the deterministic feedback, labeled optional and advisory.

## Mobile, keyboard, and accessibility behavior

- On small screens, a sticky evidence strip keeps the scenario thumbnail, title, and marker state visible while a worker reasons, with a **View full image** action that returns focus to the triggering button.
- All interactive controls and marker hit areas are at least 44×44 CSS pixels.
- Instructional and form copy is at least 14px; 12px is reserved for short utility labels.
- The step rail adapts to four Daily stages or five Standard stages and keeps accessible names at compact widths.
- Dialogs trap focus, close on Escape, and restore focus. Markers can be placed and moved with the keyboard, including arrow keys.
- Reduced-motion preferences are respected, focus outlines stay visible, and no meaning depends on color alone.
- Scenario images use alternative text derived from the scenario itself (title, situation, location, people, equipment) instead of a fixed description.
- Feedback and gate changes are announced through a restrained live region.

## Screenshots

The following verified captures document the guided workflow. They are stored under `docs/screenshots/novice-worker/` and were recorded against the running application using disposable training accounts.

### Standard: build a cause-to-outcome danger

![Standard training hazard sentence builder with a selected scene marker, cause, outcome, and canonical sentence preview](screenshots/novice-worker/01-standard-hazard-builder-desktop.png)

The desktop builder keeps the marked scenario visible while the worker reviews the completed **Because …** danger sentence before saving it.

### Standard: choose one focus danger

![Standard training with one confirmed focus danger, completed strengths, and the next risk-rating decision](screenshots/novice-worker/02-standard-focus-feedback-desktop.png)

The focus step confirms exactly one danger and places **What you did well** before the single **Next decision** to rate severity and likelihood.

### Daily: build one practical action

![Daily practice practical-action builder showing the focus danger and the generated who, what, when, and confirmation sentence](screenshots/novice-worker/03-daily-practical-action-desktop.png)

The final action review combines the four guided answers into one executable action while retaining the focus danger and scenario evidence.

### Daily: make the commitment on mobile

![Daily practice mobile commitment screen with sticky scenario evidence, generated commitment, and point-and-say phrase](screenshots/novice-worker/04-daily-commitment-mobile.png)

At 390×844, the sticky evidence strip remains available above the generated commitment and the editable point-and-say phrase.

### Daily: repeat the point-and-say phrase

![Daily practice mobile team-call dialog at repeat two of three with the saved CHECK phrase](screenshots/novice-worker/05-daily-point-call-repeat-mobile.png)

The live team-call dialog makes the repeat count and complete `— CHECK!` phrase explicit before the facilitator advances.

### Daily: review completed practice

![Completed Daily practice report with the saved danger, practical action, commitment, confirmed team call, and deterministic strengths](screenshots/novice-worker/06-daily-complete-feedback-desktop.png)

The completed report brings together the saved training record and deterministic strengths. It records completion of the training steps without claiming that the work has been approved as safe.

## Scope reminder

KYTLab supports guided safety training. It does not replace a task-specific risk assessment, safe work procedure, trained supervision, or applicable legal and workplace requirements. Completing the training steps records the team's preparation; it does not approve the work as safe.
