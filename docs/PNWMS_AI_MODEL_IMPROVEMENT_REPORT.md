# PNWMS AI Food Recognition Investigation

**Investigation date:** 2 December 2026
**Status:** Baseline evidence reviewed; representative evaluation blocked by missing data.
**Model changes:** None.
**Inference-service changes:** None during the model investigation. A later application change added an authenticated Express proxy and user photo workflow; the model and FastAPI inference behavior remain unchanged.

## Executive summary

The earlier spot check is a warning signal, not a reliable generalization estimate: 15 web-sourced food photographs (one image for each of 15 mapped classes) scored 5/15 top-1 and 7/15 top-3. The checkpoint reports 59.57% validation accuracy, but the validation dataset and procedure are not present, so those measurements cannot be compared as if they shared a test protocol.

The classifier is a closed-set 197-way softmax. It must produce one of the 197 classes for any decodable input; it has no non-food/unknown class or calibrated rejection rule. In the earlier separate non-food check, a cat image was labeled `club_sandwich` at 14.01%. This explains the non-food behavior at the system-design level, but does not explain the low food-image spot-check result.

The model artifacts and output mapping are structurally compatible. The CSV class order exactly matches checkpoint `class_names`; both checkpoints strict-load into EfficientNet-B0 with a 197-output head. The `best` and `latest` model tensors are identical, so they are not independent model candidates.

No training dataset, split manifest, training script, preprocessing configuration, duplicate audit, label review, or epoch history is present in `ai-service/`. Consequently, the requested representative food evaluation, 197-class per-class metrics, confusion matrix, leakage/duplicate review, training/inference transform comparison, and statistically meaningful non-food threshold calibration cannot be completed from the current workspace. No retraining or arbitrary threshold change is justified yet.

## 1. Artifact preservation

The original files remain in `ai-service/models/food_classifier/`. Their sizes and SHA-256 values were recorded before and after inspection; they are unchanged.

| Artifact | Size | SHA-256 | Verification |
|---|---:|---|---|
| `pnwms_197_best.pth` | 19,365,903 bytes | `b14e3a60abfcb24d5cb4c8b045a98a9a584d246b17b76b4e98e2b1d42b1334da` | Restricted `weights_only=True` load; strict load passed |
| `pnwms_197_latest.pth` | 19,366,647 bytes | `f9eab256fd0c7aa7d0a818d557f4239dbb2255ec1e537c12840867e3b9de7e6c` | Restricted `weights_only=True` load; strict load passed |
| `pnwms_197_class_experiment_mapping.csv` | 4,022 bytes | `e8b1f2251399af49442188c7f2a365d94eaaaf8e85c162471bac46dad3e8ff1f` | 197 rows, contiguous indices, exact checkpoint order |

No checkpoint, mapping, inference code, database, or frontend file was modified. No new checkpoint or experiment dataset was created. Existing uncommitted changes were preserved; no commit or push occurred.

## 2. Architecture, mapping, and preprocessing

| Check | Finding |
|---|---|
| Architecture | `torchvision` EfficientNet-B0 recreated with a 1280-feature, 197-output linear classifier |
| State dictionaries | Both checkpoints strict-load with no missing or unexpected keys |
| Class metadata | `num_classes = 197`; `class_names` has 197 non-empty entries |
| CSV mapping | 197 contiguous `class_index` values; `canonical_label` order matches checkpoint `class_names` exactly |
| `best` vs `latest` | Every model-state tensor is equal. Both checkpoint metadata records show epoch index 1 and the same train/validation metrics. The full checkpoint hashes differ, but the model weights do not. |
| Current inference transform | Convert to RGB; `Resize((224, 224))`; `ToTensor()`; normalize with mean `[0.485, 0.456, 0.406]` and standard deviation `[0.229, 0.224, 0.225]`; add batch dimension; inference mode |
| Training transform parity | **Unknown.** The required image size and normalization are consistent with the stated training specification, but no training transform code/config exists to verify interpolation, aspect-ratio handling, crop, or other transforms. The current `Resize((224, 224))` warps the image to a square. |
| Input quality checks | Decode, supported JPEG/PNG, byte-size, and pixel-count validation exist. There is no blur/food-presence check. These checks protect decoding/resources; they do not establish that an image contains food. |

Checkpoint metadata records `epoch=1`, train accuracy about 50.00%, train loss about 2.1193, validation accuracy about 59.57%, and validation loss about 1.6482. This is a single checkpoint summary, not a training history. It is not enough to infer how many epochs were run or whether the model is undertrained.

