"""Offline, field-by-field token accounting for the extension capture protocol."""

import argparse
import contextlib
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile


ENCODING = "o200k_base"
CAPTURE_STAGE = "extension_before_provider_request"
TOKEN_COLUMNS = ["index", "block_id", "category", "source", "path", "token_id",
                 "byte_start", "byte_end", "bytes_hex", "text", "status"]
BLOCK_COLUMNS = ["id", "category", "source", "path", "visibility", "utf8_bytes",
                 "local_field_tokens", "redacted_tokens", "count_only_tokens"]
SECRET_PATTERNS = (
    re.compile(r"sk-(?:proj-)?[A-Za-z0-9_-]+", re.IGNORECASE),
    re.compile(r"(?<![A-Za-z0-9_])Bearer\s+[^\s\"'<>,;]+", re.IGNORECASE),
    re.compile(r'''(?<![A-Za-z0-9_])(?:api[-_]?key|password|passwd|pwd|access[-_]?token|refresh[-_]?token|client[-_]?secret)["']?\s*[:=]\s*(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;&<>"'`]+)''', re.IGNORECASE),
    re.compile(r'''[?&](?:token|key|api[-_]?key|access[-_]?token|secret|password)=[^\s&#"'<>]*''', re.IGNORECASE),
)


class AuditError(Exception):
    """An error with a fixed, non-payload diagnostic code."""


def _deny_fetch(_path):
    raise AuditError("offline_encoding_unavailable")


def _cached_only(blobpath, expected_hash=None):
    if "TIKTOKEN_CACHE_DIR" in os.environ:
        cache_dir = os.environ["TIKTOKEN_CACHE_DIR"]
    elif "DATA_GYM_CACHE_DIR" in os.environ:
        cache_dir = os.environ["DATA_GYM_CACHE_DIR"]
    else:
        cache_dir = os.path.join(tempfile.gettempdir(), "data-gym-cache")
    if not cache_dir:
        return _deny_fetch(blobpath)
    path = Path(cache_dir) / hashlib.sha1(blobpath.encode()).hexdigest()
    try:
        data = path.read_bytes()
    except OSError:
        return _deny_fetch(blobpath)
    if expected_hash and hashlib.sha256(data).hexdigest() != expected_hash:
        # Unlike tiktoken's default loader, leave a corrupt cache untouched.
        raise AuditError("offline_encoding_unavailable")
    return data


def load_encoding(name):
    if name != ENCODING:
        raise AuditError("unsupported_encoding")
    try:
        import tiktoken
        import tiktoken.load
        from tiktoken_ext.openai_public import o200k_base
        original_fetch = tiktoken.load.read_file
        original_cached = tiktoken.load.read_file_cached
        tiktoken.load.read_file = _deny_fetch
        tiktoken.load.read_file_cached = _cached_only
        try:
            # Construct afresh so an in-memory registry cannot hide a missing cache.
            return tiktoken.Encoding(**o200k_base())
        finally:
            tiktoken.load.read_file = original_fetch
            tiktoken.load.read_file_cached = original_cached
    except AuditError:
        raise
    except Exception:
        raise AuditError("offline_encoding_unavailable") from None


def validate_payload(payload):
    if not isinstance(payload, dict) or type(payload.get("version")) is not int or payload["version"] != 1:
        raise AuditError("invalid_payload")
    for name in ("audit_id", "session_id", "encoding", "capture_stage"):
        if not isinstance(payload.get(name), str):
            raise AuditError("invalid_payload")
    if payload["capture_stage"] != CAPTURE_STAGE:
        raise AuditError("invalid_payload")
    model = payload.get("model")
    if not isinstance(model, dict) or any(not isinstance(model.get(k), str) for k in ("id", "provider")):
        raise AuditError("invalid_payload")
    if not isinstance(payload.get("excluded"), dict) or not isinstance(payload.get("blocks"), list):
        raise AuditError("invalid_payload")
    seen = set()
    for block in payload["blocks"]:
        if not isinstance(block, dict):
            raise AuditError("invalid_payload")
        if any(not isinstance(block.get(k), str) for k in ("id", "category", "source", "text")):
            raise AuditError("invalid_payload")
        if block.get("path") is not None and not isinstance(block["path"], str):
            raise AuditError("invalid_payload")
        if block.get("visibility") not in ("text", "count_only") or block["id"] in seen:
            raise AuditError("invalid_payload")
        seen.add(block["id"])
        try:
            block["text"].encode("utf-8")
        except UnicodeError:
            raise AuditError("invalid_payload") from None


def sensitive_ranges(text):
    matches = sorted((m.start(), m.end()) for pattern in SECRET_PATTERNS for m in pattern.finditer(text))
    if not matches:
        return []
    offsets = [0]
    for char in text:
        offsets.append(offsets[-1] + len(char.encode("utf-8")))
    merged = []
    for start, end in matches:
        start, end = offsets[start], offsets[end]
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def csv_cell(value):
    if value is None:
        return ""
    if isinstance(value, str):
        stripped = value.lstrip()
        if (stripped and stripped[0] in "=+-@") or value.startswith(("\t", "\r", "\n")):
            return "'" + value
    return value


