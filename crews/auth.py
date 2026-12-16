"""HMAC-SHA256 service-to-service auth (FNFR-34, ADR-0017 signedProxyHeaders)."""
import hashlib
import hmac
import json
import time

WINDOW_SECONDS = 300

# Signatures already accepted, with the time each stops being valid.
# shortcut: one process's memory, so a restart forgets up to 300 s;
# use a shared store before running several copies
_seen: dict[str, int] = {}


def _canonical(task: dict) -> str:
    # ensure_ascii=False: the same bytes as JSON.stringify in console/workers/crew.ts
    return json.dumps(task, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def sign_message(subject: str, run_id: str, task: dict, secret: str) -> tuple[str, int]:
    """Return (signature, timestamp) for outbound messages."""
    ts = int(time.time())
    msg = f"{ts}:{run_id}:{subject}:{_canonical(task)}".encode()
    sig = hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    return f"sha256={sig}", ts


def verify_message(subject: str, payload: dict, secret: str) -> bool:
    """True once per message: signed for this subject, fresh (< 300 s), not accepted before."""
    try:
        ts = int(payload["timestamp"])
        run_id = str(payload["run_id"])
        task = payload["task"]
        claimed = str(payload["signature"])
    except (KeyError, TypeError, ValueError):
        return False

    now = time.time()
    if abs(now - ts) > WINDOW_SECONDS:
        return False

    msg = f"{ts}:{run_id}:{subject}:{_canonical(task)}".encode()
    expected = "sha256=" + hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    # bytes: compare_digest raises on a str that is not ASCII, and `claimed` comes from outside
    if not hmac.compare_digest(expected.encode(), claimed.encode(errors="replace")):
        return False

    for old in [sig for sig, until in _seen.items() if until < now]:
        del _seen[old]
    if expected in _seen:
        return False
    _seen[expected] = ts + WINDOW_SECONDS
    return True
