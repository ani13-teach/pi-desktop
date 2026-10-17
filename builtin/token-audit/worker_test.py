import csv
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import worker


SCRIPT = Path(__file__).with_name("worker.py")
VOCAB_URL = "https://openaipublic.blob.core.windows.net/encodings/o200k_base.tiktoken"


def block(text, identifier="b1", category="prompt", visibility="text", **metadata):
    return dict(id=identifier, category=category, source="test", path="/input", text=text,
                visibility=visibility, **metadata)


def payload(blocks):
    return dict(version=1, audit_id="audit-1", session_id="session-1",
                model={"id": "test-model", "provider": "test-provider"},
                encoding="o200k_base", capture_stage=worker.CAPTURE_STAGE,
                blocks=blocks, excluded={"images": {"count": 1, "reason": "non_text"}})


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


class AuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.encoding = worker.load_encoding("o200k_base")

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name) / "audit"

    def run_audit(self, blocks):
        data = payload(blocks)
        result = worker.audit(data, self.directory)
        summary = json.loads((self.directory / "summary.json").read_text(encoding="utf-8"))
        rows = read_csv(self.directory / "tokens.csv")
        return result, summary, rows

    def test_chinese_utf8_byte_reconstruction(self):
        text = "中文逐字节审计，𠮷🙂🚀，换行\n第二行。<|endoftext|>"
        result, summary, rows = self.run_audit([block(text)])
        encoded = self.encoding.encode(text, disallowed_special=())
        self.assertEqual(result["local_field_tokens"], len(encoded))
        self.assertEqual(summary["blocks"][0]["utf8_bytes"], len(text.encode("utf-8")))
        self.assertEqual(b"".join(bytes.fromhex(row["bytes_hex"]) for row in rows), text.encode("utf-8"))
        offset = 0
        found_split = False
        for index, row in enumerate(rows):
            token_bytes = self.encoding.decode_single_token_bytes(encoded[index])
            self.assertEqual(int(row["index"]), index)
            self.assertEqual(int(row["byte_start"]), offset)
            offset += len(token_bytes)
            self.assertEqual(int(row["byte_end"]), offset)
            self.assertEqual(int(row["token_id"]), encoded[index])
            self.assertEqual(row["text"], worker.csv_cell(token_bytes.decode("utf-8", errors="replace")))
            found_split |= "\ufffd" in row["text"]
        self.assertTrue(found_split)
        self.assertEqual(summary["encoding_match"], "unverified")
        self.assertEqual(summary["count_basis"], "independent_payload_fields")
        self.assertEqual(summary["capture_stage"], worker.CAPTURE_STAGE)

    def test_count_only_never_serializes_recoverable_tokens(self):
        text = "隐藏的完整原文 sk-proj-NeverExpose987654321"
        result, summary, rows = self.run_audit([block(text, visibility="count_only")])
        expected = len(self.encoding.encode(text, disallowed_special=()))
        self.assertEqual(result["count_only_tokens"], expected)
        self.assertEqual(summary["local_field_tokens"], expected)
        self.assertEqual(result["redacted_tokens"], 0)
        for row in rows:
            self.assertEqual(row["status"], "count_only")
            self.assertTrue(all(row[key] == "" for key in ("token_id", "bytes_hex", "text")))
        for path in self.directory.iterdir():
            content = path.read_text(encoding="utf-8-sig")
            self.assertNotIn("NeverExpose", content)
            self.assertNotIn("隐藏的完整原文", content)
        self.assertEqual({path.name for path in self.directory.iterdir()}, {"summary.json", "blocks.csv", "tokens.csv"})

    def test_secret_patterns_and_unicode_byte_overlap(self):
        secrets = [
            ("中文前缀🙂sk-ABC123_def456", "sk-ABC123_def456"),
            ("𠮷sk-proj-ProjectSecret321", "sk-proj-ProjectSecret321"),
            ("中文Authorization: Bearer HeaderToken987+/=", "HeaderToken987+/="),
            ("中文API_KEY=ApiSecret123", "ApiSecret123"),
            ("🙂password='two words 密码'", "two words 密码"),
            ("中文access_token=AccessSecret456", "AccessSecret456"),
            ('中文{"api_key": "JsonSecret987"}', "JsonSecret987"),
            ('中文{"password": "Escaped\\\\\\"Secret123"}', 'Escaped\\\\\\"Secret123'),
            ("https://test.invalid/?token=QuerySecret123&safe=1", "QuerySecret123"),
            ("https://test.invalid/?safe=1&key=KeySecret456#anchor", "KeySecret456"),
        ]
        for index, (text, secret) in enumerate(secrets):
            with self.subTest(index=index):
                directory = self.directory / str(index)
                result = worker.audit(payload([block(text)]), directory)
                rows = read_csv(directory / "tokens.csv")
                start = len(text[:text.index(secret)].encode("utf-8"))
                end = start + len(secret.encode("utf-8"))
                overlapping = [row for row in rows if int(row["byte_start"]) < end and int(row["byte_end"]) > start]
                self.assertTrue(overlapping)
                for row in overlapping:
                    self.assertEqual(row["status"], "redacted")
                    self.assertEqual([row[key] for key in ("token_id", "bytes_hex", "text")], ["", "", ""])
                self.assertEqual(result["local_field_tokens"], len(self.encoding.encode(text, disallowed_special=())))
                self.assertEqual(result["redacted_tokens"], sum(row["status"] == "redacted" for row in rows))
                self.assertGreater(result["redacted_tokens"], 0)
                for path in directory.iterdir():
                    self.assertNotIn(secret, path.read_text(encoding="utf-8-sig"))

    def test_empty_blocks_and_empty_payload(self):
        result, summary, rows = self.run_audit([block("")])
        self.assertEqual(result["local_field_tokens"], 0)
        self.assertEqual(summary["blocks"][0]["local_field_tokens"], 0)
        self.assertEqual(rows, [])
        empty = self.directory / "empty"
        worker.audit(payload([]), empty)
        data = json.loads((empty / "summary.json").read_text(encoding="utf-8"))
        self.assertEqual(data["blocks"], [])
        self.assertEqual(data["categories"], {})
        self.assertEqual(read_csv(empty / "tokens.csv"), [])

    def test_independent_field_counts_and_category_totals(self):
        blocks = [block("hello", "a"), block(" world", "b"),
                  block("secret material", "c", "history", "count_only"),
                  block("API_KEY=RedactMe123", "d", "history")]
        result, summary, rows = self.run_audit(blocks)
        expected = [len(self.encoding.encode(item["text"], disallowed_special=())) for item in blocks]
        self.assertEqual(result["local_field_tokens"], sum(expected))
        self.assertEqual([item["local_field_tokens"] for item in summary["blocks"]], expected)
        self.assertEqual(summary["categories"]["prompt"]["local_field_tokens"], sum(expected[:2]))
        self.assertEqual(summary["categories"]["history"]["local_field_tokens"], sum(expected[2:]))
        self.assertEqual(summary["categories"]["history"]["count_only_tokens"], expected[2])
        self.assertEqual(summary["categories"]["history"]["blocks"], 2)
        self.assertEqual(summary["excluded"], payload([])["excluded"])
        self.assertEqual(len(rows), sum(expected))
        self.assertTrue(all("text" not in item for item in summary["blocks"]))

    def test_csv_formula_injection_and_bom(self):
        item = block("=1 +2 -3 @word\n\t", "=1+1", "+category")
        item.update(source=" \t@source", path="-path")
        _, _, rows = self.run_audit([item])
        for name in ("blocks.csv", "tokens.csv"):
            self.assertTrue((self.directory / name).read_bytes().startswith(b"\xef\xbb\xbf"))
            records = read_csv(self.directory / name)
            self.assertTrue(records)
            for record in records:
                for value in record.values():
                    stripped = value.lstrip()
                    self.assertFalse(stripped and stripped[0] in "=+-@")
                    self.assertFalse(value.startswith(("\t", "\r", "\n")))
        self.assertEqual(rows[0]["source"], "' \t@source")
        for value in ("=formula", "+cmd", "-cmd", "@cmd", "  =formula", "\ttext", "\rtext", "\ntext"):
            self.assertEqual(worker.csv_cell(value), "'" + value)

    def test_cli_check_and_protocol(self):
        checked = subprocess.run([sys.executable, "-B", str(SCRIPT), "--check"], capture_output=True)
        self.assertEqual(checked.returncode, 0, checked.stderr.decode())
        self.assertEqual(set(json.loads(checked.stdout)), {"version", "encoding"})
        self.assertEqual(checked.stderr, b"")
        completed = subprocess.run([sys.executable, "-B", str(SCRIPT), "--output", str(self.directory)],
                                   input=json.dumps(payload([block("中文CLI🙂")]), ensure_ascii=False).encode("utf-8"),
                                   capture_output=True)
        self.assertEqual(completed.returncode, 0, completed.stderr.decode())
        self.assertEqual(completed.stderr, b"")
        result = json.loads(completed.stdout)
        self.assertEqual(set(result), {"output_dir", "local_field_tokens", "redacted_tokens", "count_only_tokens"})
        self.assertEqual(Path(result["output_dir"]), self.directory.resolve())
        if os.name != "nt":
            self.assertEqual(self.directory.stat().st_mode & 0o777, 0o700)
            for path in self.directory.iterdir():
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def test_summary_is_atomic_on_write_failure(self):
        self.run_audit([block("original")])
        before = (self.directory / "summary.json").read_bytes()
        with mock.patch.object(worker.json, "dump", side_effect=OSError("simulated write failure")):
            with self.assertRaises(OSError):
                worker.audit(payload([block("replacement")]), self.directory)
        self.assertEqual((self.directory / "summary.json").read_bytes(), before)
        self.assertEqual({path.name for path in self.directory.iterdir()}, {"summary.json", "blocks.csv", "tokens.csv"})

    def test_cli_invalid_payload_does_not_echo_secret_or_traceback(self):
        secret = "OriginalSecretDoNotEcho123"
        completed = subprocess.run([sys.executable, "-B", str(SCRIPT), "--output", str(self.directory)],
                                   input=("{invalid " + secret).encode(), capture_output=True)
        self.assertEqual(completed.returncode, 1)
        self.assertEqual(completed.stdout, b"")
        self.assertEqual(json.loads(completed.stderr), {"error": "invalid_payload"})
        self.assertFalse(self.directory.exists())


