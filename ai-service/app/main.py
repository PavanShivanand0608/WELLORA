from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from starlette.concurrency import run_in_threadpool

from .inference import (
    InferenceEngine,
    InvalidImageError,
    UnsupportedImageError,
    load_inference_engine,
)


DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024
CHUNK_SIZE = 1024 * 1024
ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "application/octet-stream"}


def get_max_upload_bytes() -> int:
    raw_value = os.getenv("PNWMS_MAX_UPLOAD_BYTES", str(DEFAULT_MAX_UPLOAD_BYTES))
    try:
        value = int(raw_value)
    except ValueError as error:
        raise RuntimeError("PNWMS_MAX_UPLOAD_BYTES must be a positive integer.") from error
    if value < 1:
        raise RuntimeError("PNWMS_MAX_UPLOAD_BYTES must be a positive integer.")
    return value


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    get_max_upload_bytes()
    app.state.inference_engine = load_inference_engine()
    try:
        yield
    finally:
        app.state.inference_engine = None


app = FastAPI(
    title="PNWMS Food Classification Service",
    version="1.0.0",
    description="Food image classification only; this service does not estimate nutrition.",
    lifespan=lifespan,
)


async def read_upload_limited(upload: UploadFile, max_bytes: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(min(CHUNK_SIZE, max_bytes - total + 1))
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail=f"Image exceeds the configured upload limit ({max_bytes} bytes).")
        chunks.append(chunk)
    if total == 0:
        raise HTTPException(status_code=400, detail="Choose an image file to analyze.")
    return b"".join(chunks)


@app.get("/health")
async def health(request: Request) -> dict[str, object]:
    engine: InferenceEngine | None = getattr(request.app.state, "inference_engine", None)
    ready = engine is not None
    return {
        "status": "ready" if ready else "not_ready",
        "model_ready": ready,
        "model": "EfficientNet-B0",
        "num_classes": len(engine.class_names) if engine else None,
        "device": str(engine.device) if engine else None,
    }


@app.post("/predict")
async def predict(request: Request, file: UploadFile = File(...)) -> dict[str, object]:
    engine: InferenceEngine | None = getattr(request.app.state, "inference_engine", None)
    if engine is None:
        raise HTTPException(status_code=503, detail="Food classifier is not ready.")

    content_type = (file.content_type or "").lower()
    if content_type and content_type not in ALLOWED_CONTENT_TYPES:
        await file.close()
        raise HTTPException(status_code=415, detail="Upload a JPEG or PNG image.")

    try:
        image_bytes = await read_upload_limited(file, get_max_upload_bytes())
    finally:
        await file.close()

    try:
        predictions = await run_in_threadpool(engine.predict_image, image_bytes)
    except UnsupportedImageError as error:
        raise HTTPException(status_code=415, detail=str(error)) from error
    except InvalidImageError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail="The classifier could not process this image.") from error

    return {
        "success": True,
        "prediction": predictions[0].as_dict(),
        "top_predictions": [prediction.as_dict() for prediction in predictions],
        "notice": "Classification confidence is not nutrition accuracy. No nutrition values were estimated.",
    }
