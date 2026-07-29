# Mercor-focused CUDA preparation course

An original, unofficial study course for GPU kernel optimization work: CUDA
correctness, profiler-guided diagnosis, C++17, portability, coding practice, and
assessment rehearsal.

This repository is not affiliated with Mercor and does not contain copied,
leaked, or verified assessment questions. During a real assessment, follow the
current instructions and integrity rules shown by the assessment provider.

## Study sequence

1. Start at the [course hub](docs/index.html).
2. Learn the repeatable reasoning process in
   [How to Think Through CUDA Problems](docs/problem-solving-method.html).
3. Learn the machine model and profiler workflow in
   [GPU kernel skills](docs/gpu-kernel-skills.html).
4. Use the reasoning atlas and solve the problems in
   [coding practice](docs/coding-practice.html) before opening each solution.
5. Take the [mock assessment](docs/mock-assessment.html) in blind or guided
   practice mode.
6. Review missed skills, repeat weak topics, and retake with newly shuffled
   answer choices and ordering-step pools.

The live GitHub Pages build is available at:
https://buicongnguyen.github.io/Mercor_cuda/

## Run locally

The course has no runtime package dependencies. Serve the `docs` directory so
browser storage, modules, and relative links behave as they do on GitHub Pages:

```powershell
python -m http.server 8000 --directory docs
```

Then open `http://localhost:8000/`.

The course uses a shared book reader on every page: a scrollable chapter rail on
desktop, an off-canvas chapter drawer on smaller screens, visible-section
tracking, reading progress, and previous/next chapter links. The theme control
cycles through system, light, and dark modes and remembers an explicit choice.

The pages can also be downloaded for disconnected study. “No runtime
dependencies” does not mean that a previously visited GitHub Pages URL is
guaranteed to remain available without a network connection.

## Validate changes

Node.js 20 or later is recommended.

```powershell
npm test
```

The checks validate JavaScript syntax, question and task schemas, count claims,
duplicate IDs, local links and anchors, source URL structure, solution
contracts, mock rubric totals, accessibility summaries for study figures, and
other course invariants. Pull requests run the same checks in GitHub Actions.

For role-aligned hands-on work, use the [CUDA labs](labs/README.md) and the
[Nsight Compute CSV comparison utility](tools/README.md).

## Content standards

- Correctness and safety come before performance.
- Architecture-specific numbers must name the assumed architecture or be framed
  as examples.
- Profiler counters are evidence, not conclusions. Explanations should connect
  a metric to source behavior and a falsifiable experiment.
- API-, architecture-, and profiler-specific claims should cite an authoritative
  source, preferably current NVIDIA, AMD, Microsoft, or language documentation.
- Coding exercises need explicit contracts, boundary cases, correctness oracles,
  and a defensible measurement plan.
- Treat existing `quizData` arrays as append-only. Persisted question identity
  uses section, source position, and answer-key revision; append new questions
  instead of reordering old ones.
- New visuals need a visible caption, a useful screen-reader summary, and a
  readable mobile layout.
- Never add copied assessment material or claim that the practice score predicts
  an official outcome.

## Local data and privacy

Quiz mastery and mock-assessment drafts are stored only in the browser through
`localStorage`. They are not transmitted by this static site. Clearing site
storage or resetting an attempt removes that local state. Exported attempt files
can contain candidate answers and evaluator notes, so handle them as personal
study records.

## Repository layout

```text
docs/       GitHub Pages course and browser applications
labs/       Executable CUDA exercises and validation contracts
scripts/    Content and repository validation
tools/      Small role-aligned profiler/data utilities
tests/      Dependency-free utility tests
.github/    Continuous-integration checks
```

GitHub Pages currently serves the `docs` directory from `main`.