### Class-count distribution evidence

The mapping CSV `image_count` values sum to 245,728. Counts range from 121 (`aloo_methi`) to 7,869 (`paneer_masala`), a 65.03× ratio; the median is 1,000. This is a material imbalance signal in the mapping. The CSV does not state whether these values represent the training split, the entire source collection, or another experiment count, so this is **not** reported as the training distribution and does not prove imbalance caused the spot-check errors.

## 3. Dataset, labels, and leakage audit

The AI service contains the inference service, one environment/dataset exploration notebook, the three model artifacts, and no image dataset or training/evaluation manifest. The notebook has three cells focused on environment/device and tensor checks; it does not describe training, augmentation, data splits, or metrics. No training script/history or train/validation/test sample IDs were found.

Therefore:

- Duplicate-image and near-duplicate checks were **not possible**; there are no source images to hash or compare.
- Label correctness review was **not possible**; there are no training/validation labels or images to audit.
- Train/validation/test leakage review was **not possible**; split manifests and source IDs are absent.
- Class distribution by split was **not available**; only the mapping CSV’s undocumented `image_count` field could be summarized.
- The previous 15-image set was outside the project and has since been cleaned up. Its per-image source/attribution manifest was not retained. The result table remains in [the complete QA report](PNWMS_COMPLETE_QA_REPORT.md), but this set cannot be replayed from the workspace.

## 4. Baseline evaluation evidence

### Existing independent-photo spot check

The previous QA run used 15 real external food photographs, each with a known label present in the model mapping, one image per class. This was an opportunistic spot check, not a representative, balanced, held-out test set.

| Metric | Result | Interpretation |
|---|---:|---|
| Top-1 accuracy | 5/15 = **33.33%** | Limited spot-check estimate only |
| Top-3 accuracy | 7/15 = **46.67%** | Limited spot-check estimate only |
| Top-1 incorrect | 10/15 | Includes two cases where the expected class was top-3, plus eight cases absent from top-3 |
| Mean top-1 confidence | **40.83%** | A score statistic, not accuracy or food-presence probability |
| Per-class precision/recall | **Not reported** | One sample per 15 classes is insufficient for meaningful 197-class per-class claims; 182 classes have no examples in this set |
| 197-class confusion matrix | **Not generated** | A sparse matrix from this convenience sample would be misleading |
| Macro / weighted F1 | **Not reported** | No representative support across the 197 labels |

Observed top-1 errors included biryani→fried rice, masala dosa→tiramisu, pav bhaji→chole bhature, paneer masala→chicken curry, chana masala→pulled pork sandwich, burger→seekh kebab, sushi→sashimi, lasagna→French onion soup, chicken pizza→macaroni and cheese, and apple pie→tiramisu. These examples suggest possible confusing pairs and domain variation, but cannot establish their frequency.

The spot-check confidence range was 16.57%–91.83% for food photographs. Correct examples included top-1 scores around 21%–23%, so selecting a confidence cut-off from this small sample could reject valid, difficult food images. The cat’s 14.01% score is only one OOD observation and cannot calibrate a safe threshold.

### Required reliable evaluation: blocked

There is no representative, independently labeled, held-out dataset in the workspace. The requested top-1/top-3, per-class precision/recall, 197-class confusion matrix, macro F1, weighted F1, incorrect-prediction ledger, and confidence distribution therefore remain **unverified for the actual model population**. They should be computed from a new immutable test manifest spanning all classes, not inferred from the 15-photo sample or the checkpoint’s validation number.

## 5. Non-food / OOD behavior

The inference endpoint applies the 197-class softmax and always returns the top three classes after successful image decoding. It has no `unknown` state. A cat image produced `club_sandwich` at 14.01% in the previous QA run. That is one true-negative challenge sample accepted as food; it is not enough to estimate a false-acceptance rate.

| OOD metric | Status |
|---|---|
| OOD images evaluated | 1 cat photo |
| Rejected / accepted | 0 rejected; 1 accepted as a food class |
| False-acceptance rate | 1/1 in this one-image check only; not a population estimate |
| False-rejection rate on food | Not measured for a calibrated threshold |
| Confidence/margin calibration | Not performed |
| Separate food-vs-non-food classifier | Not present |