class OfflineTests(unittest.TestCase):
    def test_unknown_encoding_never_calls_network(self):
        with mock.patch.object(socket, "socket") as connect:
            with self.assertRaisesRegex(worker.AuditError, "unsupported_encoding"):
                worker.load_encoding("not-an-encoding")
            connect.assert_not_called()

    def test_missing_cache_never_calls_network_or_writes_cache(self):
        with tempfile.TemporaryDirectory() as cache:
            with mock.patch.dict(os.environ, {"TIKTOKEN_CACHE_DIR": cache}):
                with mock.patch.object(socket, "socket") as connect:
                    with self.assertRaisesRegex(worker.AuditError, "offline_encoding_unavailable"):
                        worker.load_encoding("o200k_base")
                    connect.assert_not_called()
            self.assertEqual(list(Path(cache).iterdir()), [])
            env = dict(os.environ, TIKTOKEN_CACHE_DIR=cache)
            completed = subprocess.run([sys.executable, "-B", str(SCRIPT), "--check"], env=env, capture_output=True)
            self.assertEqual(completed.returncode, 1)
            self.assertEqual(completed.stdout, b"")
            self.assertEqual(json.loads(completed.stderr), {"error": "offline_encoding_unavailable"})
            self.assertEqual(list(Path(cache).iterdir()), [])

    def test_corrupt_cache_is_not_changed(self):
        with tempfile.TemporaryDirectory() as cache:
            cached = Path(cache) / hashlib.sha1(VOCAB_URL.encode()).hexdigest()
            cached.write_bytes(b"invalid cached data")
            with mock.patch.dict(os.environ, {"TIKTOKEN_CACHE_DIR": cache}):
                with mock.patch.object(socket, "socket") as connect:
                    with self.assertRaisesRegex(worker.AuditError, "offline_encoding_unavailable"):
                        worker.load_encoding("o200k_base")
                    connect.assert_not_called()
            self.assertEqual(cached.read_bytes(), b"invalid cached data")

    def test_fetch_guard_and_disabled_cache(self):
        with self.assertRaisesRegex(worker.AuditError, "offline_encoding_unavailable"):
            worker._deny_fetch("https://example.invalid/secret")
        with mock.patch.dict(os.environ, {"TIKTOKEN_CACHE_DIR": ""}):
            with mock.patch.object(socket, "socket") as connect:
                with self.assertRaisesRegex(worker.AuditError, "offline_encoding_unavailable"):
                    worker.load_encoding("o200k_base")
                connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
