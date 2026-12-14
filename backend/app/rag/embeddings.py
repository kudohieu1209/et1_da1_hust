"""Standalone ONNX MiniLM embedding service for MongoDB Vector Search.

Produces the same 384-dimensional L2-normalized ``all-MiniLM-L6-v2`` embeddings
previously generated inside ChromaDB's ``ONNXMiniLM_L6_V2``, without importing
or depending on ``chromadb``.
"""

from __future__ import annotations

import os
import tarfile
import threading
import urllib.request
from pathlib import Path
from typing import Iterable, List, Optional

import numpy as np

from app.core.config import EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_DIR, EMBEDDING_MODEL_NAME

MODEL_ARCHIVE_URL = "https://chroma-onnx-models.s3.amazonaws.com/all-MiniLM-L6-v2/onnx.tar.gz"
MAX_TOKENS = 256


class LocalMiniLMEmbedder:
    """Thread-safe local ONNX embedder for ``all-MiniLM-L6-v2`` (384 dims, cosine)."""

    model_name = EMBEDDING_MODEL_NAME
    dimensions = EMBEDDING_DIMENSIONS
    similarity = "cosine"
    max_tokens = MAX_TOKENS

    def __init__(self, model_dir: Optional[Path | str] = None):
        self._explicit_dir = Path(model_dir) if model_dir else None
        self._lock = threading.Lock()
        self._session = None
        self._tokenizer = None
        self._resolved_dir: Optional[Path] = None

    @staticmethod
    def _has_model_files(directory: Path) -> bool:
        return (directory / "model.onnx").is_file() and (directory / "tokenizer.json").is_file()

    def _candidate_dirs(self) -> List[Path]:
        candidates: List[Path] = []
        if self._explicit_dir is not None:
            candidates.append(self._explicit_dir)
        env_dir = os.getenv("EMBEDDING_MODEL_DIR", EMBEDDING_MODEL_DIR).strip()
        if env_dir:
            candidates.append(Path(env_dir))
        home = Path.home()
        candidates.append(home / ".cache" / "ahust" / "onnx_models" / "all-MiniLM-L6-v2" / "onnx")
        candidates.append(home / ".cache" / "chroma" / "onnx_models" / "all-MiniLM-L6-v2" / "onnx")
        return candidates

    def resolve_model_dir(self) -> Path:
        for candidate in self._candidate_dirs():
            if self._has_model_files(candidate):
                return candidate
            nested = candidate / "onnx"
            if self._has_model_files(nested):
                return nested

        target_parent = (
            self._explicit_dir
            if self._explicit_dir is not None
            else Path.home() / ".cache" / "ahust" / "onnx_models" / "all-MiniLM-L6-v2"
        )
        target_parent.mkdir(parents=True, exist_ok=True)
        archive_path = target_parent / "onnx.tar.gz"
        urllib.request.urlretrieve(MODEL_ARCHIVE_URL, archive_path)
        with tarfile.open(archive_path, "r:gz") as tar:
            resolved_root = target_parent.resolve()
            for member in tar.getmembers():
                dest = (target_parent / member.name).resolve()
                if not str(dest).startswith(str(resolved_root)):
                    raise ValueError(f"Unsafe tar member path: {member.name}")
            tar.extractall(target_parent)
        archive_path.unlink(missing_ok=True)

        onnx_dir = target_parent / "onnx"
        if self._has_model_files(onnx_dir):
            return onnx_dir
        if self._has_model_files(target_parent):
            return target_parent
        raise FileNotFoundError(f"Không tìm thấy model.onnx và tokenizer.json tại {target_parent}")

    def _ensure_loaded(self) -> None:
        if self._session is not None and self._tokenizer is not None:
            return
        with self._lock:
            if self._session is not None and self._tokenizer is not None:
                return
            import onnxruntime as ort
            from tokenizers import Tokenizer

            model_dir = self.resolve_model_dir()
            tokenizer = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
            tokenizer.enable_truncation(max_length=self.max_tokens)
            tokenizer.enable_padding(pad_id=0, pad_token="[PAD]", length=self.max_tokens)

            opts = ort.SessionOptions()
            opts.log_severity_level = 3
            session = ort.InferenceSession(
                str(model_dir / "model.onnx"),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )
            self._resolved_dir = model_dir
            self._tokenizer = tokenizer
            self._session = session

    def embed_texts(self, texts: Iterable[str], batch_size: int = 32) -> List[List[float]]:
        items = [str(text or "") for text in texts]
        if not items:
            return []
        self._ensure_loaded()
        assert self._tokenizer is not None and self._session is not None

        output_vectors: List[List[float]] = []
        for start in range(0, len(items), batch_size):
            batch = items[start : start + batch_size]
            encoded = [self._tokenizer.encode(text) for text in batch]
            input_ids = np.array([item.ids for item in encoded], dtype=np.int64)
            attention_mask = np.array([item.attention_mask for item in encoded], dtype=np.int64)
            token_type_ids = np.zeros_like(input_ids, dtype=np.int64)

            model_output = self._session.run(
                None,
                {
                    "input_ids": input_ids,
                    "attention_mask": attention_mask,
                    "token_type_ids": token_type_ids,
                },
            )
            last_hidden_state = model_output[0]
            mask_expanded = np.broadcast_to(
                np.expand_dims(attention_mask, -1), last_hidden_state.shape
            )
            summed = np.sum(last_hidden_state * mask_expanded, axis=1)
            counts = np.clip(mask_expanded.sum(axis=1), a_min=1e-9, a_max=None)
            pooled = summed / counts

            norms = np.linalg.norm(pooled, axis=1, keepdims=True)
            norms[norms == 0] = 1e-12
            normalized = (pooled / norms).astype(np.float32)
            output_vectors.extend(vec.tolist() for vec in normalized)

        return output_vectors

    def embed_query(self, text: str) -> List[float]:
        vectors = self.embed_texts([text], batch_size=1)
        return vectors[0] if vectors else [0.0] * self.dimensions


embedding_service = LocalMiniLMEmbedder()
