# Reduction lab

## Contract

Compute the sum of `n` finite FP32 values for arbitrary `n >= 0`, provided the
sum of input magnitudes is FP32-representable. That bound prevents overflow in
any partial sum; inputs outside it need a wider accumulator or a different
contract.

- Empty input is a host-side no-op with result zero.
- Every element must contribute exactly once.
- The implementation must not rely on block scheduling order.
- Floating-point results are checked with a documented tolerance, not bitwise
  equality. The tolerance scales with `sum(abs(x))` and an implementation-aware
  upper bound covering each thread's serial accumulation, the block tree, and
  the block-level atomic additions. Cancellation-heavy inputs are therefore not
  judged by relative error near zero. The all-ones coverage case still requires
  exact equality so a broad numerical bound cannot hide missing elements.
- Global-memory FP32 atomic addition can flush subnormal contributions. The
  tolerance accounts for one potentially flushed block total per launched
  block plus a final subnormal result; the suite includes multiple subnormal
  block totals whose exact CPU sum is normal.
- Performance claims must name the input size, GPU, build flags, timing scope,
  and statistic.

## Build

From the repository root:

```powershell
nvcc -std=c++17 -O3 -lineinfo -arch=sm_89 -Xcompiler /W4 `
  labs/reduction/reduction_lab.cu -o reduction_lab.exe
```

Replace `sm_89` with the compute capability of the GPU that will run the lab.
Emitting native SASS also avoids relying on a driver new enough to JIT PTX from
a newer toolkit. On Linux, replace `/W4` with `-Wall -Wextra` passed through
`-Xcompiler`.

## Validate

```powershell
.\reduction_lab.exe
compute-sanitizer --tool memcheck .\reduction_lab.exe
compute-sanitizer --tool racecheck .\reduction_lab.exe
compute-sanitizer --tool synccheck .\reduction_lab.exe
.\reduction_lab.exe --benchmark
```

The default run exercises `n = 0, 1, 31, 32, 33, 255, 256, 257`, a large
non-multiple, a multi-block workload, cancellation, mixed exponents, and large
finite values. It also includes subnormal block totals whose combined CPU sum
is normal. A million-element all-ones case requires an exact result to catch
coverage defects, while generated non-binary-decimal inputs exercise the
numerical-tolerance path.

The benchmark validates every timed output. Its reported rate is effective
input-read throughput on a warmed working set, not a DRAM-bandwidth claim. Use
Nsight Compute traffic counters before attributing that rate to a memory level.
Its input is exactly `2^24` FP32 ones. Every intermediate integer is exactly
representable, so each timed output must equal `2^24` without a tolerance; a
conservative numerical bound cannot hide missing or duplicated benchmark work.

## Practice tasks

1. Replace the block reduction with your own correct shared-memory tree.
2. Compare it with the supplied warp-shuffle version.
3. Record registers/thread, achieved occupancy, eligible warps, and elapsed
   time. Explain which metrics are causal evidence and which are merely context.
4. Replace the final `atomicAdd` with a two-pass reduction. Determine the input
   size or contention level where the extra launch wins.
5. Add a deterministic variant with a fixed reduction tree and explain its
   reproducibility/performance tradeoff.