No threshold was added. A threshold calibrated on one cat and 15 unrelated food images would be arbitrary and could reject real food or accept other non-food categories. Safe rejection needs separate validation data containing diverse food and non-food images, with a held-out evaluation set and explicit false-accept/false-reject trade-offs. Confidence alone does not prove food is present.

## 6. Root-cause assessment

| Question | Evidence-based conclusion |
|---|---|
| Is the output mapping misaligned? | **No evidence of a mismatch.** Checkpoint and CSV order match exactly. |
| Is checkpoint architecture incompatible? | **No.** Both checkpoints strict-load into the expected EfficientNet-B0 head. |
| Is inference preprocessing internally wrong relative to the stated specification? | **No mismatch found with the stated 224×224 RGB/ImageNet normalization specification.** Training transform parity is unknown because the training pipeline is absent. |
| Why did the cat receive a food label? | The model is a closed-set 197-class classifier with no OOD/rejection class. This is a confirmed design limitation. |
| Why was spot-check food accuracy low? | **Not determined.** The spot-check is small and not comparable with the undocumented validation set. Class-count imbalance is measurable in the mapping but its split semantics and effect are unknown. Training transforms, image provenance, label quality, duplicate leakage, and validation protocol cannot be checked without source data. |

No evidence justifies claiming that a new training run, class reweighting, augmentation change, or confidence threshold would improve generalization. No experiment was started.

## 7. Experiments and comparison

No retraining, fine-tuning, test-set tuning, threshold calibration, or classifier replacement was performed.

| Candidate | Evidence | Decision |
|---|---|---|
| `pnwms_197_best.pth` | Strict load succeeds; checkpoint validation accuracy 59.57%; prior 15-photo spot-check 33.33% top-1 | Preserve as current checkpoint; do not claim independent test accuracy |
| `pnwms_197_latest.pth` | Strict load succeeds; model-state tensors exactly equal to `best`; same recorded metrics | No distinct model improvement to compare |
| OOD confidence threshold | One cat OOD sample and 15 food spot-check images; no calibration split | Do not set a threshold |
| New model / separate OOD classifier | No representative dataset or training audit | Not started |

## 8. Inference integration status

The FastAPI service still loads the best checkpoint once at startup, uses strict state loading and the checkpoint class ordering, runs in eval/inference mode, and returns top-three class names and confidence percentages. It validates JPEG/PNG decode, upload size, and image dimensions. It returns no nutrition estimates.

No changes were made to the model API or FastAPI service because a safe `unknown` decision cannot be derived from available calibration data. A later application update added an authenticated Express `/api/recognition/predict` proxy and a React image upload/preview flow. This lets users inspect the top-three provisional labels and manually search/select a catalog item. It does not add food-presence rejection, mixed-plate detection, portion estimation, or nutrition inference. The classifier will still assign non-food images to one of its 197 classes, so the user must review every result.

## 9. Recommended next steps

1. Provide access to the original training, validation, and test manifests/images plus the exact transforms used to train the checkpoint. If those artifacts are external, provide their directory or a reproducible data export.
2. Establish a new, independently labeled holdout set covering all 197 classes with multiple images per class and variation in source, lighting, crop, background, and image quality. Deduplicate by content and near-duplicate similarity across splits before scoring.
3. Keep food-only classification metrics separate from a separately labeled OOD set. Reserve validation data for calibration and the final holdout for one-time evaluation.
4. Reproduce the original training preprocessing first. Compare it with inference preprocessing before considering any model change.
5. Audit per-class support and confusing pairs; only then select justified augmentation, sampling/reweighting, or fine-tuning experiments.
6. Store every experiment and evaluation output under a new unique path beneath `ai-service/experiments/`; never write to the original checkpoint paths. Compare all candidates with the same fixed holdout and report confidence intervals where sample size supports them.
7. Evaluate a food/non-food detector or calibrated rejection rule on separate validation and OOD sets. Report false acceptance and false rejection at the selected operating point before changing the API response.
8. Recognition is now integrated as a provisional assist. Keep nutrition gated on an explicitly selected catalog item and user-confirmed serving; do not call catalog data independently verified until a licensed, quality-controlled source has been imported.

### Inputs needed to continue

To complete the representative evaluation and justify any improvement experiment, provide the original training/evaluation dataset location (or a legally usable 197-class test dataset with labels), split/source manifest, and training preprocessing configuration. For OOD calibration, provide or approve a separate labeled non-food validation set. Until then, the honest result is an investigation with an inadequate baseline sample, not a validated model improvement.
