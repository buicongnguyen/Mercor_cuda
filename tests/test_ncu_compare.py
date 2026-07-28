from __future__ import annotations

import unittest

from tools.ncu_compare import compare_metrics, parse_ncu_csv, render_table


REPORT_A = """==PROF== Connected to process 123
"ID","Kernel Name","Metric Name","Metric Unit","Metric Value"
"1","reduce_sum","gpu__time_duration.sum","us","125.0"
"1","reduce_sum","sm__throughput.avg.pct_of_peak_sustained_elapsed","%","40.0"
"1","other","gpu__time_duration.sum","us","999"
"""

REPORT_B = """"ID","Kernel Name","Metric Name","Metric Unit","Metric Value"
"1","reduce_sum","gpu__time_duration.sum","us","100.0"
"1","reduce_sum","sm__throughput.avg.pct_of_peak_sustained_elapsed","%","52.0"
"""

REPEATED_LAUNCHES = """"ID","Kernel Name","Metric Name","Metric Unit","Metric Value"
"7","reduce_sum","gpu__time_duration.sum","us","125.0"
"8","reduce_sum","gpu__time_duration.sum","us","100.0"
"""


class ParseNcuCsvTests(unittest.TestCase):
    def test_finds_header_after_profiler_preamble_and_filters_kernel(self) -> None:
        metrics = parse_ncu_csv(REPORT_A, "reduce_sum")
        self.assertEqual(metrics["gpu__time_duration.sum"].value, 125.0)
        self.assertEqual(metrics["gpu__time_duration.sum"].unit, "us")
        self.assertEqual(len(metrics), 2)

    def test_rejects_duplicate_unfiltered_launches(self) -> None:
        with self.assertRaisesRegex(ValueError, "appears more than once"):
            parse_ncu_csv(REPORT_A)

    def test_selects_repeated_kernel_by_launch_id(self) -> None:
        metrics = parse_ncu_csv(REPEATED_LAUNCHES, "reduce_sum", "8")
        metric = metrics["gpu__time_duration.sum"]
        self.assertEqual(metric.value, 100.0)
        self.assertEqual(metric.launch_id, "8")

    def test_launch_id_requires_an_id_column(self) -> None:
        report = '"Metric Name","Metric Value"\n"occupancy","61.5%"\n'
        with self.assertRaisesRegex(ValueError, "no ID / Launch ID"):
            parse_ncu_csv(report, launch_id="1")

    def test_parses_percent_in_value_when_unit_is_absent(self) -> None:
        report = '"Metric Name","Metric Value"\n"occupancy","61.5%"\n'
        metrics = parse_ncu_csv(report)
        self.assertEqual(metrics["occupancy"].value, 61.5)
        self.assertEqual(metrics["occupancy"].unit, "%")


class CompareNcuCsvTests(unittest.TestCase):
    def test_computes_signed_change_without_claiming_direction_is_good(self) -> None:
        before = parse_ncu_csv(REPORT_A, "reduce_sum")
        after = parse_ncu_csv(REPORT_B, "reduce_sum")
        comparisons = compare_metrics(
            before, after, ["gpu__time_duration.sum"]
        )
        result = comparisons[0]
        self.assertEqual(result.delta, -25.0)
        self.assertEqual(result.delta_percent, -20.0)

    def test_table_contains_both_values_and_unit(self) -> None:
        before = parse_ncu_csv(REPORT_A, "reduce_sum")
        after = parse_ncu_csv(REPORT_B, "reduce_sum")
        table = render_table(compare_metrics(before, after))
        self.assertIn("gpu__time_duration.sum", table)
        self.assertIn("125", table)
        self.assertIn("100", table)
        self.assertIn("us", table)


if __name__ == "__main__":
    unittest.main()
