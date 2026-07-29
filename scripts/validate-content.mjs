import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsPath = path.join(root, "docs", "gpu-kernel-skills.html");
const codingPath = path.join(root, "docs", "coding-practice.html");
const indexPath = path.join(root, "docs", "index.html");
const methodPath = path.join(root, "docs", "problem-solving-method.html");
const methodScriptPath = path.join(root, "docs", "problem-solving-method.js");
const mockPath = path.join(root, "docs", "mock-assessment.html");
const mockScriptPath = path.join(root, "docs", "mock-assessment.js");
const stylesPath = path.join(root, "docs", "styles.css");
const themeScriptPath = path.join(root, "docs", "theme-toggle.js");
const bookNavigationPath = path.join(root, "docs", "book-navigation.js");
const readmePath = path.join(root, "README.md");
const packagePath = path.join(root, "package.json");
const workflowPath = path.join(root, ".github", "workflows", "validate.yml");
const reductionLabPath = path.join(root, "labs", "reduction", "reduction_lab.cu");
const profilerToolPath = path.join(root, "tools", "ncu_compare.py");
const profilerTestPath = path.join(root, "tests", "test_ncu_compare.py");

const skillsHtml = fs.readFileSync(skillsPath, "utf8");
const codingHtml = fs.readFileSync(codingPath, "utf8");
const indexHtml = fs.readFileSync(indexPath, "utf8");
const methodHtml = fs.readFileSync(methodPath, "utf8");
const methodScript = fs.readFileSync(methodScriptPath, "utf8");
const mockHtml = fs.readFileSync(mockPath, "utf8");
const mockScript = fs.readFileSync(mockScriptPath, "utf8");
const stylesCss = fs.readFileSync(stylesPath, "utf8");
const themeScript = fs.readFileSync(themeScriptPath, "utf8");
const bookNavigation = fs.readFileSync(bookNavigationPath, "utf8");
const readme = fs.readFileSync(readmePath, "utf8");
const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
const workflow = fs.readFileSync(workflowPath, "utf8");
const reductionLab = fs.readFileSync(reductionLabPath, "utf8");
const profilerTool = fs.readFileSync(profilerToolPath, "utf8");
const profilerTest = fs.readFileSync(profilerTestPath, "utf8");
const errors = [];

function check(condition, message) {
  if (!condition) errors.push(message);
}

