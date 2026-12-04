---
title: "Course-Wide Self-Check and Mastery"
tags:
  - AI-Agent-Engineer
  - ai-foundations
  - self-check
aliases:
  - AI Foundations Final Assessment
  - AI Foundations Mastery Check
difficulty: beginner
estimated_minutes: 45
content_origin: original
content_status: validated
source_checked: 2026-12-04
lang: en
translation_key: AI基础认知/03-项目与自测/12-全库自测与掌握检查.md
translation_source_hash: bc768443900c10f9875429fc32fa4dc58cc7d43591c6d4eca8250bd1bea4891d
translation_route: zh-CN/AI基础认知/03-项目与自测/12-全库自测与掌握检查
translation_default_route: zh-CN/AI基础认知/03-项目与自测/12-全库自测与掌握检查
---

# Course-Wide Self-Check and Mastery

> [!abstract] Core Mental Model
> - **Reciting definitions is not mastery—transferring judgment to unfamiliar systems is**: Answer every prompt with your own **(1) core judgment, (2) concrete example, and (3) engineering consequence** before opening the reference explanation.
> - **Critical red-line items are non-negotiable**: Questions marked **[Critical]** cover data leakage, false ground truth, unauthorized tool execution, high-risk scoping, and rubber-stamp oversight. Revisit the linked lesson if any feel shaky.
> - **Self-score guide (64 points max)**: Score `0` (wrong/missing), `1` (right idea, missing bounds or example), or `2` (complete judgment, example, and operational consequence). Aim for **≥ 48/64 with zero `0`s on [Critical] items** before advancing.

## Section 1: Concept Map and System Shapes

1. What distinguishes an AI system from a model, and why can production accountability never be blamed on "the model itself"?
2. How do ML, DL, Generative AI, LLMs, and Agents relate hierarchically? Name one production AI system that does not use an LLM.
3. What draws the engineering boundaries between rule automation, single LLM calls, fixed workflows, and guarded agents?

Review link: [[ai-foundations/01-concept-map/01-ai-map-and-core-terms|01 AI Map and Core Terms]]

<details>
<summary>Show Reference Answer & Explanation (Questions 1–3)</summary>

1. **Model vs. system**: A model is only the probabilistic inference component; the complete system includes data pipelines, retrieval, context assembly, permission and business-rule validation, tool executors, UI, and human procedures. Legal and operational accountability always belongs to the deploying organization and named humans.
2. **Hierarchy**: AI ⊃ ML ⊃ DL ⊃ modern GenAI & LLMs; an Agent is a system architecture pattern combining state, decision logic, tools, guardrails, and feedback loops. Non-LLM example: a real-time credit-card fraud scoring model built on gradient-boosted decision trees.
3. **System boundaries**: Rules execute deterministic logic with zero inference; single LLM calls solve one-shot language steps; fixed workflows hard-code multi-step execution graphs; guarded agents delegate dynamic step/tool selection to the model at runtime and therefore require strict permission and budget guardrails.
</details>

## Section 2: Data, Training, and Leak-Free Generalization

4. Define algorithm, model, parameters, training, and inference concisely.
5. Among pre-training, fine-tuning (SFT / RL), prompting, RAG, and tool calling, which update model weights and which shape only request-time context?
6. Why do training objectives, task metrics, and business outcomes diverge? Give an example of 100% valid JSON causing a production failure.
7. **[Critical]** Why does a test set lose independence after five rounds of reading errors and editing prompts? How should the team handle it?
8. Give one concrete example each of target leakage, temporal leakage, group/duplicate leakage, and system-level contamination.
9. Why do naive random row splits inflate offline scores? Give a scenario requiring entity or temporal grouping.

Review links: [[ai-foundations/01-concept-map/02-data-model-training-and-inference|02 Data, Models, Training, and Inference]], [[ai-foundations/01-concept-map/03-generalization-data-splits-and-leakage|03 Generalization, Data Splits, and Leakage]]

<details>
<summary>Show Reference Answer & Explanation (Questions 4–9)</summary>

