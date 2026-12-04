"""Behavioral regression checks for the learning experiments."""

import unittest

from offline_lab import offline_run
from skill_lab import run_skill_lab


class LearningContracts(unittest.TestCase):
    def test_all_scenarios(self):
        results = offline_run('all')
        self.assertEqual(len(results), 7)
        by_name = {item['scenario']: item for item in results}
        self.assertEqual(by_name['tool']['transcript'][-2]['tool_call_id'], 'call-1')
        self.assertTrue(by_name['cancel']['provider_cleaned'])
        self.assertEqual(by_name['session']['stored_roles'], ['user', 'assistant', 'user', 'assistant'])

    def test_skill_reaches_real_loop_context(self):
        self.assertTrue(run_skill_lab()['real_loop_request_contains_body'])


if __name__ == '__main__':
    unittest.main()
