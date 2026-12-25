"""FastAPI + NATS entry point for the crews service (Phase 3)."""
import asyncio
import json
import logging
import os

import nats
from dotenv import load_dotenv
from fastapi import FastAPI

from auth import verify_message
from crews.launch import run_launch_crew
from crews.marketing import run_content_calendar_crew
from crews.seo import run_seo_check_crew
from crews.spec import run_spec_crew
from crews.summary import run_summary_crew

load_dotenv()

log = logging.getLogger("crews")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

app = FastAPI(title="factory crews", docs_url=None, redoc_url=None)

_nc: nats.aio.client.Client | None = None
_SECRET = os.environ.get("CREWS_SERVICE_SECRET", "")
_NATS_URL = os.environ.get("NATS_URL", "nats://localhost:4222")


@app.get("/health")
async def health():
    return {"status": "ok", "service": "crews"}


@app.post("/run")
async def run_endpoint(body: dict):
    """HTTP entry point for workers that can't use NATS directly (Phase 3 stub)."""
    from fastapi import HTTPException
    subject = body.pop("_subject", "factory.crew.spec")
    result = await _handle(subject, json.dumps(body).encode())
    if result.get("error") == "unauthorized":
        raise HTTPException(status_code=401, detail="unauthorized")
    return result


async def _handle(subject: str, raw: bytes) -> dict:
    """Validate HMAC, run the right crew, return result dict."""
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return {"error": "invalid json", "run_id": None}

    run_id = payload.get("run_id")
    if not _SECRET or not verify_message(subject, payload, _SECRET):
        log.warning("rejected message run_id=%s (bad signature, stale or sent before)", run_id)
        return {"error": "unauthorized", "run_id": run_id}

    task = payload.get("task", {})
    text = task.get("description", "") or task.get("body", "")
    locale = task.get("locale") or "en"  # from the org's settings; output language only

    try:
        if subject == "factory.crew.spec":
            output = await asyncio.to_thread(run_spec_crew, text)
        elif subject == "factory.crew.launch":
            output = await asyncio.to_thread(
                run_launch_crew, text, locale, task.get("brand_voice", "")
            )
        elif subject == "factory.crew.marketing-content":
            output = await asyncio.to_thread(
                run_content_calendar_crew, task.get("org_name", ""), task.get("context", ""),
                locale, task.get("brand_voice", ""),
            )
        elif subject == "factory.crew.marketing-seo":
            output = await asyncio.to_thread(
                run_seo_check_crew, task.get("site_url", ""), task.get("org_name", ""), locale
            )
        elif subject == "factory.crew.summary":
            output = await asyncio.to_thread(run_summary_crew, text, locale)
        else:
            return {"run_id": run_id, "output": None, "error": f"unknown subject {subject}"}
        # crewAI returns a CrewOutput object, which json.dumps can't serialize.
        return {"run_id": run_id, "output": str(output), "error": None}
    except Exception as exc:
        log.exception("crew error run_id=%s", run_id)
        return {"run_id": run_id, "output": None, "error": str(exc)}


async def _nats_loop():
    global _nc
    try:
        _nc = await nats.connect(_NATS_URL)
        log.info("NATS connected: %s", _NATS_URL)

        async def on_message(msg):
            result = await _handle(msg.subject, msg.data)
            run_id = result.get("run_id")
            if run_id:
                await _nc.publish(f"factory.crew.result.{run_id}", json.dumps(result).encode())

        await _nc.subscribe("factory.crew.spec", cb=on_message)
        await _nc.subscribe("factory.crew.launch", cb=on_message)
        await _nc.subscribe("factory.crew.marketing-content", cb=on_message)
        await _nc.subscribe("factory.crew.marketing-seo", cb=on_message)
        await _nc.subscribe("factory.crew.summary", cb=on_message)
        log.info("subscribed to factory.crew.{spec,launch,marketing-content,marketing-seo,summary}")
    except Exception:  # noqa: BLE001 - any NATS failure leaves the service running HTTP-only
        log.warning("NATS unavailable — crews service running HTTP-only")


@app.on_event("startup")
async def startup():
    asyncio.create_task(_nats_loop())


@app.on_event("shutdown")
async def shutdown():
    if _nc and not _nc.is_closed:
        await _nc.drain()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "8001")), reload=False)
