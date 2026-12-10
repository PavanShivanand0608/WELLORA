# PNWMS Food Classification Service

This standalone FastAPI service loads the EfficientNet-B0 197-class checkpoint once during application startup and returns the model's top three food classifications. It does not estimate calories, macronutrients, serving sizes, or other nutrition information.

## Requirements

- Python 3.12
- The existing `ai-service/.venv`
- Model artifacts in `models/food_classifier/`

The checkpoint's `class_names` list is validated and used as the authoritative mapping from output indices to food names. Checkpoint loading uses PyTorch's `weights_only=True` mode and strict state-dictionary matching.

## Install dependencies

From the project root, activate the existing environment and install the inference requirements:

```bash
source ai-service/.venv/bin/activate
python -m pip install -r ai-service/requirements-inference.txt
```

PyTorch, torchvision, and Pillow are listed for reproducibility; if already installed at the pinned versions, pip leaves them in place.

## Run locally

From the `ai-service/` directory:

```bash
source .venv/bin/activate
python run.py
```

The service binds to `127.0.0.1:8001` by default. Configure the bind address and port with `PNWMS_AI_HOST` and `PNWMS_AI_PORT`. Optional settings:

- `PNWMS_MODEL_CHECKPOINT`: checkpoint path; defaults to `models/food_classifier/pnwms_197_best.pth`.
- `PNWMS_MAX_UPLOAD_BYTES`: upload size limit; defaults to 10 MiB.

## Endpoints

- `GET http://127.0.0.1:8001/health` reports service/model readiness and selected device.
- `POST http://127.0.0.1:8001/predict` accepts `multipart/form-data` with an image field named `file`. JPEG and PNG images up to the configured size limit and 40 megapixels are accepted.

Prediction results contain class indices, food names, and confidence percentages for the top three classes. Confidence is a classification score, not nutrition accuracy. The service does not store uploaded images or prediction history.

Example request:

```bash
curl -F 'file=@/path/to/food.jpg' http://127.0.0.1:8001/predict
```

The FastAPI service remains independently runnable. The Express backend optionally exposes an authenticated, CSRF-protected `POST /api/recognition/predict` proxy when `AI_SERVICE_URL` is configured. The proxy validates a JPEG/PNG signature, enforces its own upload limit and rate limit, forwards the image in memory, and returns only the validated top-three classifier predictions. A matching PostgreSQL food-catalog item and user-confirmed quantity are required for nutrition logging; model confidence does not establish food presence or nutrition accuracy.
