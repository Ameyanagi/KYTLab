# KYT (Kiken Yochi Training) Lab — Education That Saves Lives

**Track:** Education  
**Tagline:** Education that saves lives — learn to see risk before it becomes an incident.  
**Judge-facing hook:** It does not replace safety judgment. It trains it.

KYT Lab is a collaborative learning environment for **Hazard Prediction
Training (KYT; from the Japanese _Kiken Yochi Training_)**. Learners inspect a
work scene, identify and explain hazards, prioritize the most important risks,
develop practical controls, and turn those controls into an observable team
commitment. GPT-5.6 supports the process as a strengths-first, Socratic coach;
people remain responsible for every safety decision.

## Why this matters: education that saves lives

Safety comes before everything, and safety education is education that saves
lives. The ILO estimates that nearly 3 million workers die from work-related
causes every year and that 395 million more suffer non-fatal injuries. In the
United States alone, 5,283 workers died on the job in 2023 — one every 99
minutes (BLS). Education is usually discussed as something for schools and
universities, but for working adults, safety training is lifelong education
where the stakes are measured in lives.

Japan shows that this education works. Its workplace deaths fell from 6,712 in
1961 to 746 in 2024 — a reduction of nearly 90% — and its occupational
fatality rate of roughly 1.3 per 100,000 workers is about one-third of the US
rate of 3.5. Behind that curve is a daily, participatory workplace training
culture, and KYT — practiced in teams before work begins since 1974 — is one
of its pillars. KYT Lab exists to make that proven practice available beyond
Japan's language and workplace boundaries.

Sources:

