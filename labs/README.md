# Executable CUDA labs

The web course explains the reasoning. These labs make you prove it with a
compiler, correctness oracle, sanitizer, and measurement.

Start with [`reduction/reduction_lab.cu`](reduction/reduction_lab.cu). The file
contains a correct reference implementation and adversarial tests. Save its
baseline, replace the kernel with your own implementation, and keep the host
contract unchanged. Then use the
[`code-review`](code-review/README.md) drill to review an unsafe optimization as
a Git diff before running it.

Recommended loop:

```text
Read the contract
      ↓
Compile with warnings and line information
      ↓
Pass the CPU-oracle boundary tests
      ↓
Run Compute Sanitizer
      ↓
Measure a stable baseline
      ↓
Change one mechanism
      ↓
Re-run correctness, sanitizer, and timing
```

Do not treat the supplied performance as a target. Results depend on GPU,
toolchain, clocks, and workload. The required outcome is a defensible
before/after experiment on the machine you actually used.
