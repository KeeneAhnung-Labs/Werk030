"""A crew call works once, for the crew it was signed for, while it is fresh (FNFR-34)."""
import asyncio
import time
import unittest
from unittest import mock

from fastapi import HTTPException

import auth
import main

SECRET = "s3cret"
SPEC = "factory.crew.spec"
TASK = {"description": "Prüfen"}


def _message(subject=SPEC, run_id="r1", task=None):
    task = task or TASK
    signature, timestamp = auth.sign_message(subject, run_id, task, SECRET)
    return {"run_id": run_id, "timestamp": timestamp, "signature": signature, "task": task}


class Auth(unittest.TestCase):
    def setUp(self):
        auth._seen.clear()

    def test_a_message_is_accepted_once(self):
        message = _message()
        self.assertTrue(auth.verify_message(SPEC, message, SECRET))
        self.assertFalse(auth.verify_message(SPEC, message, SECRET))
        self.assertTrue(auth.verify_message(SPEC, _message(run_id="r2"), SECRET))

    def test_only_for_the_crew_it_was_signed_for(self):
        self.assertFalse(auth.verify_message("factory.crew.launch", _message(), SECRET))

    def test_changed_stale_unsigned_or_odd_messages_are_refused_and_not_remembered(self):
        good = _message()
        for change in (
            {"task": {"description": "x"}}, {"run_id": "r9"}, {"signature": "sha256=ü"},
            {"signature": ""}, {"timestamp": good["timestamp"] - 1}, {"timestamp": "soon"},
        ):
            self.assertFalse(auth.verify_message(SPEC, good | change, SECRET), change)
        with mock.patch.object(auth.time, "time", return_value=time.time() + 301):
            self.assertFalse(auth.verify_message(SPEC, good, SECRET))
        self.assertEqual(auth._seen, {})

    def test_old_signatures_are_forgotten(self):
        self.assertTrue(auth.verify_message(SPEC, _message(), SECRET))
        with mock.patch.object(auth.time, "time", return_value=time.time() + 400):
            self.assertTrue(auth.verify_message(SPEC, _message(run_id="r2"), SECRET))
            self.assertEqual(len(auth._seen), 1)

    def test_the_endpoint_answers_401_to_an_unsigned_or_repeated_call(self):
        run = mock.Mock(return_value="draft")
        with mock.patch.multiple(main, _SECRET=SECRET, run_spec_crew=run):
            body = _message() | {"_subject": SPEC}
            self.assertEqual(asyncio.run(main.run_endpoint(dict(body)))["output"], "draft")
            for bad in (dict(body), {"run_id": "r1", "task": TASK, "_subject": SPEC}):
                with self.assertRaises(HTTPException) as refused:
                    asyncio.run(main.run_endpoint(bad))
                self.assertEqual(refused.exception.status_code, 401)
            unknown = _message("factory.crew.other") | {"_subject": "factory.crew.other"}
            self.assertIn("unknown subject", asyncio.run(main.run_endpoint(unknown))["error"])
        run.assert_called_once()
