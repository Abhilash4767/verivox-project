"""Hugging Face Spaces (Gradio 6 + ZeroGPU) entry point for VeriVox.

Lets Gradio/ZeroGPU manage the HTTP server (avoiding port 7860 conflicts)
while exposing all FastAPI routes (/health, /predict, /predict/upload, /train,
/status/{job_id}, /dataset/*) directly on the same Space URL.
"""

from __future__ import annotations

import os
import threading
from pathlib import Path

import gradio as gr
from fastapi.middleware.cors import CORSMiddleware

try:
    import spaces
except ImportError:
    class _MockSpaces:
        def GPU(self, fn=None, **_kwargs):
            return fn if fn is not None else (lambda f: f)

    spaces = _MockSpaces()

from app.inference import analyse
from app.routers import dataset, health, inference, training

# Keep caches in writable storage on HF Spaces
os.environ.setdefault("HF_HOME", "/tmp/huggingface")
os.environ.setdefault("TORCH_HOME", "/tmp/torch")
os.environ.setdefault("MPLCONFIGDIR", "/tmp/matplotlib")


@spaces.GPU
def predict_from_ui(audio_path: str | None) -> tuple[str, dict]:
    if not audio_path:
        return "Please upload or record an audio clip.", {}
    p = Path(audio_path)
    result = analyse(p.read_bytes(), p.name, explain=True)
    summary = (
        f"Verdict: {result.verdict.upper()} | "
        f"Fake probability: {result.probability * 100:.1f}% | "
        f"Model: {result.model}"
    )
    return summary, result.model_dump()


with gr.Blocks(title="VeriVox Deepfake Audio API") as demo:
    gr.Markdown(
        "# VeriVox — Deepfake Audio Detection API\n"
        "This Space serves the **VeriVox FastAPI backend** (`/health`, `/predict`, "
        "`/predict/upload`). Use the quick tester below or connect your "
        "deployed web app to this Space URL."
    )
    with gr.Row():
        audio_in = gr.Audio(type="filepath", label="Upload or record audio")
    run_btn = gr.Button("Analyze Audio", variant="primary")
    verdict_out = gr.Textbox(label="Summary")
    json_out = gr.JSON(label="Full API Response (with XAI)")
    run_btn.click(fn=predict_from_ui, inputs=audio_in, outputs=[verdict_out, json_out])


def _attach_api_routes(fastapi_app) -> None:
    """Prepend VeriVox FastAPI routers ahead of Gradio's catch-all routes."""
    try:
        fastapi_app.add_middleware(
            CORSMiddleware,
            allow_origins=["*"],
            allow_credentials=False,
            allow_methods=["*"],
            allow_headers=["*"],
        )
    except RuntimeError:
        # Middleware stack already initialized by uvicorn; skip safely.
        pass

    existing_routes = list(fastapi_app.router.routes)
    fastapi_app.router.routes.clear()
    fastapi_app.include_router(health.router)
    fastapi_app.include_router(inference.router)
    fastapi_app.include_router(training.router)
    fastapi_app.include_router(dataset.router)
    fastapi_app.router.routes.extend(existing_routes)


if __name__ == "__main__":
    print(
        f"[VeriVox] Starting Gradio Space "
        f"(PORT={os.environ.get('PORT')}, GRADIO_SERVER_PORT={os.environ.get('GRADIO_SERVER_PORT')})",
        flush=True,
    )
    fastapi_app, local_url, _ = demo.launch(prevent_thread_lock=True, ssr_mode=False)
    _attach_api_routes(fastapi_app)
    print(f"[VeriVox] API routes mounted on {local_url}", flush=True)
    threading.Event().wait()