4. **Five core terms**: Algorithm = optimization/search procedure; parameters = learned numerical weights; model = architecture + parameters mapping input to output; training = iteratively optimizing parameters on data; inference = forward pass with fixed weights on new input.
5. **Weight vs. context updates**: Pre-training and fine-tuning/RL modify parameters; prompting, standard RAG, and tool calling leave weights unchanged and alter only per-request context or external lookups.
6. **Objective mismatch example**: Making every extraction field required raises JSON validity to 100%, but forces the model to invent syntactically valid fake order IDs when customers omit them, corrupting downstream ticket routing.
7. **Consumed holdout (Critical)**: Iteratively patching prompts against test failures causes prompt overfitting to accidental patterns in that set, turning the holdout into a dev set. Mark it consumed transparently and build a fresh blind holdout.
8. **Four leakage examples**: Target leakage (feeding post-closure `resolution_code` as an input); temporal leakage (testing March tickets against December policy docs); group leakage (adjacent chunks of one contract spanning dev and test); system-level contamination (test answers entering few-shot prompts, RAG stores, or caches).
9. **Grouped/temporal split**: One customer filing five near-duplicate outage tickets splits across dev and test under random row sampling. Group by customer/session and split chronologically to test true unseen future generalization.
</details>

## Section 3: Evaluation Loops and LLM Mechanics

10. What does each evidence source catch—and miss—across unit tests, frozen offline evals, human blind review, shadow mode, and production monitoring?
11. **[Critical]** Why can't user thumbs-up clicks, one-click draft acceptance, or raw LLM-as-a-Judge scores be treated directly as ground truth?
12. Trace how an LLM generates an answer: what roles do the tokenizer, embeddings, Transformer attention, parameters, and decoding play?
13. Why do neither `temperature=0` nor expanding to a 1M-token context window eliminate hallucinations on their own?
14. What tradeoff does test-time compute introduce in modern reasoning models, and when should you avoid high thinking budgets?

Review links: [[ai-foundations/01-concept-map/04-evaluation-evidence-and-feedback-loops|04 Evaluation Evidence and Feedback Loops]], [[ai-foundations/01-concept-map/05-how-llms-generate-answers|05 How LLMs Generate Answers]]

<details>
<summary>Show Reference Answer & Explanation (Questions 10–14)</summary>

10. **Five complementary layers**: Unit tests catch schema/ACL bugs (miss open semantics); offline suites catch regressions and risk slices (lag live shifts); human review catches subtle factual/harm issues (expensive); shadow mode catches live latency and format noise (misses real UI user interaction); monitoring catches drift and outages (sees only instrumented metrics).
11. **False ground truth (Critical)**: Clicks and draft acceptances suffer selection bias and automation bias (busy reviewers miss subtle errors); LLM judges exhibit verbosity, position, and self-preference biases. Audit and calibrate against dual-blind human gold sets before trusting them.
12. **Generation flow**: Tokenizer splits text into subword integer IDs → token embeddings map IDs to vectors → Transformer layers apply self-attention over prior tokens using fixed distributed weights → decoder selects the next token from vocabulary probabilities and appends it iteratively.
13. **Low temp & large windows ≠ grounding**: `temperature=0` removes sampling randomness without adding missing facts; stuffing a 1M window mixes stale/contradictory text, dilutes effective attention, and inflates cost. Factual grounding requires authoritative retrieval/tools and deterministic verification.
14. **Test-time compute**: Internal thinking tokens substantially boost hard planning, math, and coding accuracy at the cost of higher latency and output-token bills. Avoid heavy thinking budgets on low-latency real-time voice, simple classification, and rigid template extraction.
</details>

## Section 4: Agent Runtimes and Failure Boundaries

15. What extra system components does an Agent add over a single LLM call, and why must context, task state, short-term memory, and long-term memory stay separate?
16. **[Critical]** Why must an execution layer still refuse to blindly run a tool call whose arguments passed strict JSON Schema validation?
17. Why can't prompt injection be solved solely by adding stronger natural-language warnings to the system prompt?
18. Which specific risks are controlled by idempotency keys, step/budget circuit breakers, read/write separation, trusted identity binding, and human approval gates?
19. When a production answer is wrong, what diagnostic sequence isolates data, retrieval, context, model generation, tool permissions, and vendor drift?

Review links: [[ai-foundations/01-concept-map/06-how-agents-complete-tasks|06 How Agents Complete Tasks]], [[ai-foundations/02-engineering-decisions/07-capability-boundaries-and-failure-modes|07 Capability Boundaries and Failure Modes]]

<details>
<summary>Show Reference Answer & Explanation (Questions 15–19)</summary>

