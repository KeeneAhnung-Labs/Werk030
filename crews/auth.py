"""HMAC-SHA256 service-to-service auth (FNFR-34, ADR-0017 signedProxyHeaders)."""
import hashlib
import hmac
import json
import time


def _canonical(task: dict) -> str:
    # ensure_ascii=False: the same bytes as JSON.stringify in console/workers/crew.ts
    return json.dumps(task, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def sign_message(run_id: str, task: dict, secret: str) -> tuple[str, int]:
    """Return (signature, timestamp) for outbound messages."""
    ts = int(time.time())
    msg = f"{ts}:{run_id}:{_canonical(task)}".encode()
    sig = hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    return f"sha256={sig}", ts


def verify_message(payload: dict, secret: str) -> bool:
    """True if signature is valid and timestamp is fresh (< 300 s)."""
    try:
        ts = int(payload["timestamp"])
        run_id = str(payload["run_id"])
        task = payload["task"]
        claimed = str(payload["signature"])
    except (KeyError, TypeError, ValueError):
        return False

    if abs(time.time() - ts) > 300:
        return False

    msg = f"{ts}:{run_id}:{_canonical(task)}".encode()
    expected = "sha256=" + hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, claimed)
