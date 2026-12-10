from __future__ import annotations

import io
import os
import warnings
from dataclasses import dataclass
from pathlib import Path

import torch
from PIL import Image, UnidentifiedImageError
from torchvision import transforms
from torchvision.models import EfficientNet, efficientnet_b0


NUM_CLASSES = 197
ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG"}
MAX_IMAGE_PIXELS = 40_000_000
NORMALIZE_MEAN = (0.485, 0.456, 0.406)
NORMALIZE_STD = (0.229, 0.224, 0.225)


class InvalidImageError(ValueError):
    """Raised when an upload cannot be decoded as a supported image."""


class UnsupportedImageError(ValueError):
    """Raised when an image decodes but uses an unsupported format."""


def get_checkpoint_path() -> Path:
    configured_path = os.getenv("PNWMS_MODEL_CHECKPOINT")
    if configured_path:
        return Path(configured_path).expanduser().resolve()
    return Path(__file__).resolve().parents[1] / "models" / "food_classifier" / "pnwms_197_best.pth"


def select_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def build_model() -> EfficientNet:
    model = efficientnet_b0(weights=None)
    model.classifier[1] = torch.nn.Linear(model.classifier[1].in_features, NUM_CLASSES)
    return model


@dataclass(frozen=True)
class Prediction:
    class_index: int
    food_name: str
    confidence_percent: float

    def as_dict(self) -> dict[str, int | str | float]:
        return {
            "class_index": self.class_index,
            "food_name": self.food_name,
            "confidence_percent": self.confidence_percent,
        }


@dataclass
class InferenceEngine:
    model: EfficientNet
    class_names: list[str]
    device: torch.device

    def __post_init__(self) -> None:
        self.preprocess = transforms.Compose(
            [
                transforms.Resize((224, 224)),
                transforms.ToTensor(),
                transforms.Normalize(mean=NORMALIZE_MEAN, std=NORMALIZE_STD),
            ]
        )

    @staticmethod
    def _decode_image(image_bytes: bytes) -> Image.Image:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(image_bytes)) as source:
                    image_format = source.format
                    if source.width < 1 or source.height < 1 or source.width * source.height > MAX_IMAGE_PIXELS:
                        raise InvalidImageError("Image dimensions must be valid and no larger than 40 megapixels.")
                    source.verify()
                if image_format not in ALLOWED_IMAGE_FORMATS:
                    raise UnsupportedImageError("Upload a JPEG or PNG image.")
                with Image.open(io.BytesIO(image_bytes)) as source:
                    if source.width * source.height > MAX_IMAGE_PIXELS:
                        raise InvalidImageError("Image dimensions must be valid and no larger than 40 megapixels.")
                    source.load()
                    return source.convert("RGB")
        except InvalidImageError:
            raise
        except UnsupportedImageError:
            raise
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning, SyntaxError) as error:
            raise InvalidImageError("The uploaded file is not a valid, decodable image.") from error

    def predict_image(self, image_bytes: bytes) -> list[Prediction]:
        image = self._decode_image(image_bytes)
        try:
            tensor = self.preprocess(image).unsqueeze(0).to(self.device)
        finally:
            image.close()

        with torch.inference_mode():
            logits = self.model(tensor)
            if logits.ndim != 2 or logits.shape[0] != 1 or logits.shape[1] != NUM_CLASSES:
                raise RuntimeError("The classifier returned an unexpected output shape.")
            probabilities = torch.softmax(logits[0], dim=0)
            scores, indices = torch.topk(probabilities, k=3)

        return [
            Prediction(
                class_index=int(index.item()),
                food_name=self.class_names[int(index.item())],
                confidence_percent=round(float(score.item()) * 100, 2),
            )
            for score, index in zip(scores, indices, strict=True)
        ]


def load_inference_engine(checkpoint_path: Path | None = None) -> InferenceEngine:
    path = checkpoint_path or get_checkpoint_path()
    if not path.is_file():
        raise FileNotFoundError(f"Food classifier checkpoint not found: {path}")

    checkpoint = torch.load(path, map_location="cpu", weights_only=True)
    if not isinstance(checkpoint, dict):
        raise ValueError("Food classifier checkpoint must contain a metadata mapping.")
    if checkpoint.get("num_classes") != NUM_CLASSES:
        raise ValueError(f"Expected a {NUM_CLASSES}-class checkpoint.")

    class_names = checkpoint.get("class_names")
    if (
        not isinstance(class_names, list)
        or len(class_names) != NUM_CLASSES
        or any(not isinstance(name, str) or not name.strip() for name in class_names)
    ):
        raise ValueError(f"Checkpoint must contain exactly {NUM_CLASSES} valid class names.")

    state_dict = checkpoint.get("model_state_dict")
    if not isinstance(state_dict, dict):
        raise ValueError("Checkpoint does not contain model_state_dict.")

    model = build_model()
    model.load_state_dict(state_dict, strict=True)
    device = select_device()
    model.to(device)
    model.eval()
    return InferenceEngine(model=model, class_names=class_names, device=device)
