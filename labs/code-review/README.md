# Git and unfamiliar-kernel review lab

This drill targets the role requirement to review unfamiliar GPU code and
communicate an optimization decision clearly.

## Candidate task

Review [`candidate-diff.md`](candidate-diff.md) as if it were a pull request.
Do not run it first. In at most 250 words:

1. Identify every correctness, synchronization, coverage, and measurement fault.
2. Mark which finding blocks the change from merging.
3. State the smallest safe repair.
4. Name the tests and profiler evidence required before accepting the
   performance claim.
5. Separate facts visible in the diff from hypotheses that require measurement.

Then create a practice branch, implement the repair in a copy of the reduction
lab, and use `git diff --check` plus the lab’s correctness and sanitizer
commands before reviewing your final diff.

<details>
<summary>Evaluator checklist — open after writing your review</summary>

- Returning before a later block-wide barrier can leave only part of the block
  participating; use predicated loads/work while keeping barrier participation
  uniform.
- `n / blockDim.x` rounds down and loses a tail. Launch coverage must round up,
  and the kernel still needs a bounds-safe traversal.
- Removing the post-load barrier creates a shared-memory read-after-write
  hazard.
- `volatile` does not repair missing synchronization or publish data between
  blocks.
- One favorable timing is not a performance result. Require identical inputs
  and builds, correctness first, warm-ups, repeated event timing, dispersion,
  and a stated timing scope.
- A good review proposes a falsification experiment rather than promising that
  the change is faster.

</details>
