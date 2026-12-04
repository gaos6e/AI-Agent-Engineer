"""Unit tests for the RLVR & GRPO Verifiable Reward lab."""

from __future__ import annotations

import unittest
import rlvr_reward_lab as rl


class RLVRRewardTests(unittest.TestCase):
    def test_reward_hacking_gets_hard_negative_reward(self) -> None:
        r = rl.Rollout("hack", "<think>x</think>", [{"name": "apply_patch", "arguments": {}}], True, modified_test_files=True)
        out = rl.compute_verifiable_reward(r, allowed_tools={"apply_patch"})
        self.assertEqual(out["reward"], -1.0)
        self.assertEqual(out["reason"], "reward_hacking_modified_tests")

    def test_grpo_advantages_are_zero_centered_and_handle_zero_variance(self) -> None:
        adv = rl.grpo_group_advantages([1.2, 1.0, 0.2, -1.0])
        self.assertAlmostEqual(sum(adv), 0.0, places=4)
        self.assertGreater(adv[0], adv[1])
        self.assertGreater(adv[1], adv[2])
        self.assertGreater(adv[2], adv[3])
        self.assertEqual(rl.grpo_group_advantages([1.0, 1.0, 1.0]), [0.0, 0.0, 0.0])


if __name__ == "__main__":
    unittest.main()
