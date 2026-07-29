(() => {
  "use strict";

  const STORAGE_KEY = "cuda-reasoning-workbench:v1";
  const FIELD_NAMES = ["contract", "ownership", "proof", "evidence", "change", "verification"];

  const scenarios = {
    reduction: {
      title: "Unsafe arbitrary-length reduction",
      prompt:
        "You inherit an FP32 sum kernel. Tail threads return before a shared-memory reduction, and every block finishes with *out += partial. Make it correct for arbitrary n, then decide how to optimize it.",
      facts: [
        ["Input", "Contiguous FP32 array; n may be 0, 1, or non-power-of-two"],
        ["Output", "One FP32 scalar with a documented tolerance"],
        ["Current mapping", "Multiple blocks; shared-memory tree inside each block"],
        ["Observed symptom", "Intermittent wrong answers and a hang at some tail sizes"]
      ],
      rubric: [
        "Contract: includes n = 0, output initialization/overwrite semantics, every element exactly once, and a realistic floating-point tolerance.",
        "Ownership: distinguishes a thread’s grid-stride subset, one block partial, and the grid-wide final scalar.",
        "Proof: catches both non-uniform barrier participation and the non-atomic cross-block read-modify-write.",
        "Evidence: treats sanitizer/correctness failures as the first limiter; it does not profile an invalid kernel.",
        "Change: repairs inactive-lane identities and chooses a legal atomic or second-kernel grid combine before tuning the reduction primitive.",
        "Verification: uses an independent oracle, adversarial tail sizes, memcheck/racecheck/synccheck, event timing, and a result that can reject the chosen combine."
      ]
    },
    transpose: {
      title: "Correct but inefficient transpose",
      prompt:
        "A rectangular FP32 transpose is correct, but global-load sectors per request are high and elapsed time is poor. Diagnose the lane-to-address mapping before choosing a tiled rewrite.",
      facts: [
        ["Input", "Row-major M × N matrix with arbitrary rectangular shapes"],
        ["Output", "Row-major N × M matrix; no aliasing"],
        ["Observed evidence", "High global-load sectors/request; stores look efficient"],
        ["Constraint", "Preserve correctness for partial edge tiles"]
      ],
      rubric: [
        "Contract: states both logical shapes, physical strides, no-alias rule, and partial-tile behavior.",
        "Ownership: writes the byte address touched by adjacent lanes and assigns exactly one owner to each output element.",
        "Proof: guards both load and store coordinates and keeps any block barrier uniform across partial tiles.",
        "Evidence: connects strided lane addresses to excess load sectors while separating global coalescing from shared-memory bank conflicts.",
        "Change: uses a coalesced tile mapping and, if needed, padding; it predicts the resource and synchronization costs.",
        "Verification: compares adversarial rectangular shapes, load sectors and time, and rejects the diagnosis if transactions improve without relevant runtime benefit."
      ]
    },
    fusion: {
      title: "Fused kernel that became slower",
      prompt:
        "Two correct elementwise kernels were fused. The fused version moves fewer global bytes but is slower end to end. Decide what to measure and whether to keep, reduce, or reject the fusion.",
      facts: [
        ["Contract", "Same numerical result and supported shapes as the two-kernel baseline"],
        ["Observed evidence", "Lower DRAM traffic, higher elapsed time"],
        ["Possible tradeoff", "Longer live ranges may increase registers or spills"],
        ["Comparison rule", "Same inputs, build mode, device state, and timing scope"]
      ],
      rubric: [
        "Contract: preserves the baseline’s domains, precision/tolerance, aliasing rules, and end-to-end timing boundary.",
        "Ownership: traces intermediate values that moved from global memory into registers and identifies their live ranges.",
        "Proof: rechecks bounds, dependencies, and numerical ordering rather than assuming two correct kernels imply a correct fusion.",
        "Evidence: examines registers, spills, active/eligible warps, issue behavior, instruction count, and time instead of treating fewer bytes as the conclusion.",
        "Change: proposes one controlled live-range or fusion-boundary change with a predicted effect on a named resource.",
        "Verification: holds the comparison constant and rejects fusion when the complete workload does not gain enough to justify complexity."
      ]
    },
    softmax: {
      title: "Ragged stable softmax",
      prompt:
        "Implement one stable softmax per row when each row has a different valid length. Padding must become zero. Reason about empty rows, partial warps, block reductions, and numerical stability.",
      facts: [
        ["Input", "B rows with physical stride S and length[row] in [0, S]"],
        ["Output", "Valid values sum approximately to 1; padding is exactly zero"],
        ["Numerics", "FP32 inputs may include large positive or negative finite values"],
        ["Mapping candidate", "One block owns one row; threads visit columns by block stride"]
      ],
      rubric: [
        "Contract: defines empty-row behavior, valid-length bounds, padding, tolerance, and the finite-input domain.",
        "Ownership: one block owns a row, lanes own strided columns, and the block collectively owns max and sum scalars.",
        "Proof: uses identities for inactive lanes, keeps barriers uniform, subtracts the row maximum, and never normalizes an empty row by zero.",
        "Evidence: predicts whether reductions, exponentials, memory traffic, or launch overhead limit the target shape distribution.",
        "Change: targets exactly one measured mechanism, such as warp-level reduction or persistent row batching, with a stated tradeoff.",
        "Verification: covers lengths 0, 1, 31, 32, 33, and S; extreme values; padding; oracle tolerance; sanitizer runs; and a falsifying metric/time outcome."
      ]
    }
  };

  const scenarioSelect = document.querySelector("#method-scenario");
  const title = document.querySelector("#method-scenario-title");
  const prompt = document.querySelector("#method-scenario-prompt");
  const facts = document.querySelector("#method-scenario-facts");
  const progress = document.querySelector("#method-progress");
  const status = document.querySelector("#method-workbench-status");
  const checkButton = document.querySelector("#method-check");
  const resetButton = document.querySelector("#method-reset");
  const rubric = document.querySelector("#method-rubric");
  const rubricList = document.querySelector("#method-rubric-list");
  const fields = [...document.querySelectorAll(".method-workbench-fields [data-field]")];

  if (
    !scenarioSelect ||
    !title ||
    !prompt ||
    !facts ||
    !progress ||
    !status ||
    !checkButton ||
    !resetButton ||
    !rubric ||
    !rubricList ||
    fields.length !== FIELD_NAMES.length
  ) {
    return;
  }

  function emptyState() {
    return { version: 1, activeScenario: "reduction", drafts: {} };
  }

  function readState() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!parsed || parsed.version !== 1 || typeof parsed.drafts !== "object") return emptyState();

      const safe = emptyState();
      if (Object.hasOwn(scenarios, parsed.activeScenario)) safe.activeScenario = parsed.activeScenario;
      for (const scenarioId of Object.keys(scenarios)) {
        const draft = parsed.drafts[scenarioId];
        if (!draft || typeof draft !== "object") continue;
        safe.drafts[scenarioId] = {};
        for (const fieldName of FIELD_NAMES) {
          safe.drafts[scenarioId][fieldName] =
            typeof draft[fieldName] === "string" ? draft[fieldName].slice(0, 4000) : "";
        }
      }
      return safe;
    } catch {
      return emptyState();
    }
  }

  let state = readState();
  let storageAvailable = true;

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      storageAvailable = true;
    } catch {
      storageAvailable = false;
    }
  }

  function currentId() {
    return Object.hasOwn(scenarios, scenarioSelect.value) ? scenarioSelect.value : "reduction";
  }

  function currentDraft() {
    const scenarioId = currentId();
    state.drafts[scenarioId] ||= {};
    for (const fieldName of FIELD_NAMES) state.drafts[scenarioId][fieldName] ||= "";
    return state.drafts[scenarioId];
  }

  function draftedCount() {
    const draft = currentDraft();
    return FIELD_NAMES.filter(fieldName => draft[fieldName].trim()).length;
  }

  function updateProgress() {
    const count = draftedCount();
    progress.textContent = `${count} of ${FIELD_NAMES.length} reasoning fields drafted`;
    status.textContent =
      count === FIELD_NAMES.length
        ? "Reasoning chain complete. Reveal the rubric and challenge each claim."
        : `Complete ${FIELD_NAMES.length - count} more field${FIELD_NAMES.length - count === 1 ? "" : "s"} to unlock the rubric.`;
    if (!storageAvailable) status.textContent += " Drafts cannot be saved in this browser context.";
  }

  function addFact(term, description) {
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = term;
    dd.textContent = description;
    facts.append(dt, dd);
  }

  function renderScenario() {
    const scenarioId = currentId();
    const scenario = scenarios[scenarioId];
    const draft = currentDraft();

    title.textContent = scenario.title;
    prompt.textContent = scenario.prompt;
    facts.replaceChildren();
    for (const [term, description] of scenario.facts) addFact(term, description);
    for (const field of fields) field.value = draft[field.dataset.field] || "";
    rubric.hidden = true;
    rubricList.replaceChildren();
    state.activeScenario = scenarioId;
    saveState();
    updateProgress();
  }

  function renderRubric() {
    rubricList.replaceChildren();
    for (const criterion of scenarios[currentId()].rubric) {
      const item = document.createElement("li");
      item.textContent = criterion;
      rubricList.append(item);
    }
    rubric.hidden = false;
    rubric.scrollIntoView({ behavior: "smooth", block: "nearest" });
    status.textContent = "Rubric revealed. Revise any claim you cannot defend with code, an invariant, or a measurement.";
  }

  scenarioSelect.value = state.activeScenario;
  renderScenario();

  scenarioSelect.addEventListener("change", renderScenario);

  for (const field of fields) {
    field.addEventListener("input", () => {
      currentDraft()[field.dataset.field] = field.value;
      saveState();
      updateProgress();
    });
  }

  checkButton.addEventListener("click", () => {
    const missingField = fields.find(field => !field.value.trim());
    if (missingField) {
      updateProgress();
      missingField.focus();
      return;
    }
    renderRubric();
  });

  resetButton.addEventListener("click", () => {
    const scenario = scenarios[currentId()];
    if (!window.confirm(`Reset your saved draft for “${scenario.title}”?`)) return;
    state.drafts[currentId()] = {};
    renderScenario();
    status.textContent = "This scenario draft was reset.";
  });
})();
