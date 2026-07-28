(function () {
  "use strict";

  const STORAGE_KEY = "mercor.cuda.mock.v1";
  const STATE_VERSION = 4;
  const LEGACY_STATE_VERSIONS = new Set([1, 2, 3]);
  const DURATION_MINUTES = 90;
  const DURATION_MS = DURATION_MINUTES * 60 * 1000;
  const AUTOSAVE_DELAY_MS = 250;
  const MAX_EVALUATOR_NOTE_LENGTH = 4000;
  const MAX_ATTEMPT_ID_LENGTH = 128;
  const MAX_DATE_TIMESTAMP = 8.64e15;
  const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
  const ANSWER_LIMITS = Object.freeze({
    t1: 12000,
    t2: 30000,
    t3: 30000,
    t4: 12000,
    t5: 30000,
    t6: 2000
  });
  const RUBRIC_LEVELS = new Set(["unscored", "none", "partial", "full"]);

  const TASKS = [
    {
      id: "t1",
      title: "Task 1 · Profiler triage",
      points: 12,
      remediationHref: "gpu-kernel-skills.html#prof",
      remediationLabel: "Review the profiler decision guide",
      reference:
        "The leading hypothesis is inefficient, scattered warp access: 15.2 L1/TEX sectors per request is 3.8 times the ideal 4 sectors for 32 active lanes loading one aligned FP32 value each, while long-scoreboard stalls are consistent with waiting on those accesses. The 81% L2 hit rate says where requests are served, not how much of every fetched sector is useful; 61% occupancy is already plausible latency-hiding capacity, not an objective. Inspect the indexed source line and test a coalesced/reordered index or data layout on identical inputs. Compare runtime, sectors per request, requested versus transferred bytes, and correctness. A contiguous-index microbenchmark that leaves sector count and time unchanged would falsify this hypothesis and redirect the investigation.",
      criteria: [
        { id: "t1-evidence", points: 3, label: "Identifies the most defensible limiting resource from the supplied evidence." },
        { id: "t1-context", points: 3, label: "Explains metric context and avoids treating one headline metric as proof." },
        { id: "t1-experiment", points: 3, label: "Proposes a controlled, falsifiable next experiment or profiler check." },
        { id: "t1-decision", points: 3, label: "Connects the expected result to a concrete optimization decision." }
      ]
    },
    {
      id: "t2",
      title: "Task 2 · Reduction review",
      points: 18,
      remediationHref: "coding-practice.html#q11",
      remediationLabel: "Repeat the CUDA debugging drill",
      criticalCap: 8,
      capReason: "unsafe synchronization, incomplete coverage, or another unresolved correctness fault",
      reference:
        "Repair correctness before tuning. Every thread in a block must encounter each block-wide barrier on the same control-flow path. Predicate out-of-range loads instead of returning before a later __syncthreads(). Accumulate all assigned elements with a bounds-safe or grid-stride loop, reduce within the block with a sound primitive or shared-memory tree, then combine block results with a valid second stage or appropriate atomic. Use an index width that cannot overflow for the allowed input range and test N = 0/1, nonmultiples of the block size, and inputs spanning multiple blocks.",
      criteria: [
        { id: "t2-faults", points: 6, critical: true, label: "Finds the correctness faults that can cause a wrong result, race, or deadlock." },
        { id: "t2-repair", points: 5, label: "Provides a coherent block and grid-level reduction repair." },
        { id: "t2-coverage", points: 4, critical: true, label: "Handles arbitrary lengths, tails, and launch-boundary cases safely." },
        { id: "t2-sequence", points: 3, label: "Separates correctness validation from later performance tuning." }
      ]
    },
    {
      id: "t3",
      title: "Task 3 · Ragged stable softmax",
      points: 32,
      remediationHref: "coding-practice.html#q9",
      remediationLabel: "Review the block-wide softmax pattern",
      criticalCap: 16,
      capReason: "numerical stability, block-wide reduction safety, or tail coverage is missing",
      reference:
        "Assign one 256-thread block to each row. For an empty row, take a block-uniform path that writes zero across the full stride. Otherwise, each thread walks valid columns c = threadIdx.x; c < length; c += blockDim.x, reduces a row maximum m with uniform block synchronization, then reduces expf(x[c] - m). After the sum is available, write expf(x[c] - m) / sum for valid columns and zero for c in [length, stride). Initialize inactive reduction lanes with -infinity or zero as appropriate; never let only a subset of threads encounter a block barrier. Launch rows blocks, treat rows == 0 as a host no-op, check the launch, and validate every requested ragged width against the double-precision oracle and row-sum tolerance.",
      criteria: [
        { id: "t3-stability", points: 8, critical: true, label: "Uses max subtraction, a correct exponential sum, and correct softmax normalization." },
        { id: "t3-reductions", points: 7, critical: true, label: "Implements safe, block-wide max and sum reductions with uniform barriers." },
        { id: "t3-tails", points: 5, critical: true, label: "Handles empty and ragged lengths safely and writes every padding element to zero." },
        { id: "t3-mapping", points: 5, label: "Uses exactly one 256-thread block per row and covers every required output." },
        { id: "t3-memory", points: 4, label: "Uses a coalesced traversal and avoids unnecessary global traffic." },
        { id: "t3-validation", points: 3, label: "Names meaningful numerical and boundary tests with an appropriate tolerance." }
      ]
    },
    {
      id: "t4",
      title: "Task 4 · Fusion regression",
      points: 14,
      remediationHref: "gpu-kernel-skills.html#opt",
      remediationLabel: "Review the optimization and fusion playbook",
      reference:
        "The fused kernel saved a launch and intermediate traffic, but those savings do not guarantee a faster result. If register demand crossed an allocation boundary, reduced active warps, or caused local-memory spills, the longer dependency chain can dominate. Compare per-kernel and end-to-end time, registers per thread, local-memory transactions, achieved occupancy, eligible warps, and memory traffic on identical workloads. Then test a smaller fusion boundary or reduce live ranges; keep fusion only if the end-to-end measurement improves. Occupancy is supporting evidence, not the objective.",
      criteria: [
        { id: "t4-evidence", points: 4, label: "Uses the before/after measurements to explain the regression." },
        { id: "t4-cause", points: 4, label: "Connects register pressure, spills, or dependency length to execution cost." },
        { id: "t4-experiment", points: 3, label: "Suggests a controlled partial-fusion or live-range experiment." },
        { id: "t4-objective", points: 3, label: "Optimizes end-to-end time rather than occupancy or fusion in isolation." }
      ]
    },
    {
      id: "t5",
      title: "Task 5 · Streams and timing repair",
      points: 14,
      remediationHref: "coding-practice.html#q12",
      remediationLabel: "Repeat the stream-pipeline problem",
      criticalCap: 7,
      capReason: "buffer lifetime, cross-stream ordering, or timing coverage remains unsafe",
      reference:
        "Pinned host memory and device buffers must remain valid until every asynchronous operation that uses them has completed. Record an event after each producer, make the consumer or reuse stream wait on the relevant event, and do not recycle a slot until its completion event has fired. For elapsed time across multiple streams, record the start before work is released, join each worker into a timing stream with events, then record and synchronize the stop event after those waits. A stop event recorded in one worker stream does not automatically include independent work in another stream.",
      criteria: [
        { id: "t5-lifetime", points: 4, critical: true, label: "Keeps host and device storage alive until all asynchronous users finish." },
        { id: "t5-ordering", points: 4, critical: true, label: "Repairs producer/consumer and reuse dependencies with explicit ordering." },
        { id: "t5-timing", points: 4, critical: true, label: "Times the complete multi-stream interval with an explicit event join." },
        { id: "t5-sequence", points: 2, label: "Presents an API sequence or timeline that can be implemented unambiguously." }
      ]
    },
    {
      id: "t6",
      title: "Task 6 · Benchmark defense",
      points: 10,
      remediationHref: "gpu-kernel-skills.html#prof",
      remediationLabel: "Review measurement and profiler guidance",
      criticalCap: 5,
      capReason: "the benchmark lacks a credible correctness gate",
      reference:
        "Reject the current 4.1× claim in a concise memo of at most 200 words. Gate every performance result on correctness against an independent oracle across normal, tiny, tail, and adversarial cases. Separate warm-up from measurement, use CUDA events around GPU work, synchronize deliberately, repeat enough times to report a robust statistic and dispersion, and state whether transfers and allocation are included. Fix or report clocks, power mode, device, software versions, shapes, dtypes, launch configuration, and competing work. Compare against a relevant library baseline and decide using end-to-end value across the target architectures, not a single favorable kernel number.",
      criteria: [
        { id: "t6-correctness", points: 3, critical: true, label: "Defines an independent correctness oracle and boundary/adversarial cases." },
        { id: "t6-timing", points: 2, label: "Uses warm-ups, repeated event timing, synchronization, and robust statistics." },
        { id: "t6-controls", points: 2, label: "Controls or reports transfer scope, environment, shapes, and configuration." },
        { id: "t6-decision", points: 2, label: "Defines a production decision rule with a relevant baseline and portability scope." },
        { id: "t6-instructions", points: 1, label: "Follows the instruction to keep the decision memo at or below 200 words." }
      ]
    }
  ];

  let elements;
  let state;
  let storageAvailable = false;
  let autosaveTimer = null;
  let countdownTimer = null;
  let submitOpener = null;
  let resetOpener = null;
  let lastTimerThreshold = null;
  let storageInvalidatedByOtherTab = false;
  const taskScoreElements = new Map();

  function init() {
    elements = collectElements();
    if (!elements) return;

    assertRubricTotals();
    storageAvailable = probeStorage();
    state = loadState();
    bindEvents();
    restoreCandidateControls();

    if (isExpiredAttempt()) {
      finalizeSubmission("expired", false);
      return;
    }

    renderAll();
  }

  function collectElements() {
    const ids = [
      "setup-panel",
      "start-attempt",
      "assessment-shell",
      "candidate-form",
      "timer-value",
      "timer-announcement",
      "progress-value",
      "review-value",
      "practice-style-value",
      "save-value",
      "storage-warning",
      "export-draft",
      "review-submit",
      "submit-panel",
      "submit-summary",
      "cancel-submit",
      "submit-final",
      "candidate-view",
      "evaluator-view",
      "evaluator-tasks",
      "score-value",
      "score-band",
      "cap-summary",
      "export-attempt",
      "retake-attempt",
      "reset-panel",
      "cancel-reset",
      "confirm-reset",
      "attempt-summary",
      "word-count-t6"
    ];
    const result = {};
    const missing = [];

    ids.forEach((id) => {
      const element = document.getElementById(id);
      result[toCamelCase(id)] = element;
      if (!element) missing.push(`#${id}`);
    });

    result.modeInputs = Array.from(document.querySelectorAll('input[name="practice-mode"]'));
    result.promptModeInputs = Array.from(document.querySelectorAll('input[name="prompt-mode"]'));
    result.tasks = Array.from(document.querySelectorAll(".mock-task[data-task-id]"));
    result.reviewSubmitBottom = document.getElementById("review-submit-bottom");
    const expectedTaskIds = TASKS.map((task) => task.id);
    const actualTaskIds = result.tasks.map((task) => task.dataset.taskId);
    const answerIds = Array.from(document.querySelectorAll("[data-answer]"), (control) => control.dataset.answer);
    const reviewIds = result.tasks.flatMap((task) =>
      Array.from(task.querySelectorAll("[data-review]"), () => task.dataset.taskId)
    );
    const exactTaskHooks =
      JSON.stringify(actualTaskIds) === JSON.stringify(expectedTaskIds) &&
      JSON.stringify(answerIds) === JSON.stringify(expectedTaskIds) &&
      JSON.stringify(reviewIds) === JSON.stringify(expectedTaskIds);

    if (
      missing.length ||
      !result.modeInputs.length ||
      !result.promptModeInputs.length ||
      result.tasks.length !== TASKS.length ||
      !exactTaskHooks
    ) {
      console.error(
        "Mock assessment could not start. Missing or unexpected page hooks:",
        missing.concat(
          result.modeInputs.length ? [] : ['input[name="practice-mode"]'],
          result.promptModeInputs.length ? [] : ['input[name="prompt-mode"]'],
          result.tasks.length === TASKS.length ? [] : ["six .mock-task elements"],
          exactTaskHooks ? [] : ["ordered, unique t1–t6 task/answer/review hooks"]
        )
      );
      return null;
    }

    return result;
  }

  function toCamelCase(value) {
    return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  }

  function assertRubricTotals() {
    const taskIds = new Set();
    const criterionIds = new Set();
    TASKS.forEach((task) => {
      if (taskIds.has(task.id)) throw new Error(`Duplicate task ID: ${task.id}.`);
      taskIds.add(task.id);
      const total = task.criteria.reduce((sum, criterion) => sum + criterion.points, 0);
      task.criteria.forEach((criterion) => {
        if (criterionIds.has(criterion.id)) {
          throw new Error(`Duplicate rubric criterion ID: ${criterion.id}.`);
        }
        criterionIds.add(criterion.id);
      });
      if (total !== task.points) {
        throw new Error(`${task.id} rubric totals ${total}, expected ${task.points}.`);
      }
    });
    const assessmentTotal = TASKS.reduce((sum, task) => sum + task.points, 0);
    if (assessmentTotal !== 100) {
      throw new Error(`Assessment rubric totals ${assessmentTotal}, expected 100.`);
    }
  }

  function createFreshState() {
    return {
      version: STATE_VERSION,
      attemptId: makeAttemptId(),
      attemptEpoch: Date.now(),
      status: "setup",
      mode: null,
      promptMode: null,
      durationMinutes: DURATION_MINUTES,
      startedAt: null,
      deadlineAt: null,
      submittedAt: null,
      submittedReason: null,
      answers: {},
      review: {},
      rubric: {},
      evaluatorNotes: {},
      fieldUpdatedAt: {
        answers: {},
        review: {},
        rubric: {},
        evaluatorNotes: {}
      },
      updatedAt: Date.now()
    };
  }

  function makeAttemptId() {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
    return `attempt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function probeStorage() {
    try {
      const probeKey = `${STORAGE_KEY}.probe`;
      localStorage.setItem(probeKey, "1");
      localStorage.removeItem(probeKey);
      return true;
    } catch (error) {
      showStorageWarning("Local storage is unavailable. This attempt will survive only while this page stays open; use Export draft before leaving.");
      return false;
    }
  }

  function loadState() {
    if (!storageAvailable) return createFreshState();

    try {
      const serialized = localStorage.getItem(STORAGE_KEY);
      if (!serialized) return createFreshState();
      return sanitizeState(JSON.parse(serialized));
    } catch (error) {
      showStorageWarning("The saved attempt could not be read. A fresh in-page attempt has been created; starting it will replace the invalid save.");
      return createFreshState();
    }
  }

  function sanitizeState(saved) {
    if (
      !saved ||
      typeof saved !== "object" ||
      !(saved.version === STATE_VERSION || LEGACY_STATE_VERSIONS.has(saved.version))
    ) {
      throw new Error("Unsupported saved-state version.");
    }

    const fresh = createFreshState();
    const validTaskIds = new Set(TASKS.map((task) => task.id));
    const validCriterionIds = new Set(TASKS.flatMap((task) => task.criteria.map((criterion) => criterion.id)));
    const status = ["setup", "active", "submitted"].includes(saved.status) ? saved.status : "setup";
    const mode = ["timed", "untimed"].includes(saved.mode) ? saved.mode : null;
    const promptMode = ["guided", "blind"].includes(saved.promptMode) ? saved.promptMode : "guided";

    fresh.attemptId = sanitizeText(saved.attemptId, MAX_ATTEMPT_ID_LENGTH) || fresh.attemptId;
    fresh.attemptEpoch =
      finiteTimestamp(saved.attemptEpoch) ||
      finiteTimestamp(saved.startedAt) ||
      finiteTimestamp(saved.updatedAt) ||
      fresh.attemptEpoch;
    fresh.status = status === "setup" || mode ? status : "setup";
    fresh.mode = fresh.status === "setup" ? null : mode;
    fresh.promptMode = fresh.status === "setup" ? null : promptMode;
    fresh.startedAt = finiteTimestamp(saved.startedAt);
    fresh.deadlineAt = fresh.mode === "timed" && fresh.startedAt ? fresh.startedAt + DURATION_MS : null;
    fresh.submittedAt = fresh.status === "submitted" ? finiteTimestamp(saved.submittedAt) || finiteTimestamp(saved.updatedAt) || Date.now() : null;
    fresh.submittedReason = fresh.status === "submitted"
      ? (saved.submittedReason === "expired" ? "expired" : "manual")
      : null;
    fresh.updatedAt = finiteTimestamp(saved.updatedAt) || Date.now();
    const savedFieldTimes =
      saved.fieldUpdatedAt &&
      typeof saved.fieldUpdatedAt === "object" &&
      !Array.isArray(saved.fieldUpdatedAt)
        ? saved.fieldUpdatedAt
        : {};
    const restoredFieldTimestamp = (group, key) => {
      const groupTimes =
        savedFieldTimes[group] &&
        typeof savedFieldTimes[group] === "object" &&
        !Array.isArray(savedFieldTimes[group])
          ? savedFieldTimes[group]
          : {};
      return finiteTimestamp(groupTimes[key]) || fresh.updatedAt;
    };

    if (fresh.status !== "setup" && saved.answers && typeof saved.answers === "object") {
      Object.entries(saved.answers).forEach(([key, value]) => {
        if (validTaskIds.has(key) && typeof value === "string") {
          fresh.answers[key] = sanitizeAnswer(key, value);
          fresh.fieldUpdatedAt.answers[key] = restoredFieldTimestamp("answers", key);
        }
      });
    }
    if (fresh.status !== "setup" && saved.review && typeof saved.review === "object") {
      Object.entries(saved.review).forEach(([key, value]) => {
        if (validTaskIds.has(key) && typeof value === "boolean") {
          fresh.review[key] = value;
          fresh.fieldUpdatedAt.review[key] = restoredFieldTimestamp("review", key);
        }
      });
    }
    if (fresh.status === "submitted" && saved.rubric && typeof saved.rubric === "object") {
      Object.entries(saved.rubric).forEach(([key, value]) => {
        if (!validCriterionIds.has(key)) return;
        const migratedValue = typeof value === "boolean" ? (value ? "full" : "none") : value;
        if (RUBRIC_LEVELS.has(migratedValue)) {
          fresh.rubric[key] = migratedValue;
          fresh.fieldUpdatedAt.rubric[key] = restoredFieldTimestamp("rubric", key);
        }
      });
    }
    if (fresh.status === "submitted" && saved.evaluatorNotes && typeof saved.evaluatorNotes === "object") {
      Object.entries(saved.evaluatorNotes).forEach(([key, value]) => {
        if (validTaskIds.has(key) && typeof value === "string") {
          fresh.evaluatorNotes[key] = sanitizeText(value, MAX_EVALUATOR_NOTE_LENGTH);
          fresh.fieldUpdatedAt.evaluatorNotes[key] =
            restoredFieldTimestamp("evaluatorNotes", key);
        }
      });
    }

    fresh.updatedAt = Math.max(
      fresh.updatedAt,
      ...Object.values(fresh.fieldUpdatedAt)
        .flatMap((group) => Object.values(group))
    );

    if (
      (fresh.status !== "setup" && !fresh.startedAt) ||
      (fresh.startedAt && fresh.startedAt > fresh.updatedAt + MAX_FUTURE_SKEW_MS) ||
      (fresh.submittedAt && fresh.startedAt && fresh.submittedAt < fresh.startedAt) ||
      fresh.attemptEpoch > fresh.updatedAt + MAX_FUTURE_SKEW_MS
    ) {
      return createFreshState();
    }

    return fresh;
  }

  function sanitizeText(value, maximumLength) {
    return typeof value === "string" ? value.slice(0, maximumLength) : "";
  }

  function sanitizeAnswer(taskId, value) {
    const maximumLength = ANSWER_LIMITS[taskId];
    return Number.isFinite(maximumLength) ? sanitizeText(value, maximumLength) : "";
  }

  function finiteTimestamp(value) {
    if (!Number.isFinite(value) || value <= 0 || value > MAX_DATE_TIMESTAMP) return null;
    if (value > Date.now() + MAX_FUTURE_SKEW_MS) return null;
    return Number.isNaN(new Date(value).getTime()) ? null : value;
  }

  function markFieldUpdated(group, key, timestamp = Date.now()) {
    if (!state.fieldUpdatedAt[group]) state.fieldUpdatedAt[group] = {};
    state.fieldUpdatedAt[group][key] = timestamp;
  }

  function bindEvents() {
    elements.startAttempt.addEventListener("click", startAttempt);
    elements.candidateForm.addEventListener("submit", (event) => event.preventDefault());
    elements.candidateForm.addEventListener("input", handleCandidateInput);
    elements.candidateForm.addEventListener("change", handleCandidateChange);
    elements.reviewSubmit.addEventListener("click", openSubmitReview);
    if (elements.reviewSubmitBottom) elements.reviewSubmitBottom.addEventListener("click", openSubmitReview);
    elements.cancelSubmit.addEventListener("click", closeSubmitReview);
    elements.submitFinal.addEventListener("click", () => finalizeSubmission("manual", true));
    elements.evaluatorTasks.addEventListener("change", handleEvaluatorChange);
    elements.evaluatorTasks.addEventListener("input", handleEvaluatorInput);
    elements.exportDraft.addEventListener("click", exportAttempt);
    elements.exportAttempt.addEventListener("click", exportAttempt);
    elements.retakeAttempt.addEventListener("click", openResetReview);
    elements.cancelReset.addEventListener("click", closeResetReview);
    elements.confirmReset.addEventListener("click", resetAttempt);
    document.addEventListener("keydown", handleDisclosureKeydown);
    window.addEventListener("storage", handleStorageChange);

    window.addEventListener("beforeunload", flushAutosave);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAutosave();
    });
  }

  function startAttempt() {
    if (state.status !== "setup") return;

    const selected = elements.modeInputs.find((input) => input.checked);
    const mode = selected && selected.value === "timed" ? "timed" : "untimed";
    const selectedPromptMode = elements.promptModeInputs.find((input) => input.checked);
    const promptMode = selectedPromptMode && selectedPromptMode.value === "blind" ? "blind" : "guided";
    const now = Date.now();

    state.status = "active";
    state.mode = mode;
    state.promptMode = promptMode;
    state.startedAt = now;
    state.deadlineAt = mode === "timed" ? now + DURATION_MS : null;
    state.submittedAt = null;
    state.submittedReason = null;
    lastTimerThreshold = null;
    persistNow();
    renderAll();

    const firstAnswer = elements.candidateForm.querySelector("[data-answer]");
    if (firstAnswer) firstAnswer.focus();
  }

  function handleCandidateInput(event) {
    const input = event.target.closest("[data-answer]");
    if (!input || state.status !== "active") return;

    const key = getAnswerKey(input);
    if (!Object.prototype.hasOwnProperty.call(ANSWER_LIMITS, key)) return;
    const sanitized = sanitizeAnswer(key, input.value);
    if (sanitized !== input.value) input.value = sanitized;
    state.answers[key] = sanitized;
    markFieldUpdated("answers", key);
    refreshCandidateStatus();
    if (!elements.submitPanel.hidden) updateSubmitSummary();
    scheduleAutosave();
  }

  function handleCandidateChange(event) {
    const checkbox = event.target.closest("[data-review]");
    if (!checkbox || state.status !== "active") return;

    const taskId = getTaskId(checkbox);
    if (!taskId) return;
    state.review[taskId] = checkbox.checked;
    markFieldUpdated("review", taskId);
    refreshCandidateStatus();
    if (!elements.submitPanel.hidden) updateSubmitSummary();
    scheduleAutosave();
  }

  function getAnswerKey(input) {
    const explicitKey = (input.dataset.answer || "").trim();
    return explicitKey || input.name || input.id || getTaskId(input);
  }

  function getTaskId(element) {
    const task = element.closest(".mock-task[data-task-id]");
    return task ? task.dataset.taskId : "";
  }

  function restoreCandidateControls() {
    elements.candidateForm.querySelectorAll("[data-answer]").forEach((input) => {
      const key = getAnswerKey(input);
      input.value = Object.prototype.hasOwnProperty.call(ANSWER_LIMITS, key)
        ? sanitizeAnswer(key, state.answers[key])
        : "";
    });
    elements.candidateForm.querySelectorAll("[data-review]").forEach((checkbox) => {
      checkbox.checked = Boolean(state.review[getTaskId(checkbox)]);
    });
  }

  function syncCandidateStateFromControls() {
    elements.candidateForm.querySelectorAll("[data-answer]").forEach((input) => {
      const key = getAnswerKey(input);
      if (!Object.prototype.hasOwnProperty.call(ANSWER_LIMITS, key)) return;
      const sanitized = sanitizeAnswer(key, input.value);
      if (sanitized !== input.value) input.value = sanitized;
      if (state.answers[key] !== sanitized) {
        state.answers[key] = sanitized;
        markFieldUpdated("answers", key);
      }
    });
    elements.candidateForm.querySelectorAll("[data-review]").forEach((checkbox) => {
      const taskId = getTaskId(checkbox);
      if (state.review[taskId] !== checkbox.checked) {
        state.review[taskId] = checkbox.checked;
        markFieldUpdated("review", taskId);
      }
    });
  }

  function renderAll() {
    const isSetup = state.status === "setup";
    const isActive = state.status === "active";
    const isSubmitted = state.status === "submitted";

    elements.setupPanel.hidden = !isSetup;
    elements.assessmentShell.hidden = isSetup;
    elements.candidateView.hidden = !isActive;
    elements.evaluatorView.hidden = !isSubmitted;
    elements.exportDraft.hidden = !isActive;
    elements.submitPanel.hidden = true;
    elements.resetPanel.hidden = true;
    setSubmitExpanded(false);
    setResetExpanded(false);
    elements.reviewSubmit.disabled = !isActive;
    if (elements.reviewSubmitBottom) elements.reviewSubmitBottom.disabled = !isActive;
    document.body.classList.toggle("blind-mode", !isSetup && state.promptMode === "blind");
    elements.practiceStyleValue.textContent = state.promptMode === "blind" ? "Blind" : "Guided";
    updateAnswerPlaceholders();
    elements.saveValue.textContent = storageAvailable ? (isSetup ? "Ready" : "Saved locally") : "Stored in this tab only";
    setCandidateLocked(!isActive);
    refreshCandidateStatus();
    renderAttemptSummary();

    if (isActive) {
      startCountdown();
    } else {
      stopCountdown();
      renderTimer();
    }

    if (isSubmitted) {
      renderEvaluator();
    } else {
      elements.evaluatorTasks.replaceChildren();
      taskScoreElements.clear();
    }
  }

  function updateAnswerPlaceholders() {
    const blind = state.status !== "setup" && state.promptMode === "blind";
    elements.candidateForm.querySelectorAll("[data-answer]").forEach((input) => {
      input.placeholder = blind
        ? input.dataset.blindPlaceholder || "Write your response."
        : input.dataset.guidedPlaceholder || "Write your response.";
    });
  }

  function setCandidateLocked(locked) {
    elements.candidateForm.querySelectorAll("input, textarea, select, button").forEach((control) => {
      control.disabled = locked;
    });
  }

  function refreshCandidateStatus() {
    const answered = getAnsweredTaskIds();
    const reviewed = TASKS.filter((task) => Boolean(state.review[task.id])).length;
    elements.progressValue.textContent = `${answered.size} / ${TASKS.length} answered`;
    elements.reviewValue.textContent = `${reviewed} marked for review`;
    const memo = typeof state.answers.t6 === "string" ? state.answers.t6 : "";
    const wordCount = memo.trim() ? memo.trim().split(/\s+/u).length : 0;
    elements.wordCountT6.textContent = `${wordCount} / 200 words`;
    elements.wordCountT6.classList.toggle("word-limit-over", wordCount > 200);
  }

  function getAnsweredTaskIds() {
    const answered = new Set();
    elements.tasks.forEach((taskElement) => {
      const hasAnswer = Array.from(taskElement.querySelectorAll("[data-answer]")).some((input) => {
        const saved = state.answers[getAnswerKey(input)];
        return typeof saved === "string" && saved.trim().length > 0;
      });
      if (hasAnswer) answered.add(taskElement.dataset.taskId);
    });
    return answered;
  }

  function openSubmitReview(event) {
    if (state.status !== "active") return;
    submitOpener = event && event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : document.activeElement;
    syncCandidateStateFromControls();
    updateSubmitSummary();
    elements.submitPanel.hidden = false;
    setSubmitExpanded(true);
    document.getElementById("submit-heading").focus();
  }

  function updateSubmitSummary() {
    const answered = getAnsweredTaskIds().size;
    const blank = TASKS.length - answered;
    const reviewed = TASKS.filter((task) => Boolean(state.review[task.id])).length;
    const blankText = blank === 1 ? "1 response is blank" : `${blank} responses are blank`;
    const reviewText = reviewed === 1 ? "1 task is marked for review" : `${reviewed} tasks are marked for review`;
    elements.submitSummary.textContent = `You answered ${answered} of ${TASKS.length} tasks; ${blankText}, and ${reviewText}. Final submission locks candidate answers for this attempt.`;
  }

  function closeSubmitReview() {
    elements.submitPanel.hidden = true;
    setSubmitExpanded(false);
    restoreFocus(submitOpener, elements.reviewSubmit);
    submitOpener = null;
  }

  function setSubmitExpanded(expanded) {
    elements.reviewSubmit.setAttribute("aria-expanded", String(expanded));
    if (elements.reviewSubmitBottom) {
      elements.reviewSubmitBottom.setAttribute("aria-expanded", String(expanded));
    }
  }

  function finalizeSubmission(reason, moveFocus) {
    if (state.status !== "active") return;
    syncCandidateStateFromControls();
    stopCountdown();
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    state.status = "submitted";
    state.submittedAt = Date.now();
    state.submittedReason = reason === "expired" ? "expired" : "manual";
    submitOpener = null;
    persistNow();
    if (state.status !== "submitted") return;
    renderAll();

    if (moveFocus || reason === "expired") {
      elements.evaluatorView.setAttribute("tabindex", "-1");
      elements.evaluatorView.focus();
    }
  }

  function handleDisclosureKeydown(event) {
    if (event.key !== "Escape") return;
    if (!elements.submitPanel.hidden) {
      event.preventDefault();
      closeSubmitReview();
      return;
    }
    if (!elements.resetPanel.hidden) {
      event.preventDefault();
      closeResetReview();
    }
  }

  function restoreFocus(preferred, fallback) {
    const target = preferred instanceof HTMLElement && preferred.isConnected && !preferred.disabled
      ? preferred
      : fallback;
    if (target instanceof HTMLElement) target.focus();
  }

  function isExpiredAttempt() {
    return state.status === "active" && state.mode === "timed" && Number.isFinite(state.deadlineAt) && Date.now() >= state.deadlineAt;
  }

  function startCountdown() {
    stopCountdown();
    renderTimer();
    if (state.mode !== "timed") return;
    countdownTimer = window.setInterval(() => {
      if (isExpiredAttempt()) {
        finalizeSubmission("expired", false);
      } else {
        renderTimer();
      }
    }, 1000);
  }

  function stopCountdown() {
    if (countdownTimer !== null) {
      window.clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function renderTimer() {
    elements.timerValue.classList.remove("is-warning", "is-urgent", "is-expired");
    elements.timerValue.removeAttribute("datetime");

    if (state.status === "setup") {
      elements.timerValue.textContent = "Not started";
      elements.timerAnnouncement.textContent = "";
      lastTimerThreshold = null;
      return;
    }
    if (state.status === "submitted") {
      elements.timerValue.textContent = state.submittedReason === "expired" ? "Time elapsed" : "Submitted";
      if (state.submittedReason === "expired") {
        elements.timerValue.classList.add("is-expired");
        announceTimerThreshold("expired", "Time elapsed. The attempt was submitted automatically.");
      } else {
        elements.timerAnnouncement.textContent = "";
      }
      return;
    }
    if (state.mode === "untimed") {
      elements.timerValue.textContent = "Untimed";
      elements.timerAnnouncement.textContent = "";
      return;
    }

    const remainingMs = Math.max(0, state.deadlineAt - Date.now());
    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const hours = Math.floor(remainingSeconds / 3600);
    const minutes = Math.floor((remainingSeconds % 3600) / 60);
    const seconds = remainingSeconds % 60;
    elements.timerValue.textContent = [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
    elements.timerValue.setAttribute("datetime", `PT${remainingSeconds}S`);
    elements.timerValue.classList.toggle("is-warning", remainingSeconds <= 10 * 60);
    elements.timerValue.classList.toggle("is-urgent", remainingSeconds <= 60);

    if (remainingSeconds <= 60) {
      announceTimerThreshold("one-minute", "One minute remains in pressure practice.");
    } else if (remainingSeconds <= 10 * 60) {
      announceTimerThreshold("ten-minutes", "Ten minutes remain in pressure practice.");
    }
  }

  function announceTimerThreshold(threshold, message) {
    if (lastTimerThreshold === threshold) return;
    lastTimerThreshold = threshold;
    elements.timerAnnouncement.textContent = message;
  }

  function renderAttemptSummary() {
    if (state.status === "setup") {
      elements.attemptSummary.textContent = "No practice attempt is active.";
      return;
    }

    const modeLabel = state.mode === "timed" ? `${DURATION_MINUTES}-minute pressure practice` : "untimed practice";
    const promptLabel = state.promptMode === "blind" ? "blind prompts" : "guided prompts";
    const started = formatDateTime(state.startedAt);
    if (state.status === "active") {
      elements.attemptSummary.textContent = `${modeLabel} with ${promptLabel}; started ${started}. Answers are autosaved when local storage is available.`;
      return;
    }

    const reason = state.submittedReason === "expired" ? "automatically submitted when time elapsed" : "submitted by the candidate";
    elements.attemptSummary.textContent = `${modeLabel} with ${promptLabel}; started ${started}; ${reason} ${formatDateTime(state.submittedAt)}. This is an unofficial practice result.`;
  }

  function formatDateTime(timestamp) {
    const safeTimestamp = finiteTimestamp(timestamp);
    if (safeTimestamp === null) return "at an unknown time";
    try {
      return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(safeTimestamp));
    } catch {
      return "at an unknown time";
    }
  }

  function renderEvaluator() {
    elements.evaluatorTasks.replaceChildren();
    taskScoreElements.clear();

    TASKS.forEach((task) => {
      const card = document.createElement("article");
      card.className = "evaluator-task";
      card.dataset.evaluatorTask = task.id;
      card.setAttribute("aria-labelledby", `evaluator-heading-${task.id}`);

      const heading = document.createElement("h3");
      heading.id = `evaluator-heading-${task.id}`;
      heading.textContent = `${task.title} (${task.points} points)`;
      card.appendChild(heading);

      const responseSection = document.createElement("section");
      responseSection.className = "evaluator-response";
      const responseHeading = document.createElement("h4");
      responseHeading.textContent = "Submitted response";
      const response = document.createElement("pre");
      response.className = "answer-review candidate-response";
      response.textContent = getTaskAnswer(task.id) || "(No response submitted.)";
      responseSection.append(responseHeading, response);
      card.appendChild(responseSection);

      const reference = document.createElement("details");
      reference.className = "reference-answer";
      const referenceSummary = document.createElement("summary");
      referenceSummary.textContent = "Open reference reasoning";
      const referenceText = document.createElement("p");
      referenceText.textContent = task.reference;
      reference.append(referenceSummary, referenceText);
      card.appendChild(reference);

      const rubric = document.createElement("fieldset");
      rubric.className = "evaluator-rubric";
      const legend = document.createElement("legend");
      legend.textContent = "Evidence level";
      rubric.appendChild(legend);

      const anchor = document.createElement("p");
      anchor.className = "rubric-anchor";
      anchor.textContent = "Use the anchors consistently: none = absent or materially incorrect; partial = valid direction but incomplete, weakly supported, or partly incorrect; full = the criterion is completely and correctly demonstrated.";
      rubric.appendChild(anchor);

      const rubricList = document.createElement("ul");
      rubricList.className = "rubric-list";

      task.criteria.forEach((criterion) => {
        const item = document.createElement("li");
        const label = document.createElement("label");
        label.className = "rubric-item";
        label.setAttribute("for", `rubric-${criterion.id}`);
        const wording = document.createElement("span");
        wording.id = `rubric-label-${criterion.id}`;
        wording.textContent = criterion.label;
        const points = document.createElement("strong");
        points.textContent = `${criterion.points} max`;
        label.append(wording);
        if (criterion.critical) {
          const critical = document.createElement("em");
          critical.className = "critical-criterion";
          critical.textContent = "critical";
          label.appendChild(critical);
        }
        label.appendChild(points);

        const level = document.createElement("select");
        level.id = `rubric-${criterion.id}`;
        level.dataset.rubricCriterion = criterion.id;
        level.setAttribute("aria-describedby", wording.id);
        [
          ["unscored", "Choose a level", 0],
          ["none", "Not demonstrated", 0],
          ["partial", "Partial", criterion.points / 2],
          ["full", "Full", criterion.points]
        ].forEach(([value, levelLabel, awarded]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = `${levelLabel} — ${formatPoints(awarded)} pt${awarded === 1 ? "" : "s"}`;
          level.appendChild(option);
        });
        level.value = normalizeRubricLevel(state.rubric[criterion.id]);
        label.appendChild(level);
        item.appendChild(label);
        rubricList.appendChild(item);
      });
      rubric.appendChild(rubricList);
      card.appendChild(rubric);

      const taskScore = document.createElement("p");
      taskScore.className = "task-score";
      taskScore.setAttribute("aria-live", "polite");
      taskScoreElements.set(task.id, taskScore);
      card.appendChild(taskScore);

      const noteLabel = document.createElement("label");
      noteLabel.className = "task-label";
      noteLabel.setAttribute("for", `note-${task.id}`);
      const noteHeading = document.createElement("span");
      noteHeading.textContent = "Evaluator notes";
      const note = document.createElement("textarea");
      note.className = "evaluator-note";
      note.id = `note-${task.id}`;
      note.dataset.evaluatorNote = task.id;
      note.rows = 3;
      note.maxLength = 4000;
      note.placeholder = "Record the evidence behind the score and the next drill to practice.";
      note.value = state.evaluatorNotes[task.id] || "";
      noteLabel.append(noteHeading, note);
      card.appendChild(noteLabel);

      const remediation = document.createElement("p");
      remediation.className = "remediation-link";
      const remediationAnchor = document.createElement("a");
      remediationAnchor.href = task.remediationHref;
      remediationAnchor.textContent = task.remediationLabel;
      remediation.append("Next practice: ", remediationAnchor);
      card.appendChild(remediation);

      elements.evaluatorTasks.appendChild(card);
    });

    updateScoreDisplay();
  }

  function getTaskAnswer(taskId) {
    const taskElement = elements.tasks.find((task) => task.dataset.taskId === taskId);
    if (!taskElement) return "";
    return Array.from(taskElement.querySelectorAll("[data-answer]"))
      .map((input) => state.answers[getAnswerKey(input)] || "")
      .filter((answer) => answer.trim())
      .join("\n\n");
  }

  function handleEvaluatorChange(event) {
    const level = event.target.closest("[data-rubric-criterion]");
    if (!level || state.status !== "submitted") return;
    const criterionId = level.dataset.rubricCriterion;
    if (!TASKS.some((task) => task.criteria.some((criterion) => criterion.id === criterionId))) return;
    state.rubric[criterionId] = normalizeRubricLevel(level.value);
    markFieldUpdated("rubric", criterionId);
    updateScoreDisplay();
    scheduleAutosave();
  }

  function handleEvaluatorInput(event) {
    const note = event.target.closest("[data-evaluator-note]");
    if (!note || state.status !== "submitted") return;
    const taskId = note.dataset.evaluatorNote;
    if (!Object.prototype.hasOwnProperty.call(ANSWER_LIMITS, taskId)) return;
    const sanitized = sanitizeText(note.value, MAX_EVALUATOR_NOTE_LENGTH);
    if (sanitized !== note.value) note.value = sanitized;
    state.evaluatorNotes[taskId] = sanitized;
    markFieldUpdated("evaluatorNotes", taskId);
    scheduleAutosave();
  }

  function calculateScore() {
    const tasks = TASKS.map((task) => {
      const levels = task.criteria.map((criterion) => ({
        criterion,
        level: normalizeRubricLevel(state.rubric[criterion.id])
      }));
      const raw = task.criteria.reduce((sum, criterion) => {
        const level = normalizeRubricLevel(state.rubric[criterion.id]);
        if (level === "full") return sum + criterion.points;
        if (level === "partial") return sum + criterion.points / 2;
        return sum;
      }, 0);
      const gradedCount = levels.filter(({ level }) => level !== "unscored").length;
      const touched = gradedCount > 0;
      const complete = gradedCount === task.criteria.length;
      const missingCritical = levels
        .filter(({ criterion, level }) => criterion.critical && level !== "full")
        .map(({ criterion }) => criterion);
      const capApplied = missingCritical.length > 0 && Number.isFinite(task.criticalCap);
      const awarded = capApplied ? Math.min(raw, task.criticalCap) : raw;
      return {
        id: task.id,
        title: task.title,
        points: task.points,
        raw,
        awarded,
        touched,
        complete,
        gradedCount,
        capApplied,
        cap: task.criticalCap || null,
        capReason: task.capReason || null,
        missingCritical: missingCritical.map((criterion) => criterion.id)
      };
    });

    return {
      total: tasks.reduce((sum, task) => sum + task.awarded, 0),
      maximum: 100,
      touched: tasks.some((task) => task.touched),
      complete: tasks.every((task) => task.complete),
      tasks
    };
  }

  function updateScoreDisplay() {
    const score = calculateScore();
    elements.scoreValue.textContent = `${formatPoints(score.total)} / ${score.maximum}`;
    elements.scoreBand.textContent = getUnofficialBand(score);
    const activeCaps = score.tasks.filter((result) => result.capApplied);
    elements.capSummary.textContent = activeCaps.length === 0
      ? "No unresolved critical caps"
      : `${activeCaps.length} unresolved critical cap${activeCaps.length === 1 ? "" : "s"}`;

    score.tasks.forEach((result) => {
      const taskScore = taskScoreElements.get(result.id);
      if (taskScore) {
        taskScore.classList.toggle("critical-cap", result.capApplied);
        taskScore.textContent = result.capApplied
          ? `Awarded ${formatPoints(result.awarded)}/${result.points}. Critical cap ${result.cap}/${result.points} is active because ${result.capReason}.`
          : `Awarded ${formatPoints(result.awarded)}/${result.points}.`;
      }
    });
  }

  function normalizeRubricLevel(value) {
    return RUBRIC_LEVELS.has(value) ? value : "unscored";
  }

  function formatPoints(value) {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }

  function getUnofficialBand(score) {
    if (!score.touched) return "Unofficial practice band: not scored yet.";
    if (!score.complete) return "Unofficial practice band: grading incomplete; score every criterion before interpreting the total.";
    const hasCriticalCap = score.tasks.some((task) => task.capApplied);
    if (score.total >= 90 && !hasCriticalCap) return "Unofficial practice band: assessment-ready performance.";
    if (score.total >= 75) return "Unofficial practice band: strong, with targeted gaps to close.";
    if (score.total >= 60) return "Unofficial practice band: developing; repeat the weakest task families.";
    return "Unofficial practice band: foundation-building; revisit correctness and measurement first.";
  }

  function scheduleAutosave() {
    state.updatedAt = Date.now();
    if (!storageAvailable) {
      elements.saveValue.textContent = "Stored in this tab only";
      return;
    }

    elements.saveValue.textContent = "Saving…";
    if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = null;
      persistNow();
    }, AUTOSAVE_DELAY_MS);
  }

  function flushAutosave() {
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
      persistNow();
    }
  }

  function persistNow() {
    if (!storageAvailable) {
      elements.saveValue.textContent = "Stored in this tab only";
      return false;
    }

    try {
      const remote = readStoredState(localStorage.getItem(STORAGE_KEY));
      if (remote) {
        const transition = reconcileSubmissionTransition(remote);
        if (transition) {
          refreshAfterSubmissionTransition(transition);
        } else if (isMergeableSameAttempt(remote)) {
          const merge = mergeConcurrentState(remote);
          if (merge.acceptedRemote) refreshAfterConcurrentMerge();
        } else if (shouldAdoptRemoteState(remote)) {
          adoptRemoteState(
            remote,
            "A newer or submitted version of this attempt was saved in another tab. This tab now shows that authoritative state."
          );
          return false;
        }
      }
      state.updatedAt = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      elements.saveValue.textContent = "Saved locally";
      return true;
    } catch (error) {
      storageAvailable = false;
      elements.saveValue.textContent = "Stored in this tab only";
      showStorageWarning("Autosave stopped because local storage is unavailable. Use Export draft before leaving the page.");
      return false;
    }
  }

  function showStorageWarning(message) {
    const warning = document.getElementById("storage-warning");
    if (!warning) return;
    warning.hidden = false;
    warning.textContent = message;
  }

  function readStoredState(serialized) {
    if (!serialized) return null;
    try {
      return sanitizeState(JSON.parse(serialized));
    } catch {
      return null;
    }
  }

  function shouldAdoptRemoteState(remote) {
    if (remote.attemptEpoch > state.attemptEpoch) return true;
    if (remote.attemptEpoch < state.attemptEpoch) return false;
    if (remote.attemptId !== state.attemptId) return remote.updatedAt > state.updatedAt;
    const statusRank = { setup: 0, active: 1, submitted: 2 };
    if (statusRank[remote.status] !== statusRank[state.status]) {
      return statusRank[remote.status] > statusRank[state.status];
    }
    return remote.updatedAt > state.updatedAt;
  }

  function isMergeableSameAttempt(remote) {
    return (
      isSameAttempt(remote) &&
      remote.status === state.status &&
      (state.status === "active" || state.status === "submitted")
    );
  }

  function isSameAttempt(remote) {
    return (
      remote.attemptEpoch === state.attemptEpoch &&
      remote.attemptId === state.attemptId
    );
  }

  function mergeConcurrentState(
    remote,
    groups = ["answers", "review", "rubric", "evaluatorNotes"],
    sourceTimestampCutoff = Number.POSITIVE_INFINITY
  ) {
    let acceptedRemote = false;
    let localAhead = false;

    groups.forEach((group) => {
      const localValues = state[group];
      const remoteValues = remote[group];
      const localTimes = state.fieldUpdatedAt[group];
      const remoteTimes = remote.fieldUpdatedAt[group];
      const keys = new Set([
        ...Object.keys(localValues),
        ...Object.keys(remoteValues)
      ]);

      keys.forEach((key) => {
        const localTime = finiteTimestamp(localTimes[key]) || 0;
        const remoteTime = finiteTimestamp(remoteTimes[key]) || 0;
        if (remoteTime > sourceTimestampCutoff) return;
        const localHasValue = Object.prototype.hasOwnProperty.call(localValues, key);
        const remoteHasValue = Object.prototype.hasOwnProperty.call(remoteValues, key);
        const localValue = localHasValue ? localValues[key] : undefined;
        const remoteValue = remoteHasValue ? remoteValues[key] : undefined;
        const valuesDiffer =
          localHasValue !== remoteHasValue || localValue !== remoteValue;

        let remoteWins = remoteTime > localTime;
        if (remoteTime === localTime && valuesDiffer) {
          remoteWins =
            JSON.stringify([remoteHasValue, remoteValue]) >
            JSON.stringify([localHasValue, localValue]);
        }

        if (remoteWins) {
          if (remoteHasValue) localValues[key] = remoteValue;
          else delete localValues[key];
          localTimes[key] = remoteTime;
          acceptedRemote = true;
        } else if (localTime > remoteTime || valuesDiffer) {
          localAhead = true;
        }
      });
    });

    state.updatedAt = Math.max(state.updatedAt, remote.updatedAt);
    return { acceptedRemote, localAhead };
  }

  function reconcileSubmissionTransition(remote) {
    if (
      !isSameAttempt(remote) ||
      remote.status === state.status ||
      (remote.status !== "submitted" && state.status !== "submitted")
    ) {
      return null;
    }

    const candidateGroups = ["answers", "review"];
    if (remote.status === "submitted") {
      const localActiveState = state;
      state = remote;
      const merge = mergeConcurrentState(
        localActiveState,
        candidateGroups,
        state.submittedAt || 0
      );
      return {
        acceptedCandidateData: merge.acceptedRemote,
        adoptedRemoteSubmission: true,
        needsPersist: merge.acceptedRemote
      };
    }

    const merge = mergeConcurrentState(
      remote,
      candidateGroups,
      state.submittedAt || 0
    );
    return {
      acceptedCandidateData: merge.acceptedRemote,
      adoptedRemoteSubmission: false,
      // The active write is now in storage; reassert the terminal state even
      // when it contained no newer candidate fields.
      needsPersist: true
    };
  }

  function refreshAfterConcurrentMerge() {
    restoreCandidateControls();
    if (state.status === "submitted") renderEvaluator();
    else refreshCandidateStatus();
    elements.saveValue.textContent = "Saved locally";
  }

  function refreshAfterSubmissionTransition(transition) {
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    stopCountdown();
    restoreCandidateControls();
    renderAll();
    showStorageWarning(
      transition.adoptedRemoteSubmission
        ? "This attempt was submitted in another tab. Candidate edits timestamped before submission were merged; the terminal submission is now locked here."
        : "Candidate edits saved by another tab before this submission were merged. This submitted attempt remains locked."
    );
  }

  function adoptRemoteState(remote, message) {
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    stopCountdown();
    state = remote;
    restoreCandidateControls();
    renderAll();
    showStorageWarning(message);
  }

  function handleStorageChange(event) {
    if (
      event.storageArea !== localStorage ||
      (event.key !== STORAGE_KEY && event.key !== null)
    ) {
      return;
    }
    if (event.key === null || !event.newValue) {
      storageInvalidatedByOtherTab = true;
      storageAvailable = false;
      const fresh = createFreshState();
      fresh.attemptEpoch = Math.max(fresh.attemptEpoch, state.attemptEpoch + 1);
      adoptRemoteState(
        fresh,
        "This attempt was cleared in another tab. Start a new attempt here only after the other tab finishes resetting."
      );
      return;
    }
    const remote = readStoredState(event.newValue);
    const transition = remote ? reconcileSubmissionTransition(remote) : null;
    if (transition) {
      storageAvailable = true;
      storageInvalidatedByOtherTab = false;
      refreshAfterSubmissionTransition(transition);
      if (transition.needsPersist) persistNow();
      return;
    }
    if (remote && isMergeableSameAttempt(remote)) {
      storageAvailable = true;
      storageInvalidatedByOtherTab = false;
      const merge = mergeConcurrentState(remote);
      if (merge.acceptedRemote) {
        refreshAfterConcurrentMerge();
        showStorageWarning("Another tab updated this attempt. Independent answer and scoring edits were merged.");
      }
      if (merge.localAhead) persistNow();
      return;
    }
    if (remote && (storageInvalidatedByOtherTab || shouldAdoptRemoteState(remote))) {
      const restoresSubmittedState =
        remote.status === "submitted" && state.status !== "submitted";
      storageAvailable = true;
      storageInvalidatedByOtherTab = false;
      adoptRemoteState(
        remote,
        "This attempt changed in another tab. The newer or submitted state is now shown here."
      );
      if (restoresSubmittedState) {
        try {
          const storedNow = readStoredState(localStorage.getItem(STORAGE_KEY));
          if (
            !storedNow ||
            storedNow.status !== "submitted" ||
            storedNow.updatedAt < remote.updatedAt
          ) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(remote));
          }
        } catch {
          storageAvailable = false;
        }
      }
    }
  }

  function exportAttempt() {
    if (!["active", "submitted"].includes(state.status)) return;
    if (state.status === "active") syncCandidateStateFromControls();
    flushAutosave();
    persistNow();
    const isSubmitted = state.status === "submitted";
    const score = isSubmitted ? calculateScore() : null;
    const exportData = {
      schemaVersion: STATE_VERSION,
      exportedAt: new Date().toISOString(),
      disclaimer: "Unofficial Mercor-focused CUDA practice simulation. Original training material; not an official assessment or pass prediction.",
      privacy: "This file was created locally in your browser and may contain all candidate responses and evaluator notes.",
      attempt: {
        id: state.attemptId,
        status: state.status,
        mode: state.mode,
        promptMode: state.promptMode,
        durationMinutes: state.mode === "timed" ? DURATION_MINUTES : null,
        startedAt: toIso(state.startedAt),
        submittedAt: toIso(state.submittedAt),
        submittedReason: state.submittedReason,
        answers: { ...state.answers },
        markedForReview: { ...state.review }
      },
      evaluation: isSubmitted
        ? {
            rubric: { ...state.rubric },
            notes: { ...state.evaluatorNotes },
            score
          }
        : null
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const shortId = state.attemptId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 16) || "attempt";
    link.href = url;
    link.download = `mercor-cuda-mock-${isSubmitted ? "submitted" : "draft"}-${shortId}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function toIso(timestamp) {
    const safeTimestamp = finiteTimestamp(timestamp);
    if (safeTimestamp === null) return null;
    try {
      return new Date(safeTimestamp).toISOString();
    } catch {
      return null;
    }
  }

  function openResetReview(event) {
    resetOpener = event && event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : document.activeElement;
    elements.resetPanel.hidden = false;
    setResetExpanded(true);
    document.getElementById("reset-heading").focus();
  }

  function closeResetReview() {
    elements.resetPanel.hidden = true;
    setResetExpanded(false);
    restoreFocus(resetOpener, elements.retakeAttempt);
    resetOpener = null;
  }

  function setResetExpanded(expanded) {
    elements.retakeAttempt.setAttribute("aria-expanded", String(expanded));
  }

  function resetAttempt() {
    stopCountdown();
    if (autosaveTimer !== null) {
      window.clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
      storageAvailable = probeStorage();
    } catch (error) {
      storageAvailable = false;
      showStorageWarning("The prior saved attempt could not be erased and may reappear after reload. This fresh attempt exists only in this tab; clear this site's browser data to remove the old record.");
    }

    state = createFreshState();
    elements.candidateForm.reset();
    elements.modeInputs.forEach((input) => {
      input.checked = input.value === "untimed";
    });
    elements.promptModeInputs.forEach((input) => {
      input.checked = input.value === "guided";
    });
    submitOpener = null;
    resetOpener = null;
    lastTimerThreshold = null;
    restoreCandidateControls();
    persistNow();
    renderAll();
    elements.startAttempt.focus();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
