"""Compare matching metrics from two Nsight Compute CSV exports.

The parser intentionally uses only the Python standard library. It accepts the
preamble emitted by ``ncu --csv --page raw`` and locates the row containing the
``Metric Name`` and ``Metric Value`` columns.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Iterable


NUMBER_PATTERN = re.compile(
    r"^\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)\s*([kKmMgGtT]?)\s*(%)?\s*$"
)
SCALE = {"": 1.0, "k": 1.0e3, "m": 1.0e6, "g": 1.0e9, "t": 1.0e12}


@dataclass(frozen=True)
class Metric:
    name: str
    value: float
    unit: str
    kernel: str
    launch_id: str


@dataclass(frozen=True)
class Comparison:
    name: str
    unit: str
    baseline: float
    candidate: float
    delta: float
    delta_percent: float | None


def _normalise_header(value: str) -> str:
    return " ".join(value.strip().lower().split())


def _parse_number(value: str) -> tuple[float, bool]:
    compact = value.replace(",", "")
    match = NUMBER_PATTERN.match(compact)
    if not match:
        raise ValueError(f"unsupported metric value {value!r}")
    number = float(match.group(1)) * SCALE[match.group(2).lower()]
    is_percent = bool(match.group(3))
    return number, is_percent


def parse_ncu_csv(
    text: str,
    kernel_filter: str | None = None,
    launch_id: str | None = None,
) -> dict[str, Metric]:
    """Parse one selected Nsight Compute launch into metrics keyed by name."""

    rows = list(csv.reader(io.StringIO(text)))
    header_index = None
    normalised_header: list[str] = []
    for index, row in enumerate(rows):
        candidate = [_normalise_header(cell) for cell in row]
        if "metric name" in candidate and "metric value" in candidate:
            header_index = index
            normalised_header = candidate
            break

    if header_index is None:
        raise ValueError("could not find Metric Name / Metric Value CSV header")

    name_index = normalised_header.index("metric name")
    value_index = normalised_header.index("metric value")
    unit_index = (
        normalised_header.index("metric unit")
        if "metric unit" in normalised_header
        else None
    )
    kernel_index = next(
        (
            normalised_header.index(label)
            for label in ("kernel name", "kernel")
            if label in normalised_header
        ),
        None,
    )
    launch_index = next(
        (
            normalised_header.index(label)
            for label in ("id", "launch id")
            if label in normalised_header
        ),
        None,
    )
    if launch_id is not None and launch_index is None:
        raise ValueError("the CSV has no ID / Launch ID column for --launch-id")

    parsed: dict[str, Metric] = {}
    for row in rows[header_index + 1 :]:
        if max(name_index, value_index) >= len(row):
            continue
        name = row[name_index].strip()
        raw_value = row[value_index].strip()
        if not name or not raw_value:
            continue
        kernel = (
            row[kernel_index].strip()
            if kernel_index is not None and kernel_index < len(row)
            else ""
        )
        if kernel_filter and kernel_filter not in kernel:
            continue
        row_launch_id = (
            row[launch_index].strip()
            if launch_index is not None and launch_index < len(row)
            else ""
        )
        if launch_id is not None and row_launch_id != launch_id:
            continue
        unit = (
            row[unit_index].strip()
            if unit_index is not None and unit_index < len(row)
            else ""
        )
        value, value_is_percent = _parse_number(raw_value)
        if value_is_percent and not unit:
            unit = "%"
        if name in parsed:
            raise ValueError(
                f"metric {name!r} appears more than once; use --kernel and "
                "--launch-id to select one launch"
            )
        parsed[name] = Metric(
            name=name,
            value=value,
            unit=unit,
            kernel=kernel,
            launch_id=row_launch_id,
        )

    if not parsed:
        filters = []
        if kernel_filter:
            filters.append(f"kernel {kernel_filter!r}")
        if launch_id is not None:
            filters.append(f"launch ID {launch_id!r}")
        suffix = f" matching {' and '.join(filters)}" if filters else ""
        raise ValueError(f"no metrics found{suffix}")
    return parsed


def compare_metrics(
    baseline: dict[str, Metric],
    candidate: dict[str, Metric],
    requested: Iterable[str] | None = None,
) -> list[Comparison]:
    names = list(requested) if requested else sorted(baseline.keys() & candidate.keys())
    if not names:
        raise ValueError("the reports have no common requested metrics")

    comparisons: list[Comparison] = []
    for name in names:
        if name not in baseline:
            raise ValueError(f"baseline is missing metric {name!r}")
        if name not in candidate:
            raise ValueError(f"candidate is missing metric {name!r}")
        before = baseline[name]
        after = candidate[name]
        if before.unit and after.unit and before.unit != after.unit:
            raise ValueError(
                f"metric {name!r} changed unit from {before.unit!r} to {after.unit!r}"
            )
        delta = after.value - before.value
        delta_percent = None if before.value == 0 else 100.0 * delta / before.value
        comparisons.append(
            Comparison(
                name=name,
                unit=before.unit or after.unit,
                baseline=before.value,
                candidate=after.value,
                delta=delta,
                delta_percent=delta_percent,
            )
        )
    return comparisons


def _format_number(value: float) -> str:
    if not math.isfinite(value):
        return str(value)
    return f"{value:.6g}"


def render_table(comparisons: Iterable[Comparison]) -> str:
    rows = [
        (
            item.name,
            _format_number(item.baseline),
            _format_number(item.candidate),
            _format_number(item.delta),
            "n/a"
            if item.delta_percent is None
            else f"{item.delta_percent:+.2f}%",
            item.unit,
        )
        for item in comparisons
    ]
    headers = ("Metric", "Baseline", "Candidate", "Delta", "Delta %", "Unit")
    widths = [
        max(len(headers[index]), *(len(row[index]) for row in rows))
        for index in range(len(headers))
    ]
    output = [
        "  ".join(headers[index].ljust(widths[index]) for index in range(len(headers))),
        "  ".join("-" * width for width in widths),
    ]
    output.extend(
        "  ".join(row[index].ljust(widths[index]) for index in range(len(headers)))
        for row in rows
    )
    return "\n".join(output)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Compare common metrics from two `ncu --csv --page raw` exports. "
            "A delta is evidence to interpret, not an automatic good/bad verdict."
        )
    )
    parser.add_argument("baseline", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument(
        "--kernel",
        help="kernel-name substring used to filter both reports",
    )
    parser.add_argument(
        "--launch-id",
        help="exact ID / Launch ID used to select one launch in both reports",
    )
    parser.add_argument(
        "--metric",
        action="append",
        default=None,
        help="exact metric name to include; repeat for multiple metrics",
    )
    parser.add_argument("--json", action="store_true", help="emit JSON")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        baseline = parse_ncu_csv(
            args.baseline.read_text(encoding="utf-8-sig"),
            args.kernel,
            args.launch_id,
        )
        candidate = parse_ncu_csv(
            args.candidate.read_text(encoding="utf-8-sig"),
            args.kernel,
            args.launch_id,
        )
        comparisons = compare_metrics(baseline, candidate, args.metric)
    except (OSError, UnicodeError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    if args.json:
        print(json.dumps([asdict(item) for item in comparisons], indent=2))
    else:
        print(render_table(comparisons))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