def write_row(writer, values):
    writer.writerow([csv_cell(value) for value in values])


def _chmod(path, mode):
    try:
        os.chmod(path, mode)
    except OSError:
        if os.name != "nt":
            raise


@contextlib.contextmanager
def atomic_file(directory, name, encoding):
    descriptor, temporary = tempfile.mkstemp(prefix="." + name + ".", suffix=".tmp", dir=directory)
    try:
        _chmod(temporary, 0o600)
        with os.fdopen(descriptor, "w", encoding=encoding, newline="") as stream:
            descriptor = None
            yield stream
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, directory / name)
    finally:
        if descriptor is not None:
            os.close(descriptor)
        try:
            os.unlink(temporary)
        except FileNotFoundError:
            pass


def audit(payload, output_dir):
    validate_payload(payload)
    encoding = load_encoding(payload["encoding"])
    directory = Path(output_dir).resolve()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    _chmod(directory, 0o700)
    summary = {
        "version": 1,
        "audit_id": payload["audit_id"],
        "session_id": payload["session_id"],
        "model": {key: payload["model"][key] for key in ("id", "provider")},
        "capture_stage": payload["capture_stage"],
        "encoding": payload["encoding"],
        "encoding_match": "unverified",
        "count_basis": "independent_payload_fields",
        "excluded": payload["excluded"],
        "local_field_tokens": 0,
        "redacted_tokens": 0,
        "count_only_tokens": 0,
        "blocks": [],
        "categories": {},
    }
    with atomic_file(directory, "tokens.csv", "utf-8-sig") as stream:
        writer = csv.writer(stream)
        write_row(writer, TOKEN_COLUMNS)
        index = 0
        for block in payload["blocks"]:
            ids = encoding.encode(block["text"], disallowed_special=())
            ranges = sensitive_ranges(block["text"]) if block["visibility"] == "text" else []
            metadata = {key: block.get(key) for key in ("id", "category", "source", "path", "visibility")}
            metadata.update(utf8_bytes=len(block["text"].encode("utf-8")), local_field_tokens=len(ids),
                            redacted_tokens=0, count_only_tokens=0)
            byte_start = 0
            range_index = 0
            for token_id in ids:
                token_bytes = encoding.decode_single_token_bytes(token_id)
                byte_end = byte_start + len(token_bytes)
                while range_index < len(ranges) and ranges[range_index][1] <= byte_start:
                    range_index += 1
                overlaps = range_index < len(ranges) and ranges[range_index][0] < byte_end
                status = "count_only" if block["visibility"] == "count_only" else "redacted" if overlaps else "text"
                if status == "text":
                    token_values = (token_id, token_bytes.hex(), token_bytes.decode("utf-8", errors="replace"))
                else:
                    token_values = ("", "", "")
                    metadata[status + "_tokens"] += 1
                write_row(writer, [index, block["id"], block["category"], block["source"], block.get("path"),
                                   token_values[0], byte_start, byte_end, token_values[1], token_values[2], status])
                index += 1
                byte_start = byte_end
            summary["blocks"].append(metadata)
            category = summary["categories"].setdefault(block["category"], {
                "blocks": 0, "local_field_tokens": 0, "redacted_tokens": 0, "count_only_tokens": 0})
            category["blocks"] += 1
            for key in ("local_field_tokens", "redacted_tokens", "count_only_tokens"):
                summary[key] += metadata[key]
                category[key] += metadata[key]
    with atomic_file(directory, "blocks.csv", "utf-8-sig") as stream:
        writer = csv.writer(stream)
        write_row(writer, BLOCK_COLUMNS)
        for block in summary["blocks"]:
            write_row(writer, [block[key] for key in BLOCK_COLUMNS])
    with atomic_file(directory, "summary.json", "utf-8") as stream:
        json.dump(summary, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")
    return {"output_dir": str(directory), **{key: summary[key] for key in (
        "local_field_tokens", "redacted_tokens", "count_only_tokens")}}


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--output")
    args = parser.parse_args(argv)
    try:
        if args.check:
            load_encoding(ENCODING)
            import tiktoken
            result = {"version": tiktoken.__version__, "encoding": ENCODING}
        elif args.output:
            # Node sends UTF-8 regardless of the Windows console code page.
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))
            result = audit(payload, args.output)
        else:
            raise AuditError("output_required")
        sys.stdout.write(json.dumps(result, ensure_ascii=True) + "\n")
        return 0
    except AuditError as error:
        sys.stderr.write(json.dumps({"error": str(error)}) + "\n")
    except (ValueError, UnicodeError, TypeError, KeyError):
        sys.stderr.write('{"error":"invalid_payload"}\n')
    except OSError:
        sys.stderr.write('{"error":"output_io_error"}\n')
    except Exception:
        sys.stderr.write('{"error":"audit_failed"}\n')
    return 1


if __name__ == "__main__":
    sys.exit(main())
