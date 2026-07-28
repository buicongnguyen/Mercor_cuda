# Profiler utility practice

`ncu_compare.py` is a small, dependency-free Python exercise and utility for
comparing the same metrics from two Nsight Compute raw CSV exports.

```powershell
ncu --csv --page raw --kernel-name reduce_sum .\baseline.exe > baseline.csv
ncu --csv --page raw --kernel-name reduce_sum .\candidate.exe > candidate.csv

python tools\ncu_compare.py baseline.csv candidate.csv `
  --kernel reduce_sum `
  --launch-id 8 `
  --metric gpu__time_duration.sum `
  --metric sm__throughput.avg.pct_of_peak_sustained_elapsed
```

`--kernel` filters by kernel name. If that kernel appears in more than one
profiled launch, use `--launch-id` to select the exact `ID`/`Launch ID` shown in
both exports. Use `--json` for machine-readable output.

The tool intentionally reports signed deltas without labeling them good or bad.
A higher occupancy, cache hit rate, or throughput percentage is not automatically
an improvement. First verify identical inputs, builds, timing scope, replay/cache
conditions, and output correctness; then connect the changed metric to the
mechanism changed in source.

Run its unit tests with:

```powershell
python -m unittest discover -s tests -p "test_*.py"
```