15. **Agent runtime & four state layers**: Agents add a structured state machine, tool contracts, authorization/budget policies, and observation loops. Context is ephemeral per-call input; task state is application-owned truth; short-term memory holds scratchpads/offloaded tool artifacts; long-term memory persists cross-session knowledge under ACLs/TTLs. Mixing them causes truncation amnesia and injection tampering.
16. **Schema ≠ Authorization (Critical)**: Schema validates syntax and types only—never object ownership (caller ACL), business invariants (refund caps), duplicate replay protection (idempotency), or human approval status.
17. **Defense in depth against injection**: Because instructions and untrusted data flow through the same Transformer attention layers, no pure-text prompt rule is airtight. Pair data/instruction separation with tool allowlists, least privilege, deterministic business checks, and HITL approvals.
18. **Five controls**: Idempotency prevents duplicate side effects on retry; step/budget breakers stop runaway loops; read/write separation enforces safe default access; trusted auth identity stops spoofed `user_id` escalation; HITL gates keep irreversible actions behind human sign-off.
19. **Layered triage**: Capture the trace's exact release bundle → inspect auth & input checks → verify whether retrieval surfaced fresh ground truth → inspect final assembled context for overflow or conflicts → inspect raw model output and tool returns → check recent vendor snapshot or dependency changelogs.
</details>

## Section 5: Architecture Selection, Launch Gates, and Governance

20. **[Critical]** How would you interrogate and de-risk a stakeholder ask to "automatically screen resumes and email rejections to weak candidates"?
21. Why does the Autonomy Ladder (L1–L6) insist on stepping up gradually instead of building full automation first?
22. What types of "working demos" should each of the three launch gates (Value, Quality, Risk) block?
23. Contrast shadow mode, degradation, rollback, containment, and retirement.
24. Why can a hosted provider updating a floating alias break production quality even while every request returns HTTP 200?
25. **[Critical]** When does human review (HITL) degrade into useless rubber-stamping, and what engineering measures keep it effective?
26. Why can't NIST's seven trustworthy AI characteristics be reduced to one score, and how do you balance privacy against auditability?
27. Name four conservative rules mandatory for high-impact domains (medical, credit, hiring, legal).

Review links: [[ai-foundations/02-engineering-decisions/08-when-to-use-ai-and-system-shape-selection|08 When to Use AI and System Shape Selection]], [[ai-foundations/02-engineering-decisions/09-from-prototype-to-launch-and-exit|09 From Prototype to Launch and Exit]], [[ai-foundations/02-engineering-decisions/10-responsible-use-and-risk-controls|10 Responsible Use and Risk Controls]]

<details>
<summary>Show Reference Answer & Explanation (Questions 20–27)</summary>

20. **De-risking hiring automation (Critical)**: Probe legal compliance, applicant appeal rights, objective rubrics, and error harms; reject automated scoring/rejection and narrow to L2 assistance—structured summaries strictly from candidate-authorized fields with source citations, leaving missing items blank and keeping recruiters in charge of decisions and appeals.
21. **Incremental autonomy**: Early levels (read-only / draft) validate live distributions and capture human edits at near-zero blast radius, yielding hard evidence before unlocking narrow automation.
22. **Three veto gates**: Value Gate blocks demos that fail to beat cheap rules or lose money on TCO; Quality Gate blocks leaked evals or failing risk/injection slices masked by high averages; Risk Gate blocks missing permissions, telemetry, rollback drills, or named owners.
23. **Five operational actions**: Shadow compares without user impact; degradation preserves core function during partial outages; rollback reverts a faulty release bundle; containment disables write tools/throttles traffic under attack; retirement cleanly sunsets unjustified systems and purges data.
24. **Silent drift**: Floating aliases allow weights, safety filters, or tool behavior to shift silently behind HTTP 200 responses. Pin immutable snapshots and run scheduled golden-suite regressions.
25. **Anti-rubber-stamp HITL (Critical)**: Oversight collapses without source evidence, adequate time, real veto power, or anti-automation-bias design. Fix via side-by-side verbatim highlights, zero auto-accept timers, dwell-time/edit-rate monitoring, and blind calibration audits.
26. **Trustworthy tradeoffs**: The seven qualities pull against each other, and one average conceals red-line failures. Balance privacy and auditability via pre-storage PII redaction/hashing, minimal structured evidence pointers, encrypted break-glass captures with short TTLs, and documented owner sign-off.
27. **Four high-impact rules**: Upfront legal/compliance review; no autonomous final LLM decisions; qualified expert oversight plus evidence access and human appeals; validation on real target populations—declining or narrowing deployment whenever risk cannot be bounded.
</details>

## Section 6: End-to-End Transfer Scenarios