- ILO (2023), [_Nearly 3 million people die of work-related accidents and
  diseases_](https://www.ilo.org/resource/news/nearly-3-million-people-die-work-related-accidents-and-diseases) —
  ~2.93 million work-related deaths and 395 million non-fatal injuries per
  year worldwide.
- US Bureau of Labor Statistics (2024), [_Census of Fatal Occupational
  Injuries, 2023_](https://www.bls.gov/news.release/archives/cfoi_12192024.htm)
  ([archived copy](https://web.archive.org/web/20260612180745/https://www.bls.gov/news.release/archives/cfoi_12192024.htm)) —
  5,283 fatal work injuries in 2023 (one every 99 minutes); 3.5 deaths per
  100,000 FTE workers.
- JILPT long-term labor statistics, [_Deaths and casualties from industrial
  accidents_](https://www.jil.go.jp/kokunai/statistics/timeseries/html/g0801.html)
  and MHLW annual reports, [_令和6年の労働災害発生状況_](https://www.mhlw.go.jp/stf/newpage_58198.html) —
  Japanese workplace deaths: 6,712 (1961 peak) → 746 (2024).
- ILOSTAT country data — Japan's occupational fatality rate of roughly 1.3
  per 100,000 workers, about one-third of the comparable US figure. (National
  reporting methods differ; the comparison is indicative.)
- JISHA (中央労働災害防止協会), [ゼロ災運動・KYT（危険予知訓練）](https://www.jisha.or.jp/info/field/zerosai/kyt/) —
  what KYT is and its role in the Zero-Accident movement; the campaign's 1973
  launch is recorded in JISHA's [archived safety-movement
  chronology](https://web.archive.org/web/20220808205719/https://www.jisha.or.jp/anzen100th/nenpyou04.html).
- 安全衛生マネジメント協会, [危険予知とは](https://www.aemk.or.jp/word/ka09.html) —
  KYT was developed at Sumitomo Metal Industries (commonly dated 1974) and
  standardized by JISHA as the KYT basic 4-round method, combined with the
  national railways' pointing-and-calling practice.

## About the creator and motivation

I came to this project through both science and industry. I earned a PhD in
chemistry and have worked in academic environments as a visiting scientist and
assistant professor. I have also spent nine years working in the chemical
industry. Across roles in Japan, Singapore, and the United States, I have seen
workplaces with very different safety cultures, systems, and levels of
day-to-day hazard awareness.

Those experiences taught me that safety is not only a set of written rules.
People develop different habits of observation: what they notice, which weak
signals they treat seriously, how confidently they speak up, and whether a
team examines risk together before work begins. In my own experience, some
academic workplaces had relatively limited or inconsistent safety practices,
while Japanese industrial workplaces applied highly structured safety routines
to almost every activity. The contrast made me interested in how safety
awareness is learned and sustained—not just how it is documented.

The hierarchy of controls remains fundamental. Whenever possible, a hazard
should be eliminated, substituted, isolated, or reduced through engineering
and organizational measures. Training must never be used as an excuse to leave
a preventable hazard in place. But some residual risk remains in real work, and
not every exposure can be removed immediately. In those moments, workers also
need the practiced ability to notice changing conditions, anticipate how an
incident could develop, communicate concerns, and pause before acting.

KYT develops that human capability. It is not one-way instruction in which an
educator supplies the correct answer. Team members study the same situation,
identify hazards, explain causal chains, challenge one another's assumptions,
propose countermeasures, and agree on a concrete action goal. The learning
comes from participation: workers make their thinking visible, encounter risks
that other people noticed, and raise the group's shared level of awareness.
The individual steps can appear simple, but their repeated use builds a habit
of deliberate observation and team communication.

I believe this participatory learning practice is one of the valuable ideas
developed and refined in Japanese workplaces that deserves a wider audience.
Yet language barriers, local availability, and the limited number of trained
KYT facilitators make it difficult for many learners to access consistent
coaching. As a non-native English speaker, I understand how easily useful
knowledge can remain confined by language even when its underlying ideas are
widely relevant.

Relevance is another practical barrier. Traditional KYT illustrations are
usually prepared in advance by an instructor or selected from a fixed training
library. Even a well-designed example can feel remote when it does not resemble
the learner's actual equipment, task, or workplace. Learners then spend effort
translating a generic picture into their own context—or disengage because the
exercise appears unrelated to their work. Scenario relevance directly affects
the quality of discussion and the learner's motivation to participate.

That is the opportunity I see in AI. KYT Lab encodes the four-round learning
method and its coaching principles into an English-language web experience
designed for future multilingual expansion.
Its AI KYT Coach can give structured feedback similar in shape to the guidance
a trained facilitator provides: recognizing what a learner observed well,
separating visible evidence from inference, identifying a missing link in the
reasoning, and asking a question that helps the learner improve the answer.
The coach does not certify a workplace, automate a risk assessment, or replace
an experienced safety professional. It helps make high-quality practice and
feedback more available while preserving human judgment.

Building an authenticated, real-time collaborative web system would normally be
a very high hurdle for someone like me: a non-native English speaker whose
professional background is chemistry and safety rather than software
engineering. Many domain experts face the same gap. They have years of
experience, effective local practices, or an excellent education to draw from,
but may not have the English fluency, product-design vocabulary, or programming
skills needed to turn that knowledge into something other people can use.

Previously, much of that knowledge remained local, informal, or inaccessible.
It was not lost because it lacked value; it was lost because its holders had no
practical way to express it, translate it, implement it, and distribute it.
ChatGPT Pro helped me frame and communicate what I knew. Codex with GPT-5.6 Sol
lowered the next barrier by helping translate those ideas into requirements,
programming-language structures, a working application, and tests.

For me, this is one of AI's most important possibilities. AI can help domain
experts capture best practices from many languages, professions, and regions;
turn them into transparent, interactive learning tools; and share them with
people elsewhere who face the same problems. Education can draw from a much
wider pool of human experience instead of only the knowledge that already has
software, publishers, or international distribution behind it. Great
educational practices should not remain local advantages. KYT Lab is an attempt
to help this one cross borders so more people can learn to recognize danger
before it becomes harm.

## Who it is for

The primary user is a vocational instructor, safety educator, or workplace
trainer teaching apprentices, students, laboratory researchers, or new
employees. The primary outcome is improved hazard-recognition, causal-reasoning,
and team-communication skill—not faster completion of a compliance workflow.

## How the learning experience works

KYT is traditionally facilitated with pens, paper, and a prepared illustration.
That low-tech format is approachable, but it depends heavily on local materials
and an available facilitator. KYT Lab modernizes the delivery without replacing
the method: the same observation, discussion, prioritization, countermeasure,
and action-goal sequence becomes a guided web experience with relevant generated
scenarios, persistent evidence, AI-assisted feedback, and live group work.

1. **Round 1 — Identify hazards.** Each learner places an evidence marker and
   explains the visible condition, the exposure or action, and the possible
   incident.
2. **Round 2 — Prioritize together.** Participants vote to support discussion;
   the facilitator explicitly selects the priority danger.
3. **Round 3 — Develop controls.** Learners propose specific actions, including
   who acts, when, and how the team will verify completion.
4. **Round 4 — Commit and call.** The group selects one primary action goal and
   confirms it with a concise pointing-and-call phrase.
5. **Review the report.** The completed record connects numbered evidence
   markers, decisions, participation, the team call, and KYT Coach history.

The AI Coach appears after an initial learner attempt. Feedback is advisory,
strengths-first, and presented as an editable suggestion. It is never silently
inserted into participant work. This preserves the product principle:
**AI proposes; people decide.**

KYT Lab is intentionally not a one-way course. KYT depends on learners seeing
different details, making their reasoning visible, and negotiating a shared
decision. The application therefore uses authenticated, multi-user WebSocket
sessions rather than treating collaboration as a static comment feature.
Markers, danger statements, votes, selected priorities, controls, and goals are
published to the connected team in real time. This bidirectional architecture
is part of the pedagogy: the group work is the learning experience.

## Why generated scenarios matter

An instructor can describe the work learners actually perform and use
`gpt-image-2` to create a realistic, text-free training illustration for that
specific situation. The car-door installation scenario in the demonstration is
an example. A relevant scene reduces the distance between the exercise and the
learner's real work, giving the group concrete details to inspect and discuss.

Image generation does not determine what is safe or provide the answer. The
instructor reviews the generated scene before using it, and learners still
identify, explain, and prioritize the hazards themselves. Precise normalized
image coordinates connect every saved marker to a danger statement, so the
team can see exactly which visual evidence another participant is discussing.

## How GPT-5.6 is used

- Analyze the prepared work scenario together with the learner's written
  reasoning.
- Return constrained, auditable responses through Structured Outputs generated
  from Zod schemas.
- Identify what is directly observable versus what has been inferred.
- Give one concrete positive observation, one focused improvement, and an
  optional editable model answer.
- Challenge vague controls such as “be careful” and prompt for a specific,
  observable action.
- Keep the instructor or facilitator responsible for prioritization, approval,
  and final wording.

The current application uses the OpenAI Responses API with
`OPENAI_TEXT_MODEL=gpt-5.6-luna` and the Image API with `gpt-image-2`. Provider
failures degrade gracefully, and AI-generated material requires human review.
In development testing, GPT-5.6 Luna provided the response speed and cost
profile needed for interactive, item-by-item coaching rather than a slow batch
report at the end of training.

## How Codex accelerated the project

ChatGPT Pro first helped me frame what I was thinking, organize the product
concept, and express a Japanese educational method clearly in English. Codex
with GPT-5.6 Sol then helped translate the traditional pens-and-paper process
and that human-language design into a guided programming-language
implementation. I remained the KYT and safety domain expert; Codex acted as a
hands-on engineering collaborator across the complete vertical slice:

- translating the educational concept into a working TypeScript application;
- restructuring GPT-5.6 prompts and Structured Output contracts;
- implementing authenticated multi-user WebSocket sessions and debugging
  real-time, bidirectional team collaboration;
- repairing marker placement, deletion, image-coordinate, and modal z-index
  behavior;
- connecting every danger statement to precise evidence on a generated image;
- integrating relevant, text-free scenario creation with `gpt-image-2`;
- improving the four-round workflow, KYT Coach presentation, report, and
  pointing-and-call tutorial;
- diagnosing authorization, session lifecycle, and participant-state issues;
- generating and repairing unit, integration, and end-to-end tests;
- auditing each round with Computer Use and documenting UI/UX improvements;
- preparing the car-factory demonstration, screenshots, submission materials,
  and Remotion demo video.

Codex accelerated implementation and verification, but it did not make the
product decisions. I chose the Education track, the attempt-first learning
loop, advisory rather than authoritative AI, explicit acceptance of suggested
wording, deletion of a marker with its hazard, and the emphasis on the final
learning report. The design intentionally avoids autonomous safety judgments.
This collaboration was especially valuable to me as a non-native English
speaker: ChatGPT helped translate and sharpen the idea, while Codex helped turn
that clarified idea into software that people can use together.

## What was built for Build Week

This submission focuses on one polished, judge-friendly vertical slice:

- a generated, text-free automotive assembly-line scenario;
- a collaborative, facilitator-led KYT session;
- all four learning rounds and explicit human decision gates;
- precise evidence markers that remain synchronized with their hazards;
- post-attempt GPT-5.6 coaching with explicit learner acceptance;
- pointing-and-call instruction integrated into the completion flow;
- a final report that preserves the team's reasoning and decisions;
- fictional seeded participants and a repeatable demonstration path;
- automated tests, accessibility improvements, and UI verification;
- submission documentation and a sub-three-minute Remotion video.

The formal before-and-after numerical learning rubric and aggregate instructor
learning dashboard are post-hackathon roadmap items. They are not presented as
shipped features in this submission.

## Safety boundary

KYT Lab is a facilitated educational tool. It does not replace hazard
elimination, substitution, engineering controls, safe work procedures,
task-specific risk assessment, competent supervision, legal requirements, or
professional safety judgment. A facilitator and the participating team must
verify all AI-generated content before use.

## Submission evidence and checklist

- **Category:** Education
- **Demo identity:** fictional participants only, led by Maya Chen
- **Demo scenario:** installing a car door on an automotive assembly line
- **Live application:** https://kytlab.rxx.jp
- **Public YouTube video:** https://youtu.be/kGLp1Vifssc
- **Code repository URL:** https://github.com/Ameyanagi/KYTLab
- **Private repository access:** share with `testing@devpost.com` and
  `build-week-event@openai.com`
- **Primary Codex `/feedback` Session ID:** _add before submission_
- **Setup and test instructions:** see [README.md](README.md)
- **Build Week evidence:** dated Git history and the primary Codex session

## Closing

Most AI safety products try to identify hazards for the user. KYT Lab uses AI
to help people become better at identifying and reasoning about hazards
themselves.

**KYT Lab does not replace safety judgment. It trains it.**