function plainText(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#\d+|#x[\da-f]+|[a-z][a-z0-9]+);/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeQuestion(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|#39);/gi, " ")
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function parseHttpsUrl(value, where) {
  if (typeof value !== "string" || !value || value !== value.trim() || /\s/.test(value)) {
    errors.push(`${where} must be a non-empty, trimmed HTTPS URL without whitespace.`);
    return null;
  }

  try {
    const url = new URL(value);
    check(url.protocol === "https:", `${where} must use HTTPS.`);
    check(Boolean(url.hostname), `${where} must include a hostname.`);
    check(!url.username && !url.password, `${where} must not contain credentials.`);
    return url.protocol === "https:" && url.hostname ? url.href : null;
  } catch {
    errors.push(`${where} is not a valid absolute URL: ${JSON.stringify(value)}.`);
    return null;
  }
}

function validateCountClaims(html, file, pattern, actual, minimumClaims, label) {
  const matches = [...html.matchAll(pattern)];
  check(matches.length >= minimumClaims, `${file} must contain at least ${minimumClaims} numeric ${label} count claim(s); found ${matches.length}.`);
  for (const match of matches) {
    check(Number(match[1]) === actual, `${file} has stale ${label} count ${match[1]}; actual count is ${actual}.`);
  }
}

const dataMatch = skillsHtml.match(/const quizData = ([\s\S]*?);\s*\n\s*const state =/);
check(dataMatch, "Could not locate the inline quizData object.");

const inlineQuizScripts = [...skillsHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(match => match[1])
  .filter(source => source.trim());
check(inlineQuizScripts.length === 1, `Expected one inline quiz script; found ${inlineQuizScripts.length}.`);
inlineQuizScripts.forEach((source, index) => {
  try {
    new vm.Script(source, { filename: `gpu-kernel-skills.inline-${index + 1}.js` });
  } catch (error) {
    errors.push(`Inline quiz script ${index + 1} is not valid JavaScript: ${error.message}`);
  }
});

let quizData = {};
if (dataMatch) {
  try {
    quizData = vm.runInNewContext(`(${dataMatch[1]})`, Object.create(null), { timeout: 1000 });
  } catch (error) {
    errors.push(`quizData is not valid JavaScript: ${error.message}`);
  }
}

const expectedSections = ["arch", "mem", "prof", "opt", "cpp", "port", "case"];
const dataSections = Object.keys(quizData);
const mountedSections = [...skillsHtml.matchAll(/<div class="quiz" data-section="([^"]+)"><\/div>/g)].map(match => match[1]);
check(JSON.stringify(dataSections) === JSON.stringify(expectedSections), `quizData sections must be ${expectedSections.join(", ")}; found ${dataSections.join(", ")}.`);
check(JSON.stringify(mountedSections) === JSON.stringify(expectedSections), `Quiz mounts must be ${expectedSections.join(", ")}; found ${mountedSections.join(", ")}.`);

const allowedTypes = new Set(["single", "blank", "multi", "order"]);
const allowedQuestionKeys = new Set(["type", "q", "pre", "options", "steps", "explain", "sources"]);
const seenQuestions = new Set();
const questionCatalog = [];
let quizCount = 0;

for (const [section, questions] of Object.entries(quizData)) {
  check(Array.isArray(questions) && questions.length > 0, `${section} must contain at least one question.`);
  if (!Array.isArray(questions)) continue;
  let sourcedCount = 0;

  questions.forEach((question, index) => {
    quizCount += 1;
    const where = `${section}[${index}]`;
    if (!question || typeof question !== "object" || Array.isArray(question)) {
      errors.push(`${where} must be a question object.`);
      return;
    }

    const unknownKeys = Object.keys(question).filter(key => !allowedQuestionKeys.has(key));
    check(!unknownKeys.length, `${where} has unknown field(s): ${unknownKeys.join(", ")}.`);
    const type = question.type ?? "single";
    check(allowedTypes.has(type), `${where} has unsupported type ${JSON.stringify(type)}.`);
    check(typeof question.q === "string" && question.q.trim(), `${where} needs a non-empty q string.`);
    check(typeof question.explain === "string" && question.explain.trim(), `${where} needs a non-empty explain string.`);
    if (typeof question.q === "string" && question.q.trim()) {
      const normalized = normalizeQuestion(question.q);
      check(!seenQuestions.has(normalized), `${where} duplicates another question after normalization: ${question.q}`);
      seenQuestions.add(normalized);
      questionCatalog.push({ where, text: question.q, normalized });
    }

    if (type === "order") {
      check(Array.isArray(question.steps) && question.steps.length >= 2, `${where} needs at least two ordered steps.`);
      if (Array.isArray(question.steps)) {
        check(new Set(question.steps).size === question.steps.length, `${where} has duplicate ordering steps.`);
      }
    } else {
      check(Array.isArray(question.options) && question.options.length >= 2, `${where} needs at least two options.`);
      if (Array.isArray(question.options)) {
        const labels = question.options.map(option => option?.[0]);
        const correct = question.options.filter(option => option?.[1] === true).length;
        const incorrect = question.options.filter(option => option?.[1] === false).length;
        check(question.options.every(option => Array.isArray(option) && option.length === 2 && typeof option[0] === "string" && typeof option[1] === "boolean"), `${where} options must be [string, boolean] pairs.`);
        check(new Set(labels).size === labels.length, `${where} has duplicate option labels.`);
        check(type === "multi" ? correct >= 2 : correct === 1, `${where} has ${correct} correct options; ${type} requires ${type === "multi" ? "at least two" : "exactly one"}.`);
        check(incorrect >= 1, `${where} needs at least one incorrect option.`);
      }
    }

    if (question.sources !== undefined) {
      check(Array.isArray(question.sources) && question.sources.length > 0, `${where} sources must be a non-empty array.`);
      if (Array.isArray(question.sources)) {
        if (question.sources.length) sourcedCount += 1;
        const sourceUrls = new Set();
        for (let sourceIndex = 0; sourceIndex < question.sources.length; sourceIndex += 1) {
          const source = question.sources[sourceIndex];
          const sourceWhere = `${where}.sources[${sourceIndex}]`;
          if (!source || typeof source !== "object" || Array.isArray(source)) {
            errors.push(`${sourceWhere} must be a { label, url } object.`);
            continue;
          }

          const keys = Object.keys(source);
          check(keys.length === 2 && keys.includes("label") && keys.includes("url"), `${sourceWhere} must contain exactly label and url.`);
          check(typeof source.label === "string" && source.label === source.label.trim() && source.label.length >= 4, `${sourceWhere}.label must be a meaningful trimmed string.`);
          const canonicalUrl = parseHttpsUrl(source.url, `${sourceWhere}.url`);
          if (canonicalUrl) {
            check(!sourceUrls.has(canonicalUrl), `${sourceWhere} duplicates another source URL.`);
            sourceUrls.add(canonicalUrl);
          }
        }
      }
    }
  });
  check(sourcedCount >= 2, `${section} needs at least two questions with primary or authoritative sources; found ${sourcedCount}.`);
}

const stopWords = new Set("a an and are as at be by can does for from how in into is it of on or that the this to what when which why with you your".split(" "));

function wordSet(text) {
  return new Set(normalizeQuestion(text).split(" ").filter(word => word.length > 1 && !stopWords.has(word)));
}

function jaccard(left, right) {
  let overlap = 0;
  for (const word of left) if (right.has(word)) overlap += 1;
  return overlap / (left.size + right.size - overlap);
}

for (let i = 0; i < questionCatalog.length; i += 1) {
  for (let j = i + 1; j < questionCatalog.length; j += 1) {
    const left = wordSet(questionCatalog[i].text);
    const right = wordSet(questionCatalog[j].text);
    if (Math.min(left.size, right.size) < 8) continue;
    const similarity = jaccard(left, right);
    check(similarity < 0.72, `${questionCatalog[i].where} and ${questionCatalog[j].where} look near-duplicate (${similarity.toFixed(2)} token similarity).`);
  }
}

const codingProblems = [...codingHtml.matchAll(/<article class="prob" id="q(\d+)">([\s\S]*?)<\/article>/g)];
const problemOpenCount = [...codingHtml.matchAll(/<article\b[^>]*class=(["'])[^"']*\bprob\b[^"']*\1[^>]*>/gi)].length;
check(problemOpenCount === codingProblems.length, `Found ${problemOpenCount} .prob article openings but parsed only ${codingProblems.length}; check malformed IDs, attributes, or closing tags.`);
check(codingHtml.includes('<p class="accept"><strong>Interview contract:</strong>'), "Coding page needs the global Interview contract.");

const productionStart = codingHtml.indexOf('<section id="production"');
const resourcesStart = codingHtml.indexOf('<section id="resources"');

codingProblems.forEach((match, index) => {
  const number = Number(match[1]);
  const body = match[2];
  const heading = body.match(/<div class="prob-head">\s*<h3>\s*(\d+)\./);
  const tests = body.match(/<p class="tests">\s*<strong>Tests:<\/strong>([\s\S]*?)<\/p>/);
  const prompt = body.match(/<p class="tests">[\s\S]*?<\/p>\s*<p>([\s\S]*?)<\/p>/);
  const acceptance = body.match(/<p class="accept">\s*<strong>Acceptance tests:<\/strong>([\s\S]*?)<\/p>/);
  const solution = body.match(/<details class="sol">([\s\S]*?)<\/details>/);

  check(number === index + 1, `Coding problem IDs must be sequential; expected q${index + 1}, found q${number}.`);
  check(Number(heading?.[1]) === number, `Coding q${number} heading number must match its ID.`);
  check(tests && plainText(tests[1]).length >= 30, `Coding q${number} needs a substantive Tests paragraph.`);
  check(prompt && plainText(prompt[1]).length >= 100, `Coding q${number} needs a substantive task/constraint prompt.`);

  const acceptanceText = acceptance ? plainText(acceptance[1]) : "";
  check(acceptanceText.length >= 80, `Coding q${number} needs substantive Acceptance tests.`);
  check((acceptanceText.match(/;/g) ?? []).length >= 2, `Coding q${number} Acceptance tests need multiple explicit cases.`);
  check(/\b(?:compare|exact|reference|require|sanitizer|canar\w*|finite|sum|error|unchanged)\b/i.test(acceptanceText), `Coding q${number} Acceptance tests need a correctness oracle.`);
  check(/\b(?:empty|tiny|tail|zero|none|all)\b|\b[01]\b|[{}]/i.test(acceptanceText), `Coding q${number} Acceptance tests need an edge-shape case.`);

  check(solution, `Coding q${number} needs a collapsible solution.`);
  if (solution) {
    check(/<summary>[\s\S]+?<\/summary>/.test(solution[1]), `Coding q${number} solution needs a non-empty summary.`);
    check(/<div class="sol-body">[\s\S]+?<\/div>/.test(solution[1]), `Coding q${number} solution needs a sol-body.`);
    check(/<pre class="code">[\s\S]+?<\/pre>/.test(solution[1]), `Coding q${number} solution needs a code block.`);
    check((solution[1].match(/<li>/g) ?? []).length >= 2, `Coding q${number} solution needs at least two discussion points.`);
  }

  const isProduction = match.index > productionStart && match.index < resourcesStart;
  if (isProduction) {
    check(/<strong>Reference:<\/strong>\s*<a\b[^>]*href=["']https:\/\//i.test(body), `Production coding q${number} needs an HTTPS reference.`);
  }
});

const mockTasks = [...mockHtml.matchAll(/<article class="mock-task" id="task-(\d+)" data-task-id="(t\d+)" data-points="(\d+)" data-minutes="(\d+)">([\s\S]*?)<\/article>/g)];
check(mockTasks.length === 6, `Mock assessment must contain exactly 6 tasks; found ${mockTasks.length}.`);
let mockPointTotal = 0;
let mockMinuteTotal = 0;

mockTasks.forEach((match, index) => {
  const taskNumber = Number(match[1]);
  const taskId = match[2];
  const points = Number(match[3]);
  const minutes = Number(match[4]);
  const body = match[5];
  mockPointTotal += points;
  mockMinuteTotal += minutes;

  check(taskNumber === index + 1, `Mock task order must be sequential; expected task-${index + 1}, found task-${taskNumber}.`);
  check(taskId === `t${taskNumber}`, `Mock task-${taskNumber} must use data-task-id="t${taskNumber}".`);
  check(/<div class="prompt-block">[\s\S]+?<\/div>/.test(body), `Mock ${taskId} needs a prompt block.`);
  check(/<div class="acceptance">[\s\S]*?<strong>(?:Deliverable|Acceptance criteria)/.test(body), `Mock ${taskId} needs explicit deliverable or acceptance criteria.`);
  check(new RegExp(`<textarea[^>]+data-answer="${taskId}"`).test(body), `Mock ${taskId} needs a matching candidate answer control.`);
  check(new RegExp(`<input[^>]+data-review="${taskId}"`).test(body), `Mock ${taskId} needs a matching review flag.`);
  check(/<a class="remediation-link" href="(?:gpu-kernel-skills|coding-practice)\.html#[^"]+">/.test(body), `Mock ${taskId} needs a local remediation link.`);
  check(points > 0 && minutes > 0, `Mock ${taskId} points and minutes must be positive.`);
});

check(mockPointTotal === 100, `Mock assessment points must total 100; found ${mockPointTotal}.`);
check(mockMinuteTotal === 90, `Mock assessment suggested minutes must total 90; found ${mockMinuteTotal}.`);
check(mockHtml.includes("It is not an official, copied, or verified Mercor assessment format."), "Mock assessment needs the prominent unofficial-format disclaimer.");
check(mockHtml.includes("training target, not a claimed Mercor time limit"), "Mock assessment must distinguish its practice timer from an official limit.");
check(mockHtml.includes("L1/TEX sectors / request") && mockHtml.includes("Ideal is 4 for 32 active lanes"), "Mock profiler task must use the aligned FP32 sectors-per-request baseline.");
check(/id="assessment-shell"[^>]*hidden/.test(mockHtml), "Mock candidate shell must be hidden before an attempt starts.");
check(/id="evaluator-view"[^>]*hidden/.test(mockHtml), "Mock evaluator content must be hidden before submission.");
check(/role="status" aria-live="polite"/.test(mockHtml), "Mock assessment needs an accessible live attempt-status region.");
check(mockHtml.includes('<script src="./mock-assessment.js"></script>'), "Mock assessment must load its local application script.");
check(fs.existsSync(mockScriptPath), "Mock assessment application script is missing.");

const mockRubricMatch = mockScript.match(/const TASKS = ([\s\S]*?);\s*\n\s*let elements;/);
check(mockRubricMatch, "Could not locate the mock assessment TASKS rubric data.");
let mockRubrics = [];
if (mockRubricMatch) {
  try {
    mockRubrics = vm.runInNewContext(`(${mockRubricMatch[1]})`, Object.create(null), { timeout: 1000 });
  } catch (error) {
    errors.push(`Mock assessment TASKS data is not valid JavaScript: ${error.message}`);
  }
}

check(Array.isArray(mockRubrics) && mockRubrics.length === 6, `Mock evaluator must define 6 task rubrics; found ${mockRubrics.length}.`);
const rubricCriterionIds = new Set();
let rubricPointTotal = 0;
mockRubrics.forEach((rubric, index) => {
  const where = `Mock rubric t${index + 1}`;
  const htmlTask = mockTasks[index];
  check(rubric.id === `t${index + 1}`, `${where} has unexpected id ${JSON.stringify(rubric.id)}.`);
  check(rubric.points === Number(htmlTask?.[3]), `${where} points must match the candidate task.`);
  check(typeof rubric.reference === "string" && rubric.reference.trim().length >= 220, `${where} needs substantive reference reasoning.`);
  check(typeof rubric.remediationHref === "string" && /^(?:gpu-kernel-skills|coding-practice)\.html#/.test(rubric.remediationHref), `${where} needs a local remediation target.`);
  check(typeof rubric.remediationLabel === "string" && rubric.remediationLabel.trim().length >= 12, `${where} needs a meaningful remediation label.`);
  check(Array.isArray(rubric.criteria) && rubric.criteria.length >= 4, `${where} needs at least four point-by-point criteria.`);

  let taskRubricPoints = 0;
  for (const criterion of rubric.criteria ?? []) {
    check(typeof criterion.id === "string" && criterion.id.startsWith(`${rubric.id}-`), `${where} has an invalid criterion id.`);
    check(!rubricCriterionIds.has(criterion.id), `${where} duplicates criterion id ${criterion.id}.`);
    rubricCriterionIds.add(criterion.id);
    check(Number.isInteger(criterion.points) && criterion.points > 0, `${where} criterion ${criterion.id} needs positive integer points.`);
    check(typeof criterion.label === "string" && criterion.label.trim().length >= 25, `${where} criterion ${criterion.id} needs a substantive label.`);
    taskRubricPoints += criterion.points;
  }
  check(taskRubricPoints === rubric.points, `${where} criteria total ${taskRubricPoints}; expected ${rubric.points}.`);
  rubricPointTotal += rubric.points ?? 0;
});
check(rubricPointTotal === 100, `Mock evaluator rubrics must total 100 points; found ${rubricPointTotal}.`);

const criticalCaps = new Map(mockRubrics.filter(rubric => Number.isFinite(rubric.criticalCap)).map(rubric => [rubric.id, rubric.criticalCap]));
for (const rubric of mockRubrics) {
  if (rubric.criticalCap === undefined) continue;
  check(Number.isInteger(rubric.criticalCap) && rubric.criticalCap >= 0 && rubric.criticalCap <= rubric.points, `${rubric.id} critical cap must be an integer from 0 through ${rubric.points}.`);
  check(rubric.criteria.some(criterion => criterion.critical === true), `${rubric.id} has a critical cap but no critical rubric criterion.`);
}
for (const taskId of ["t2", "t3", "t5", "t6"]) {
  check(criticalCaps.has(taskId), `${taskId} must define its intended correctness cap.`);
}
check((criticalCaps.get("t2") ?? Infinity) < 9, "Reduction safety failure must cap task 2 below half credit.");
check((criticalCaps.get("t3") ?? Infinity) <= 16, "Missing softmax stability or safety must cap task 3 at half credit.");
check((criticalCaps.get("t5") ?? Infinity) <= 7, "Unsafe stream ordering must cap task 5 at half credit.");
check((criticalCaps.get("t6") ?? Infinity) <= 5, "Missing benchmark correctness must cap task 6 at half credit.");
check(mockScript.includes('const STORAGE_KEY = "mercor.cuda.mock.v1"'), "Mock application needs a stable versioned storage key.");
check(mockScript.includes("Date.now() >= state.deadlineAt"), "Mock application must compare wall-clock time with its persisted deadline.");
check(mockScript.includes('finalizeSubmission("expired"'), "Mock application must submit expired timed attempts.");
check(mockScript.includes("response.textContent ="), "Mock evaluator must render candidate responses with textContent.");
check(!/response\.innerHTML\s*=/.test(mockScript), "Mock evaluator must not inject candidate responses with innerHTML.");
check(mockScript.includes("new Blob("), "Mock application must support JSON export.");
check(mockHtml.includes('id="export-draft"'), "Mock assessment must offer export during an active attempt.");
check(mockScript.includes('["active", "submitted"].includes(state.status)'), "Mock export must support both active and submitted attempts.");
check(mockScript.includes("localStorage.removeItem(STORAGE_KEY)"), "Mock application retake must clear saved attempt state.");
check(mockScript.includes('wordCount > 200'), "Mock application must surface decision memos over the 200-word contract.");
check(/name="practice-mode" value="untimed" checked/.test(mockHtml), "Untimed practice must be the mock assessment default.");
check(/name="prompt-mode" value="guided" checked/.test(mockHtml) && /name="prompt-mode" value="blind"/.test(mockHtml), "Mock assessment must offer guided and blind prompt modes.");
check(mockScript.includes("const STATE_VERSION = 4"), "Mock saved-state schema must use the field-merge version 4 format.");
check(mockScript.includes("const ANSWER_LIMITS = Object.freeze("), "Mock application must enforce per-answer storage limits.");
check(mockScript.includes("function sanitizeState(") && mockScript.includes("function sanitizeAnswer("), "Mock application must sanitize restored state and candidate answers.");
check(mockScript.includes('["unscored", "none", "partial", "full"]'), "Mock rubric must distinguish unscored criteria from anchored none/partial/full scoring.");
check(mockScript.includes("criterion.points / 2"), "Mock partial-credit scoring must award half of a criterion's points.");
check(mockScript.includes("handleStorageChange") && mockScript.includes("shouldAdoptRemoteState"), "Mock persistence must prevent stale tabs from overwriting a submitted or newer attempt.");
check(mockScript.includes("fieldUpdatedAt") && mockScript.includes("mergeConcurrentState"), "Mock persistence must merge independent same-attempt field edits across tabs.");
check(mockScript.includes("reconcileSubmissionTransition") && mockScript.includes("sourceTimestampCutoff"), "Mock submission must merge candidate edits saved before the terminal submission timestamp.");
check(/\(event\.key\s*!==\s*STORAGE_KEY\s*&&\s*event\.key\s*!==\s*null\)/.test(mockScript), "Mock persistence must react when another tab clears all local storage.");

const mockFiniteTimestampFunction = mockScript.match(/function finiteTimestamp\([\s\S]*?\n  \}/)?.[0] ?? "";
const mockSameAttemptFunction = mockScript.match(/function isSameAttempt\([\s\S]*?\n  \}/)?.[0] ?? "";
const mockMergeFunction = mockScript.match(/function mergeConcurrentState\([\s\S]*?\n  \}/)?.[0] ?? "";
const mockSubmissionMergeFunction = mockScript.match(/function reconcileSubmissionTransition\([\s\S]*?\n  \}/)?.[0] ?? "";
if (
  mockFiniteTimestampFunction &&
  mockSameAttemptFunction &&
  mockMergeFunction &&
  mockSubmissionMergeFunction
) {
  try {
    const mockMergeProbe = vm.runInNewContext(`
      const MAX_DATE_TIMESTAMP = 8640000000000000;
      const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
      ${mockFiniteTimestampFunction}
      ${mockSameAttemptFunction}
      ${mockMergeFunction}
      ${mockSubmissionMergeFunction}
      const base = Date.now() - 10000;
      const makeState = (status, submittedAt, answers, answerTimes) => ({
        attemptEpoch: base,
        attemptId: "same-attempt",
        status,
        submittedAt,
        answers: { ...answers },
        review: {},
        rubric: {},
        evaluatorNotes: {},
        fieldUpdatedAt: {
          answers: { ...answerTimes },
          review: {},
          rubric: {},
          evaluatorNotes: {}
        },
        updatedAt: Math.max(base, ...Object.values(answerTimes))
      });

      let state = makeState(
        "submitted",
        base + 3000,
        { t1: "submitting tab" },
        { t1: base + 1000 }
      );
      const activeRemote = makeState(
        "active",
        null,
        { t2: "saved before submit" },
        { t2: base + 2000 }
      );
      const submittingResult = reconcileSubmissionTransition(activeRemote);
      const submittingAnswers = { ...state.answers };

      state = makeState(
        "active",
        null,
        { t2: "unsaved before submit", t3: "typed after submit" },
        { t2: base + 2000, t3: base + 4000 }
      );
      const submittedRemote = makeState(
        "submitted",
        base + 3000,
        { t1: "remote terminal" },
        { t1: base + 1000 }
      );
      const receivingResult = reconcileSubmissionTransition(submittedRemote);
      ({
        submittingNeedsPersist: submittingResult.needsPersist,
        submittingAnswers,
        receivingStatus: state.status,
        receivingNeedsPersist: receivingResult.needsPersist,
        receivingAnswers: { ...state.answers }
      });
    `, Object.create(null), { timeout: 1000 });
    check(
      mockMergeProbe.submittingNeedsPersist &&
        mockMergeProbe.submittingAnswers.t1 === "submitting tab" &&
        mockMergeProbe.submittingAnswers.t2 === "saved before submit",
      "A submitting mock tab must merge candidate fields saved by an active tab before submission."
    );
    check(
      mockMergeProbe.receivingStatus === "submitted" &&
        mockMergeProbe.receivingNeedsPersist &&
        mockMergeProbe.receivingAnswers.t1 === "remote terminal" &&
        mockMergeProbe.receivingAnswers.t2 === "unsaved before submit" &&
        !Object.prototype.hasOwnProperty.call(mockMergeProbe.receivingAnswers, "t3"),
      "A mock tab receiving submission must keep pre-submission edits, discard post-submission edits, and preserve terminal status."
    );
  } catch (error) {
    errors.push(`Could not exercise mock submission-transition merging: ${error.message}`);
  }
}
check(mockScript.includes('event.key !== "Escape"'), "Mock submission and reset disclosures must support Escape.");
check(mockHtml.includes("Privacy and retention:"), "Mock assessment needs a local-data retention disclosure.");

const htmlDocuments = [
  { name: "index.html", filePath: indexPath, html: indexHtml },
  { name: "problem-solving-method.html", filePath: methodPath, html: methodHtml },
  { name: "gpu-kernel-skills.html", filePath: skillsPath, html: skillsHtml },
  { name: "coding-practice.html", filePath: codingPath, html: codingHtml },
  { name: "mock-assessment.html", filePath: mockPath, html: mockHtml }
];
const idsByPath = new Map();
let studyFigureCount = 0;

for (const document of htmlDocuments) {
  const ids = [...document.html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  check(new Set(ids).size === ids.length, `${document.name} contains duplicate id attributes.`);
  idsByPath.set(document.filePath, new Set(ids));

  check(/^<!doctype html>/i.test(document.html), `${document.name} must start with an HTML doctype.`);
  check(/<html\b[^>]*\blang="en"/i.test(document.html), `${document.name} must declare its English document language.`);
  check(/<meta\b[^>]*name="viewport"[^>]*>/i.test(document.html), `${document.name} needs a responsive viewport declaration.`);
  check((document.html.match(/<h1\b/gi) ?? []).length === 1, `${document.name} must contain exactly one h1.`);
  check(/<a\b[^>]*class="skip-link"[^>]*href="#main"[^>]*>/i.test(document.html), `${document.name} needs a skip link to #main.`);
  const mainTag = document.html.match(/<main\b[^>]*\bid="main"[^>]*>/i)?.[0] ?? "";
  check(Boolean(mainTag), `${document.name} needs <main id="main">.`);
  check(/\btabindex="-1"/i.test(mainTag), `${document.name} main target must be programmatically focusable.`);
  check(/<nav\b[^>]*class="site-nav"[^>]*aria-label="Site navigation"/i.test(document.html), `${document.name} needs the compact site navigation.`);
  check(/<nav\b[^>]*class="page-nav"[^>]*aria-label="On this page"/i.test(document.html), `${document.name} needs a separate on-page navigation.`);
  check(/<footer\b[\s\S]*?<\/footer>/i.test(document.html), `${document.name} needs a footer.`);
  check(!/\b(?:works|usable)\s+offline\b/i.test(document.html), `${document.name} must not imply that the hosted URL is automatically available offline.`);

  const themeLoads = [...document.html.matchAll(/<script\b[^>]*src="\.?\/?theme-toggle\.js"[^>]*><\/script>/gi)];
  check(themeLoads.length === 1, `${document.name} must load theme-toggle.js exactly once; found ${themeLoads.length}.`);
  const headEnd = document.html.search(/<\/head>/i);
  check(themeLoads.length === 1 && themeLoads[0].index < headEnd, `${document.name} must load theme-toggle.js in the head to avoid a theme flash.`);
  const bookNavigationLoads = [...document.html.matchAll(/<script\b[^>]*src="\.?\/?book-navigation\.js"[^>]*><\/script>/gi)];
  check(bookNavigationLoads.length === 1, `${document.name} must load book-navigation.js exactly once; found ${bookNavigationLoads.length}.`);
  check(
    bookNavigationLoads.length === 1 && bookNavigationLoads[0].index < headEnd,
    `${document.name} must load book-navigation.js in the head so the shared reader shell is available.`
  );

  for (const buttonMatch of document.html.matchAll(/<button\b([^>]*)>/gi)) {
    check(/\btype="(?:button|submit|reset)"/i.test(buttonMatch[1]), `${document.name} has a static button without an explicit type: ${buttonMatch[0]}`);
  }

  for (const figureMatch of document.html.matchAll(/<figure\b([^>]*)>([\s\S]*?)<\/figure>/gi)) {
    const attributes = figureMatch[1];
    const body = figureMatch[2];
    if (!/\bclass="[^"]*\bstudy-figure\b[^"]*"/.test(attributes)) continue;
    studyFigureCount += 1;
    const labelledBy = attributes.match(/\baria-labelledby="([^"]+)"/)?.[1];
    const captionId = body.match(/<figcaption\b[^>]*\bid="([^"]+)"[^>]*>/i)?.[1];
    check(Boolean(labelledBy), `${document.name} study figure ${studyFigureCount} needs aria-labelledby.`);
    check(Boolean(captionId), `${document.name} study figure ${studyFigureCount} needs an identified figcaption.`);
    check(labelledBy === captionId, `${document.name} study figure ${studyFigureCount} aria-labelledby must reference its figcaption.`);
    check(/\bclass="[^"]*\bsr-only\b[^"]*"/.test(body), `${document.name} study figure ${studyFigureCount} needs a screen-reader summary.`);
  }

  for (const anchorMatch of document.html.matchAll(/<a\b[^>]*>/g)) {
    const tag = anchorMatch[0];
    if (!/\btarget="_blank"/.test(tag)) continue;
    check(/\brel="[^"]*\bnoopener\b[^"]*"/.test(tag), `${document.name} has a target=_blank link without rel=noopener: ${tag}`);
  }

  for (const reference of document.html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const value = reference[1];
    if (/^https?:\/\//.test(value)) {
      try {
        const parsed = new URL(value);
        check(Boolean(parsed.hostname), `${document.name} has a malformed external URL: ${value}`);
      } catch {
        errors.push(`${document.name} has a malformed external URL: ${value}`);
      }
      continue;
    }
    if (/^[a-z]+:/i.test(value)) continue;

    const [relativeFile, fragment] = value.split("#", 2);
    const targetPath = relativeFile ? path.resolve(path.dirname(document.filePath), relativeFile.split("?", 1)[0]) : document.filePath;
    check(fs.existsSync(targetPath), `${document.name} references a missing local file: ${value}`);
    if (!fragment || !fs.existsSync(targetPath)) continue;
    if (!idsByPath.has(targetPath)) {
      const targetHtml = fs.readFileSync(targetPath, "utf8");
      idsByPath.set(targetPath, new Set([...targetHtml.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])));
    }
    check(idsByPath.get(targetPath).has(decodeURIComponent(fragment)), `${document.name} references a missing anchor: ${value}`);
  }
}

const requiredReasoningFigures = [
  [methodHtml, "method-loop-caption"],
  [methodHtml, "contract-flow-caption"],
  [methodHtml, "ownership-flow-caption"],
  [methodHtml, "sync-sequence-caption"],
  [methodHtml, "sync-decision-method-caption"],
  [methodHtml, "profiler-logic-caption"],
  [methodHtml, "worked-trace-caption"],
  [codingHtml, "answer-flow-caption"],
  [codingHtml, "sync-decision-caption"],
  [codingHtml, "collective-sequence-caption"],
  [codingHtml, "reduction-dataflow-caption"],
  [codingHtml, "matmul-state-caption"],
  [codingHtml, "kernel-review-caption"],
  [codingHtml, "csr-dataflow-caption"],
  [skillsHtml, "fusion-causal-caption"],
  [skillsHtml, "pipeline-state-caption"],
  [skillsHtml, "graph-lifecycle-caption"]
];
for (const [html, captionId] of requiredReasoningFigures) {
  check(html.includes(`id="${captionId}"`), `Required reasoning figure ${captionId} is missing.`);
}
check(codingHtml.indexOf('id="reasoning"') > 0 && codingHtml.indexOf('id="reasoning"') < codingHtml.indexOf('id="q1"'), "The visible reasoning atlas must appear before the coding problems.");
check(studyFigureCount >= 28, `Expected at least 28 responsive study figures after adding the problem-solving method, found ${studyFigureCount}.`);
check(indexHtml.includes('href="problem-solving-method.html"'), "The course hub must link to the problem-solving method.");
check(
  (methodHtml.match(/<script\b[^>]*src="\.\/problem-solving-method\.js"[^>]*><\/script>/g) || []).length === 1,
  "The problem-solving method must load its workbench script exactly once."
);
check(methodHtml.includes('id="quick-check"'), "The problem-solving method needs the timed-use reasoning checklist.");
check(methodHtml.includes('id="workbench"'), "The problem-solving method needs the active reasoning workbench.");
check(
  (methodHtml.match(/<textarea\b[^>]*data-field="/g) || []).length === 6,
  "The reasoning workbench must preserve all six reasoning fields."
);
check(
  (methodHtml.match(/<option\b[^>]*value="(?:reduction|transpose|fusion|softmax)"/g) || []).length === 4,
  "The reasoning workbench must offer four distinct CUDA scenarios."
);
check(
  methodHtml.includes("These are original CUDA practice scenarios, not official Mercor questions."),
  "The reasoning workbench must distinguish original practice from official questions."
);
check(
  methodHtml.includes("Nothing on this page uploads or submits your answers."),
  "The reasoning workbench must state its local-only privacy boundary."
);
check(
  methodScript.includes('const STORAGE_KEY = "cuda-reasoning-workbench:v1"'),
  "The reasoning workbench needs a versioned local-storage key."
);
check(
  methodScript.includes('fields.length !== FIELD_NAMES.length') && methodScript.includes("missingField.focus()"),
  "The reasoning workbench must fail closed when fields are missing."
);
check(
  !/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(methodScript),
  "The reasoning workbench must not transmit learner drafts."
);
check(!methodScript.includes(".innerHTML"), "The reasoning workbench must not render learner content through innerHTML.");
check(
  bookNavigation.indexOf('href: "problem-solving-method.html"') > 0 &&
    bookNavigation.indexOf('href: "problem-solving-method.html"') < bookNavigation.indexOf('href: "gpu-kernel-skills.html"'),
  "The problem-solving method must appear before the skills chapter in the book navigation."
);

check(quizCount >= 116, `Quiz bank unexpectedly shrank below its 116-question baseline; found ${quizCount}.`);
check(codingProblems.length >= 16, `Coding bank unexpectedly shrank below its 16-problem baseline; found ${codingProblems.length}.`);
validateCountClaims(indexHtml, "docs/index.html", /\b(\d+)\s+(?:practice\s+)?questions\b/gi, quizCount, 2, "quiz");
validateCountClaims(codingHtml, "docs/coding-practice.html", /\b(\d+)\s+(?:practice\s+)?questions\b/gi, quizCount, 1, "quiz");
validateCountClaims(indexHtml, "docs/index.html", /\b(\d+)\s+(?:kernel-writing\s+problems|kernels\s+with\s+solutions)\b/gi, codingProblems.length, 1, "coding-problem");
validateCountClaims(codingHtml, "docs/coding-practice.html", /\b(\d+)\s+(?:kernel-writing\s+problems|kernels\s+with\s+solutions)\b/gi, codingProblems.length, 2, "coding-problem");

const combinedHtml = htmlDocuments.map(document => document.html).join("\n");
const forbiddenCourseText = [
  ["Isaac Sim", "Unrelated Isaac Sim content must not appear in this CUDA course."],
  ["No grid-wide barrier exists inside a kernel", "Grid synchronization guidance must account for valid cooperative grid synchronization."],
  ["hides as much latency as", "ILP guidance must not claim a fixed equivalence with thread-level parallelism."],
  ["latency fully hidden", "Pipeline diagrams must not claim that latency is universally fully hidden."],
  ["formats mirror real assessments", "The course must not imply knowledge of an unverified assessment format."],
  ["this assessment tests", "The course must not imply access to private or verified assessment content."],
  ["microsoft.github.io/DirectX-Specs/d3d/HLSL_ShaderModel6_0.html", "The retired Shader Model 6.0 deep link must be replaced."],
  ["nvidia.github.io/cccl/libcudacxx/", "The retired libcu++ documentation URL must be replaced."],
  ["nvidia.github.io/cccl/unstable/cub/api_docs/device_wide.html", "The retired CUB device-wide URL must be replaced."]
];
for (const [phrase, message] of forbiddenCourseText) {
  check(!combinedHtml.includes(phrase), message);
}
check(!/background:\s*var\(--accent\)[^;}]*;\s*color:\s*#(?:fff|ffffff)\b/i.test(combinedHtml), "Inline accent buttons must use the theme-aware --on-accent token.");

check(stylesCss.includes('--on-accent:'), "Shared styles must define an on-accent foreground token.");
check(/:root\[data-site-theme="light"\]/.test(stylesCss), "Shared styles must define an explicit light theme.");
check(/:root\[data-site-theme="dark"\]/.test(stylesCss), "Shared styles must define an explicit dark theme.");
check(/:focus-visible/.test(stylesCss), "Shared styles must expose keyboard focus.");
check(/\.gfx-scroll[\s\S]*overflow-x:\s*auto/.test(skillsHtml + stylesCss), "Dense diagrams need a horizontally scrollable mobile wrapper.");
check(themeScript.includes('const THEMES = ["system", "light", "dark"]'), "Theme control must cycle system, light, and dark modes.");
check(themeScript.includes('matchMedia("(prefers-color-scheme: dark)")'), "System theme mode must follow the OS color preference.");
check(themeScript.includes("root.dataset.siteTheme"), "Theme control must apply an explicit root data attribute.");
check(themeScript.includes("localStorage.removeItem(KEY)"), "Returning to system theme must clear the explicit saved override.");
check(bookNavigation.includes('className = "reader-header topbar"'), "Book navigation must construct the shared reader header.");
check(bookNavigation.includes('className, "book-sidebar"') || bookNavigation.includes('"aside", "book-sidebar"'), "Book navigation must construct the chapter sidebar.");
check(bookNavigation.includes("IntersectionObserver"), "Book navigation must keep the visible section synchronized with the chapter rail.");
check(bookNavigation.includes("reading-progress-bar"), "Book navigation must expose reading progress.");
check(bookNavigation.includes("sidebar-open") && bookNavigation.includes("Escape"), "Book navigation must provide an accessible mobile drawer.");
check(/\.book-sidebar[\s\S]*position:\s*sticky/.test(stylesCss), "Shared styles must keep the desktop chapter rail visible while reading.");
check(/@media \(max-width:\s*1020px\)[\s\S]*\.book-sidebar[\s\S]*position:\s*fixed/.test(stylesCss), "Shared styles must convert the chapter rail to a mobile drawer.");
check(/\.chapter-hero h1[\s\S]*font-size:\s*clamp/.test(stylesCss), "Book pages must use a responsive reading-title scale.");

check(skillsHtml.includes("stableQuestionId("), "Quiz application must generate stable question IDs for persisted mastery.");
check(skillsHtml.includes("QUIZ_PROGRESS_KEY"), "Quiz application must use a versioned persistence key.");
check(skillsHtml.includes("const QUIZ_PROGRESS_VERSION = 4"), "Quiz saved progress must use the replica-merge version 4 format.");
check(skillsHtml.includes('id="retry-missed"'), "Quiz application must offer a retry-missed round.");
check(skillsHtml.includes('id="reset-mastery"'), "Quiz application must offer a saved-progress reset.");
check(skillsHtml.includes('aria-pressed="false"'), "Quiz answer controls must expose their pressed state.");
check(skillsHtml.includes('buildOptionsBox(prepared, "radiogroup")'), "Single-answer quiz controls must expose radio-group semantics.");
check(skillsHtml.includes('window.addEventListener("storage"'), "Quiz progress must synchronize across open tabs.");
check(skillsHtml.includes("mergeProgressStates("), "Quiz progress must merge independent cross-tab answers.");
check(skillsHtml.includes("QUIZ_REPLICA_ID") && skillsHtml.includes("mergeQuestionRecords("), "Quiz progress must retain concurrent attempts on the same question.");
check(/event\.key\s*!==\s*QUIZ_PROGRESS_KEY\s*&&\s*event\.key\s*!==\s*null/.test(skillsHtml), "Quiz progress must react when another tab clears all local storage.");
check(skillsHtml.includes("Latest correct:"), "Quiz history must distinguish latest correctness from ever-correct history.");
check(/function\s+sanitizeProgress/.test(skillsHtml), "Quiz application must sanitize restored mastery records.");
const stableIdFunction = skillsHtml.match(/function stableQuestionId\([\s\S]*?\n\}/)?.[0] ?? "";
check(
  /item\.options\s*\?\s*item\.options\b/.test(stableIdFunction) ||
    /option\s*=>\s*\[\s*option\[0\]\s*,\s*option\[1\]\s*\]/.test(stableIdFunction),
  "Stable quiz IDs must fingerprint answer correctness as well as option labels."
);

const timestampFunction = skillsHtml.match(/function timestampMs\([\s\S]*?\n\}/)?.[0] ?? "";
const aggregateRecordFunction = skillsHtml.match(/function aggregateQuestionRecord\([\s\S]*?\n\}/)?.[0] ?? "";
const mergeRecordFunction = skillsHtml.match(/function mergeQuestionRecords\([\s\S]*?\n\}/)?.[0] ?? "";
const mergeFunction = skillsHtml.match(/function mergeProgressStates\([\s\S]*?\n\}/)?.[0] ?? "";
if (timestampFunction && aggregateRecordFunction && mergeRecordFunction && mergeFunction) {
  try {
    const mergeProbe = vm.runInNewContext(`
      const QUIZ_PROGRESS_VERSION = 4;
      const MAX_SAVED_ATTEMPTS = 1000000;
      const MAX_REPLICAS_PER_QUESTION = 128;
      const QUIZ_MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
      ${timestampFunction}
      ${aggregateRecordFunction}
      ${mergeRecordFunction}
      ${mergeFunction}
      const left = {
        resetAt: "",
        items: {
          q1: aggregateQuestionRecord({
            pageA: { attempts: 1, correctAttempts: 1, lastCorrect: true, updatedAt: "2026-01-01T00:00:01.000Z", resetAt: "" }
          }, "")
        }
      };
      const right = {
        resetAt: "",
        items: {
          q1: aggregateQuestionRecord({
            pageB: { attempts: 1, correctAttempts: 0, lastCorrect: false, updatedAt: "2026-01-01T00:00:02.000Z", resetAt: "" }
          }, ""),
          q2: aggregateQuestionRecord({
            pageB: { attempts: 1, correctAttempts: 1, lastCorrect: true, updatedAt: "2026-01-01T00:00:02.000Z", resetAt: "" }
          }, "")
        }
      };
      const combined = mergeProgressStates(left, right);
      const reset = mergeProgressStates(combined, {
        resetAt: "2026-01-01T00:00:03.000Z",
        items: {}
      });
      const afterReset = mergeProgressStates(reset, {
        resetAt: "2026-01-01T00:00:03.000Z",
        items: {
          q3: aggregateQuestionRecord({
            pageC: { attempts: 1, correctAttempts: 1, lastCorrect: true, updatedAt: "2026-01-01T00:00:04.000Z", resetAt: "2026-01-01T00:00:03.000Z" }
          }, "2026-01-01T00:00:03.000Z")
        }
      });
      ({
        combinedIds: Object.keys(combined.items).sort(),
        sameQuestionAttempts: combined.items.q1.attempts,
        sameQuestionCorrectAttempts: combined.items.q1.correctAttempts,
        sameQuestionLastCorrect: combined.items.q1.lastCorrect,
        resetCount: Object.keys(reset.items).length,
        afterResetIds: Object.keys(afterReset.items).sort()
      });
    `, Object.create(null), { timeout: 1000 });
    check(
      JSON.stringify(mergeProbe.combinedIds) === JSON.stringify(["q1", "q2"]),
      "Cross-tab quiz merge must preserve answers to different questions."
    );
    check(
      mergeProbe.sameQuestionAttempts === 2 &&
        mergeProbe.sameQuestionCorrectAttempts === 1 &&
        mergeProbe.sameQuestionLastCorrect === false,
      "Cross-tab quiz merge must preserve both attempts and the latest result for the same question."
    );
    check(mergeProbe.resetCount === 0, "A newer quiz reset must remove older cross-tab answers.");
    check(
      JSON.stringify(mergeProbe.afterResetIds) === JSON.stringify(["q3"]),
      "Quiz merge must retain answers created after the latest reset."
    );
  } catch (error) {
    errors.push(`Could not exercise cross-tab quiz merge behavior: ${error.message}`);
  }
}

check(readme.includes("not affiliated with Mercor"), "README must state that the course is unofficial and unaffiliated.");
check(readme.includes("npm test"), "README must document the repository validation command.");
check(readme.includes("labs/README.md") && readme.includes("tools/README.md"), "README must link the executable labs and profiler utility.");
check(packageJson.scripts?.test?.includes("check:js") && packageJson.scripts?.test?.includes("check:python") && packageJson.scripts?.test?.includes("validate"), "npm test must run JavaScript, Python, and content checks.");
check(workflow.includes("run: npm test"), "GitHub Actions must run the same npm test command used locally.");
check(reductionLab.includes("reference_sum("), "Reduction lab needs an independent CPU correctness oracle.");
check(reductionLab.includes("cudaGetLastError()") && reductionLab.includes("cudaDeviceSynchronize()"), "Reduction lab must check asynchronous launch and execution failures.");
check(reductionLab.includes("1'000'003"), "Reduction lab must keep an adversarial non-power-of-two test size.");
check(reductionLab.includes('"atomic subnormals"') && reductionLab.includes("atomic_ftz_allowance"), "Reduction lab must test and bound per-block FP32 atomic subnormal flushing.");
check(reductionLab.includes("if (device_output) cudaFree(device_output)"), "Reduction lab must safely clean up partially initialized CUDA resources.");
check(reductionLab.includes("const std::vector<float> input(kCount, 1.0f)") && reductionLab.includes("constexpr double tolerance = 0.0"), "Reduction benchmark must keep its exact all-ones correctness gate.");
check(profilerTool.includes("--launch-id") && profilerTool.includes("launch_id"), "Profiler comparator must distinguish repeated launches of the same kernel.");
check(profilerTest.includes("test_selects_repeated_kernel_by_launch_id"), "Profiler comparator needs regression coverage for repeated kernel launches.");

if (errors.length) {
  console.error(`Content validation failed with ${errors.length} error(s):`);
  errors.forEach(error => console.error(`- ${error}`));
  process.exit(1);
}

console.log(`Validated ${quizCount} quiz questions across ${dataSections.length} sections, ${codingProblems.length} coding problems, ${mockTasks.length} mock-assessment tasks, and ${studyFigureCount} responsive study figures.`);