28. Diagram a complete internal policy Q&A pipeline (entry → ACL → retrieval → context assembly → model → citation verification → human/logs) and mark every trust boundary.
29. Write 1 non-AI baseline, 6 risk slices, 1 Quality Gate, and 1 mandatory retirement trigger for that policy Q&A system.
30. For customer returns and claims, when should you build a fixed workflow versus embedding a bounded agent?
31. Suppose a release boosts offline scores by +6% while live user completion drops -8%. Write your prioritized investigation order.
32. When a high-consequence risk currently lacks a reliable automated metric, how should the team document and act on it instead of assuming low risk?

<details>
<summary>Show Reference Answer & Explanation (Questions 28–32)</summary>

28. **Policy Q&A pipeline**: Trusted Auth Gateway → input bounds & PII scan → **pre-retrieval ACL & effective-date filter** → sectioned context assembly separating instructions from retrieved snippets → LLM generating answer with doc IDs and exact offsets → deterministic citation & conflict check (degrade to raw links or human on failure) → redacted audit telemetry. Trust boundaries sit at user input, retrieved documents, and raw model output.
29. **Baseline / slices / gate / retirement**: Baseline = existing BM25 search + table of contents; 6 slices = routine queries, superseded-clause conflicts, cross-clearance ACL probes, unanswerable questions, code-switched/messy phrasing, indirect prompt injection; Quality Gate = zero ACL leaks, 100% verbatim offset match, ≥ 95% abstention accuracy on unanswerable cases; Retirement trigger = any unfixable cross-clearance policy leak or sustained TCO above human FAQ maintenance.
30. **Workflow vs. agent for returns**: Standard 7-day returns follow fixed steps (lookup order → verify window & amount → issue label or escalate) → **fixed workflow**. Complex cross-border damaged-freight claims needing dynamic carrier lookups, customs checks, and document follow-ups justify a **read-only investigation agent**, keeping final payout writes behind deterministic rules and human sign-off.
31. **Offline up / live down triage**: (1) Check live latency, timeouts, and fallback triggers (did slower responses drive abandonment?); (2) Sample failing live traces for verbosity bloat, stale-doc conflicts, or over-strict guardrail refusals; (3) Compare live vs. offline input distributions (distribution shift or leaked/overfit offline set); (4) Roll back to the prior stable Release Bundle immediately if SLOs are breached while fixing root causes.
32. **Unmeasurable high-consequence risks**: Flag explicitly as "unknown / unmeasured"—never default to low risk. Bound exposure upfront by lowering autonomy (L1/L2), requiring domain-expert review, capping traffic, or holding launch—recording residual uncertainty, named approver, and next review date in the risk register.
</details>

## Mastery Checklist

- [ ] Clearly distinguish rule automation, classic ML, single LLM calls, fixed workflows, and guarded agents on your own business scenario.
- [ ] Separate weight updates from context adaptation and diagnose all six leakage patterns.
- [ ] Explain LLM strengths and confident errors from tokenization, attention, decoding, and test-time compute.
- [ ] Diagram a guarded agent loop with ACLs, approval gates, and stop triggers, distinguishing schema validity from authorization.
- [ ] Apply Value, Quality, and Risk launch gates and choose accurately between degradation, rollback, containment, and retirement.
- [ ] Completed [[ai-foundations/03-project-and-self-assessment/11-integrated-project-meeting-action-item-assistant|11 Project: Meeting Action Item Assistant]] at ≥ 10/12 with zero `0`s on Testing, Risk, or Operations.

## Recommended Next Courses

- **Engineering Code Foundations**: [[python-fundamentals/00-index|Python Foundations for Agent Engineering]], [[data-contracts-and-structures/00-index|Data Contracts and Data Structures]], and [[api-and-systems-engineering/00-index|API and Systems Engineering Foundations]].
- **Math & Model Mechanics**: [[math-and-ml-intuition/00-index|Math and Machine Learning Intuition]] and [[deep-learning-and-transformers/00-index|Deep Learning and Transformer Architecture]].
- **Core LLM & Agent Track**: [[modern-llms-and-reasoning/00-index|Modern LLMs, Reasoning Models, and Selection]], [[prompt-engineering/00-index|Prompt Engineering]], [[context-engineering/00-index|Context Engineering]], [[tool-calling/00-index|Tool Calling and ACI Tool Design]], and [[agent-core/00-index|Agent Core Runtime]].
- Return to course index: [[ai-foundations/00-index|AI Foundations]].

## References

- [NIST: AI Risk Management Framework 1.0](https://doi.org/10.6028/NIST.AI.100-1)
- [NIST: Generative AI Profile (NIST AI 600-1)](https://doi.org/10.6028/NIST.AI.600-1)
- [OECD: Updated OECD Definition of an AI System](https://oecd.ai/en/wonk/definition)
