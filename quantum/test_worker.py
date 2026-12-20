import os
import unittest
from unittest.mock import patch
from worker import problem, cut, optimize, circuit, Statevector, SHOTS, safe_hardware


class QuantumTests(unittest.TestCase):
    def test_four_nodes(self):
        weights, scores = problem([0, 0, 1, 1])
        self.assertEqual(scores.max(), 4)
        self.assertEqual(cut(list("abcd"), scores, [3])["ratio"], 1)
        state = Statevector.from_instruction(
            circuit(4, weights, *optimize(4, weights, scores))
        )
        state.seed(42)
        counts = state.sample_counts(SHOTS)
        self.assertEqual(sum(counts.values()), 1024)
        result = cut(list("abcd"), scores, [int(bits, 2) for bits in counts])
        self.assertLessEqual(result["ratio"], 1)
        self.assertEqual(sorted(sum(result["groups"], [])), list("abcd"))

    def test_unavailable_runtime(self):
        with patch("worker.hardware", side_effect=TimeoutError()):
            safe_hardware("test")
