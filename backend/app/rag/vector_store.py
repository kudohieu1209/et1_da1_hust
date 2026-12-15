"""MongoDB-backed RAG vector & hybrid retrieval store for AHUST.

Replaces ChromaDB with MongoDB ``rag_chunks`` storage + Atlas Vector Search
(``$vectorSearch``) using the same ``all-MiniLM-L6-v2`` (384-dim, cosine)
embeddings, combined with Vietnamese-aware BM25+ lexical scoring, metadata
routing, and whole-clause reconstruction.
"""

from __future__ import annotations

import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from pymongo import ASCENDING, ReplaceOne
from pymongo.database import Database
from pymongo.errors import OperationFailure
from pymongo.operations import SearchIndexModel

from app.core.config import EMBEDDING_DIMENSIONS, EMBEDDING_MODEL_NAME, MONGODB_VECTOR_INDEX
from app.rag.document_loader import document_loader
from app.rag.embeddings import embedding_service
from app.rag.lexical_search import bm25_scores, tokenize
from app.services.mongo_client import get_mongo_database

# Strong enough that a topical document (e.g. a language standard) outranks
# another document type that merely repeats the programme names in the question.
class UnsafeSyncError(RuntimeError):
    """Sync would delete chunks of whole files that are missing from data/documents."""

    def __init__(self, missing_files: List[str], chunk_count: int):
        self.missing_files = missing_files
        self.chunk_count = chunk_count
        preview = ", ".join(missing_files[:5]) + (" ..." if len(missing_files) > 5 else "")
        super().__init__(
            f"Từ chối đồng bộ: {len(missing_files)} tài liệu có trong MongoDB nhưng không còn trong "
            f"data/documents/ ({preview}); sẽ xóa {chunk_count} chunks. Kiểm tra lại thư mục nguồn. "
            "Nếu thật sự muốn gỡ các tài liệu này, chạy lại với allow_prune (CLI: --allow-prune)."
        )


def _stored_file_name(doc: Dict[str, Any]) -> str:
    name = doc.get("file_name") or (doc.get("metadata") or {}).get("file_name")
    if name:
        return str(name)
    doc_id = str(doc.get("_id", ""))
    return doc_id.rsplit("_chunk_", 1)[0] if "_chunk_" in doc_id else doc_id


def _missing_file_chunks(existing: Dict[str, Dict[str, Any]], source_files: set) -> Dict[str, int]:
    """Count stored chunks per file whose whole file is absent from the local source."""
    missing: Dict[str, int] = {}
    for doc in existing.values():
        name = _stored_file_name(doc)
        if name not in source_files:
            missing[name] = missing.get(name, 0) + 1
    return missing


PREFERRED_TYPE_BOOST = 1.5
HEADING_INTENT_BOOST = 1.6

# Topic keywords -> document types whose chunks get a ranking boost. Several
# topics may match one question.
TOPIC_DOCUMENT_TYPES = (
    (("ngoại ngữ", "tiếng anh", "toeic", "ielts", "toefl", "vstep", "aptis"), {"language_regulation"}),
    (
        (
            "kế hoạch năm học",
            "lịch năm học",
            "rút học phần",
            "rút bớt",
            "nghỉ tết",
            "tuần thi",
            "khai giảng",
            "bắt đầu học kỳ",
            "kết thúc học kỳ",
            "lịch thi",
        ),
        {"academic_calendar"},
    ),
)


def lexical_text(row: Dict[str, Any]) -> str:
    """Chunk text for BM25, completed with the document-name words it lacks.

    An article title such as "Điều 8. Mức Học bổng" omits which scholarship it
    governs. Adding only the missing words avoids double-counting the name in
    chunks that already repeat it.
    """
    metadata = row["metadata"]
    body = f"{metadata.get('title', '')}\n{row['text']}"
    present = set(tokenize(body))
    missing = [
        word
        for word in re.findall(r"[^\W_]+", metadata.get("source", ""))
        if word.lower() not in present
    ]
    return f"{' '.join(missing)}\n{body}"


def preferred_document_types(query: str) -> set:
    """Document types a question is about; quy chế đào tạo when no topic matches."""
    lowered = query.lower()
    types = set()
    for keywords, document_types in TOPIC_DOCUMENT_TYPES:
        if any(re.search(rf"\b{re.escape(keyword)}\b", lowered) for keyword in keywords):
            types |= document_types
    return types or {"academic_regulation"}


def heading_intent_boost(query: str, metadata: Dict[str, Any]) -> float:
    """Prefer clauses whose structural heading answers the question form."""
    heading = " ".join(
        str(metadata.get(field, ""))
        for field in ("article", "section", "clause", "title")
    ).lower()
    intents = (
        (("mức", "bao nhiêu", "tỷ lệ", "phần trăm"), ("mức", "tỷ lệ")),
        (("điều kiện", "tiêu chuẩn", "yêu cầu"), ("điều kiện", "tiêu chuẩn")),
        (("đối tượng", "ai được"), ("đối tượng",)),
        (("hồ sơ", "thủ tục"), ("hồ sơ", "thủ tục", "trình tự")),
    )
    lowered = query.lower()
    for question_terms, heading_terms in intents:
        if any(term in lowered for term in question_terms) and any(term in heading for term in heading_terms):
            return HEADING_INTENT_BOOST
    return 1.0


def _clean_metadata(meta: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "source": str(meta.get("source", "")),
        "file_name": str(meta.get("file_name", "")),
        "title": str(meta.get("title", "")),
        "chunk_index": int(meta.get("chunk_index", 0)),
        "total_chunks": int(meta.get("total_chunks", 1)),
        "file_type": str(meta.get("file_type", "md")),
        "file_hash": str(meta.get("file_hash", "")),
        "document_type": str(meta.get("document_type", "general")),
        "effective_period": str(meta.get("effective_period", "")),
        "source_url": str(meta.get("source_url", "")),
        "page": int(meta.get("page", 0)),
        "article": str(meta.get("article", "")),
        "section": str(meta.get("section", "")),
        "clause": str(meta.get("clause", "")),
        "education_level": str(meta.get("education_level", "general")),
    }


def vector_search_index_definition() -> Dict[str, Any]:
    """Official MongoDB Vector Search index definition for ``rag_chunks``."""
    return {
        "fields": [
            {
                "type": "vector",
                "path": "embedding",
                "numDimensions": EMBEDDING_DIMENSIONS,
                "similarity": "cosine",
            },
            {"type": "filter", "path": "document_type"},
            {"type": "filter", "path": "education_level"},
            {"type": "filter", "path": "file_name"},
        ]
    }


class VectorStoreManager:
    def __init__(
        self,
        database: Optional[Database] = None,
        *,
        collection_name: str = "rag_chunks",
        vector_index_name: str = MONGODB_VECTOR_INDEX,
        embedder=None,
    ):
        self._database = database
        self.collection_name = collection_name
        self.vector_index_name = vector_index_name
        self.embedder = embedder or embedding_service
        self._collection = None
        self._indexes_ensured = False
        self._corpus_cache: Optional[List[Dict[str, Any]]] = None
        self._last_vector_search_error: Optional[str] = None

    @property
    def collection(self):
        if self._collection is None:
            database = self._database if self._database is not None else get_mongo_database()
            self._collection = database[self.collection_name]
        return self._collection

    @collection.setter
    def collection(self, value) -> None:
        self._collection = value
        self._indexes_ensured = False
        self._corpus_cache = None

    def _ensure_standard_indexes(self) -> None:
        if self._indexes_ensured:
            return
        try:
            self.collection.create_index([("file_name", ASCENDING)], name="idx_rag_file_name")
            self.collection.create_index([("document_type", ASCENDING)], name="idx_rag_doc_type")
            self.collection.create_index(
                [("file_name", ASCENDING), ("chunk_index", ASCENDING)],
                name="idx_rag_file_chunk",
            )
            self._indexes_ensured = True
        except Exception:
            pass

    def _invalidate_cache(self) -> None:
        self._corpus_cache = None

    def get_vector_index_status(self) -> Dict[str, Any]:
        """Inspect MongoDB Atlas Search index state honestly."""
        try:
            indexes = list(self.collection.list_search_indexes(name=self.vector_index_name))
        except (NotImplementedError, AttributeError, TypeError):
            return {
                "status": "unsupported",
                "name": self.vector_index_name,
                "detail": "Môi trường MongoDB hiện tại (hoặc mongomock) không hỗ trợ list_search_indexes.",
                "atlas_index_definition": vector_search_index_definition(),
            }
        except OperationFailure as exc:
            return {
                "status": "unsupported",
                "name": self.vector_index_name,
                "detail": f"MongoDB server không hỗ trợ Search Index commands: {exc}",
                "atlas_index_definition": vector_search_index_definition(),
            }
        except Exception as exc:
            return {
                "status": "error",
                "name": self.vector_index_name,
                "detail": f"{type(exc).__name__}: {exc}",
            }

        if not indexes:
            return {
                "status": "missing_index",
                "name": self.vector_index_name,
                "detail": f"Chưa có Vector Search index '{self.vector_index_name}'.",
                "atlas_index_definition": vector_search_index_definition(),
            }

        info = indexes[0]
        raw_status = str(info.get("status", "")).upper()
        queryable = bool(info.get("queryable"))
        if queryable or raw_status == "READY":
            state = "ready"
        elif raw_status in {"PENDING", "BUILDING", "INITIAL_SYNC"}:
            state = "building"
        else:
            state = raw_status.lower() or "unknown"
        return {
            "status": state,
            "raw_status": raw_status,
            "queryable": queryable,
            "name": self.vector_index_name,
            "id": info.get("id"),
        }

    def ensure_vector_search_index(
        self,
        *,
        wait_ready: bool = False,
        timeout_seconds: int = 90,
    ) -> Dict[str, Any]:
        """Create the Atlas Vector Search index if missing and supported by the server."""
        current = self.get_vector_index_status()
        if current["status"] in {"ready", "unsupported", "error"}:
            return current

        if current["status"] == "missing_index":
            model = SearchIndexModel(
                definition=vector_search_index_definition(),
                name=self.vector_index_name,
                type="vectorSearch",
            )
            try:
                self.collection.create_search_index(model=model)
                current = self.get_vector_index_status()
                if current["status"] == "missing_index":
                    current = {"status": "created", "name": self.vector_index_name}
            except (NotImplementedError, AttributeError, TypeError) as exc:
                return {
                    "status": "unsupported",
                    "name": self.vector_index_name,
                    "detail": f"Server không hỗ trợ create_search_index: {exc}",
                    "atlas_index_definition": vector_search_index_definition(),
                }
            except OperationFailure as exc:
                return {
                    "status": "unsupported",
                    "name": self.vector_index_name,
                    "detail": (
                        f"Không tạo được Search Index qua driver ({exc}). "
                        "Trên Atlas M0 cũ cần tạo qua Atlas UI JSON Editor."
                    ),
                    "atlas_index_definition": vector_search_index_definition(),
                }
            except Exception as exc:
                return {
                    "status": "error",
                    "name": self.vector_index_name,
                    "detail": f"{type(exc).__name__}: {exc}",
                }

        if wait_ready and current["status"] in {"building", "created"}:
            deadline = time.monotonic() + timeout_seconds
            while time.monotonic() < deadline:
                time.sleep(2)
                current = self.get_vector_index_status()
                if current["status"] in {"ready", "unsupported", "error"}:
                    break

        return current

    def plan_sync(self) -> Dict[str, Any]:
        """Preview incremental chunk changes without computing embeddings or writing."""
        chunks = document_loader.load_all_chunks()
        existing = {
            doc["_id"]: doc
            for doc in self.collection.find(
                {}, {"_id": 1, "file_hash": 1, "embedding_model": 1, "file_name": 1, "metadata.file_name": 1}
            )
        }
        desired_ids: set[str] = set()
        to_insert = 0
        to_update = 0
        unchanged = 0
        for chunk in chunks:
            meta = chunk.metadata
            chunk_id = f"{meta['file_name']}_chunk_{meta['chunk_index']}"
            desired_ids.add(chunk_id)
            prev = existing.get(chunk_id)
            if prev is None:
                to_insert += 1
            elif (
                prev.get("file_hash") != meta.get("file_hash", "")
                or prev.get("embedding_model") != getattr(self.embedder, "model_name", EMBEDDING_MODEL_NAME)
            ):
                to_update += 1
            else:
                unchanged += 1
        to_delete = len(set(existing) - desired_ids)
        source_files = {str(chunk.metadata.get("file_name", "")) for chunk in chunks}
        missing = _missing_file_chunks(existing, source_files)
        return {
            "dry_run": True,
            "total_source_chunks": len(chunks),
            "existing_chunks": len(existing),
            "to_insert": to_insert,
            "to_update": to_update,
            "unchanged": unchanged,
            "to_delete": to_delete,
            "files_missing_from_source": sorted(missing),
            "chunks_of_missing_files": sum(missing.values()),
            "requires_allow_prune": bool(missing),
        }

    def sync_documents(
        self,
        force: bool = False,
        ensure_index: bool = True,
        allow_prune: bool = False,
    ) -> Dict[str, Any]:
        """Synchronize verified chunks from ``data/documents`` into MongoDB ``rag_chunks``.

        Safety rules:
        - Chunks of a file that is still in the source are pruned freely (re-chunking).
        - Chunks of a file that disappeared from the source (deleted, revoked, empty
          folder, incomplete clone) are only removed with ``allow_prune=True``;
          otherwise :class:`UnsafeSyncError` is raised before anything is written.
        - ``force`` re-embeds every chunk and overwrites in place; it never empties
          the collection first, so a failed embedding run leaves old data intact.
        """
        chunks = document_loader.load_all_chunks()
        existing_map: Dict[str, Dict[str, Any]] = {
            doc["_id"]: doc
            for doc in self.collection.find(
                {}, {"_id": 1, "file_hash": 1, "embedding_model": 1, "text": 1, "metadata": 1, "file_name": 1}
            )
        }
        source_files = {str(chunk.metadata.get("file_name", "")) for chunk in chunks}
        missing = _missing_file_chunks(existing_map, source_files)
        if missing and not allow_prune:
            raise UnsafeSyncError(sorted(missing), sum(missing.values()))

        self._ensure_standard_indexes()
        if not chunks:
            deleted_count = 0
            if existing_map:
                res = self.collection.delete_many({"_id": {"$in": list(existing_map)}})
                deleted_count = getattr(res, "deleted_count", len(existing_map))
            self._invalidate_cache()
            return {
                "status": "empty",
                "message": "Không tìm thấy tài liệu nào trong data/documents/",
                "count": 0,
                "total_chunks": self.collection.count_documents({}),
                "deleted_chunks": deleted_count,
            }

        model_name = getattr(self.embedder, "model_name", EMBEDDING_MODEL_NAME)
        model_dims = int(getattr(self.embedder, "dimensions", EMBEDDING_DIMENSIONS))
        now_iso = datetime.now(timezone.utc).isoformat()

        desired_ids: List[str] = []
        to_embed_indices: List[int] = []
        prepared: List[Dict[str, Any]] = []
        unchanged_count = 0

        for idx, chunk in enumerate(chunks):
            clean_meta = _clean_metadata(chunk.metadata)
            chunk_id = f"{clean_meta['file_name']}_chunk_{clean_meta['chunk_index']}"
            desired_ids.append(chunk_id)

            prev = existing_map.get(chunk_id)
            same_content = (
                not force
                and prev is not None
                and prev.get("file_hash") == clean_meta["file_hash"]
                and prev.get("embedding_model") == model_name
                and prev.get("text") == chunk.text
                and prev.get("metadata") == clean_meta
            )
            if same_content:
                unchanged_count += 1
                prepared.append({"_id": chunk_id, "skip": True, "metadata": clean_meta})
                continue

            to_embed_indices.append(len(prepared))
            prepared.append(
                {
                    "_id": chunk_id,
                    "skip": False,
                    "text": chunk.text,
                    "metadata": clean_meta,
                }
            )

        updated_count = 0
        if to_embed_indices:
            texts_to_embed = [prepared[i]["text"] for i in to_embed_indices]
            vectors = self.embedder.embed_texts(texts_to_embed)
            if len(vectors) != len(to_embed_indices):
                raise RuntimeError(
                    f"Embedding count mismatch: expected {len(to_embed_indices)}, got {len(vectors)}"
                )

            docs_to_write: List[Dict[str, Any]] = []
            for pos, vector in zip(to_embed_indices, vectors):
                item = prepared[pos]
                meta = item["metadata"]
                docs_to_write.append({
                    "_id": item["_id"],
                    "text": item["text"],
                    "embedding": [float(v) for v in vector],
                    "embedding_model": model_name,
                    "embedding_dimensions": len(vector) or model_dims,
                    "file_name": meta["file_name"],
                    "file_hash": meta["file_hash"],
                    "document_type": meta["document_type"],
                    "education_level": meta["education_level"],
                    "chunk_index": meta["chunk_index"],
                    "metadata": meta,
                    "updated_at": now_iso,
                })

            batch_size = 100
            for start in range(0, len(docs_to_write), batch_size):
                chunk_docs = docs_to_write[start : start + batch_size]
                try:
                    ops = [ReplaceOne({"_id": doc["_id"]}, doc, upsert=True) for doc in chunk_docs]
                    self.collection.bulk_write(ops, ordered=False)
                except TypeError:
                    # mongomock 4.3 BulkOperationBuilder.add_replace lacks pymongo 4.19's `sort` kwarg.
                    for doc in chunk_docs:
                        self.collection.replace_one({"_id": doc["_id"]}, doc, upsert=True)
            updated_count = len(docs_to_write)

        stale_ids = sorted(set(existing_map) - set(desired_ids))
        deleted_count = 0
        if stale_ids:
            res = self.collection.delete_many({"_id": {"$in": stale_ids}})
            deleted_count = getattr(res, "deleted_count", len(stale_ids))
            print(f"[VectorStoreManager] Đã xóa {deleted_count} chunks cũ không còn trong nguồn.")

        self._invalidate_cache()
        new_total = self.collection.count_documents({})
        index_status = self.ensure_vector_search_index() if ensure_index else self.get_vector_index_status()

        print(
            f"[VectorStoreManager] Đồng bộ MongoDB ({self.collection_name}): "
            f"{updated_count} cập nhật, {unchanged_count} giữ nguyên, {deleted_count} đã xóa. "
            f"Tổng hiện có: {new_total} (Vector Index: {index_status.get('status')})."
        )

        return {
            "status": "success",
            "storage_backend": "mongodb",
            "synced_chunks": len(desired_ids),
            "updated_chunks": updated_count,
            "unchanged_chunks": unchanged_count,
            "deleted_chunks": deleted_count,
            "total_chunks": new_total,
            "sources": sorted({item["metadata"]["source"] for item in prepared}),
            "vector_index": index_status,
        }

    def _load_corpus_rows(self) -> List[Dict[str, Any]]:
        if self._corpus_cache is not None:
            return [dict(row) for row in self._corpus_cache]
        cursor = self.collection.find({}, {"_id": 1, "text": 1, "metadata": 1})
        rows = [
            {
                "id": str(doc["_id"]),
                "text": doc.get("text", ""),
                "metadata": dict(doc.get("metadata") or {}),
            }
            for doc in cursor
        ]
        self._corpus_cache = rows
        return [dict(row) for row in rows]

    def _vector_search(self, search_query: str, limit: int) -> Tuple[Dict[str, int], str]:
        if limit <= 0:
            return {}, "skipped"
        try:
            query_vector = self.embedder.embed_query(search_query)
            pipeline = [
                {
                    "$vectorSearch": {
                        "index": self.vector_index_name,
                        "path": "embedding",
                        "queryVector": [float(v) for v in query_vector],
                        "numCandidates": max(limit * 10, 64),
                        "limit": limit,
                    }
                },
                {"$project": {"_id": 1, "score": {"$meta": "vectorSearchScore"}}},
            ]
            hits = list(self.collection.aggregate(pipeline))
            self._last_vector_search_error = None
            ranks = {str(item["_id"]): rank for rank, item in enumerate(hits, 1)}
            mode = "mongodb_vector_search" if ranks else "empty_vector_index"
            return ranks, mode
        except Exception as exc:
            self._last_vector_search_error = f"{type(exc).__name__}: {exc}"
            print(
                f"[VectorStoreManager] MongoDB $vectorSearch unavailable ({type(exc).__name__}); "
                "using BM25."
            )
            return {}, "unavailable"

    def similarity_search(self, query: str, k: int = 4) -> List[Dict[str, Any]]:
        """Combine BM25+ scores and MongoDB ``$vectorSearch`` ranks within academic scope."""
        if k <= 0:
            return []
        if self.collection.count_documents({}) == 0:
            self.sync_documents(ensure_index=False)

        rows = self._load_corpus_rows()
        if not rows:
            return []

        search_query = query.replace("cảnh cáo học tập", "cảnh báo học tập")
        # The active supported curricula are bachelor's programmes. Explicit
        # graduate-level questions and article numbers override that default.
        requested_level = next(
            (
                level
                for term, level in (
                    ("thạc sĩ", "master"),
                    ("tiến sĩ", "doctorate"),
                    ("nghiên cứu sinh", "doctorate"),
                    ("kỹ sư", "engineer"),
                    ("sau đại học", "postgraduate"),
                    ("vừa làm vừa học", "continuing"),
                    ("đào tạo thường xuyên", "continuing"),
                )
                if term in query.lower()
            ),
            "undergraduate",
        )
        allowed_levels = {"general", requested_level}
        if requested_level in {"master", "doctorate"}:
            allowed_levels.add("postgraduate")
        search_query = re.sub("cử nhân", "đại học", search_query, flags=re.I)
        if "học bổng" in search_query.lower():
            search_query = re.sub(r"loại A\b", "loại xuất sắc", search_query, flags=re.I)
            search_query = re.sub(r"loại B\b", "loại giỏi", search_query, flags=re.I)
            search_query = re.sub(r"loại C\b", "loại khá", search_query, flags=re.I)

        lexical = bm25_scores(search_query, [lexical_text(row) for row in rows])
        lexical_order = sorted(range(len(rows)), key=lambda index: lexical[index], reverse=True)
        lexical_ranks = {
            rows[index]["id"]: rank
            for rank, index in enumerate(lexical_order, 1)
            if lexical[index] > 0
        }

        semantic_ranks, _vector_mode = self._vector_search(search_query, limit=min(k * 4, len(rows)))

        years = set(re.findall(r"\b20\d{2}\b", query))
        codes = set(re.findall(r"\b[A-Z]{2,3}\d{4}[A-Z]?\b", query.upper()))
        articles = set(re.findall(r"điều\s+(\d+)\b", query.lower()))
        is_curriculum = bool(re.search(r"\bET\d\b|mô[ -]đun|mô đun|module|ctđt", query, re.I))
        preferred_types = preferred_document_types(query)
        if preferred_types != {"academic_regulation"}:
            # A programme code identifies the student, not the document type.
            is_curriculum = False

        max_lexical = max(lexical) or 1
        ranked = []
        for index, row in enumerate(rows):
            identifier = row["id"]
            if identifier not in lexical_ranks:
                continue
            metadata = row["metadata"]
            article_number = re.search(r"Điều\s+(\d+)\b", metadata.get("article", ""))
            explicit_article = bool(articles and article_number and article_number.group(1) in articles)
            scope = metadata.get("education_level", "general")
            if scope not in allowed_levels and not explicit_article:
                continue
            if is_curriculum and metadata.get("document_type") != "curriculum":
                continue

            score = lexical[index] / max_lexical
            if identifier in semantic_ranks:
                score += 0.10 / semantic_ranks[identifier]
            if metadata.get("document_type") in preferred_types:
                score *= PREFERRED_TYPE_BOOST
            score *= heading_intent_boost(query, metadata)
            if metadata.get("document_type") == "curriculum" and years:
                if not any(year in metadata.get("effective_period", "") for year in years):
                    continue
            if codes and all(code in row["text"].upper() for code in codes):
                score += 0.02
            if explicit_article:
                score += 0.02

            row["distance"] = 1 / (1 + lexical[index])
            row["retrieval_score"] = score
            ranked.append(row)

        ranked.sort(key=lambda row: row["retrieval_score"], reverse=True)

        # Return whole numbered clauses when a point matches. Conditions such
        # as graduation or dismissal must retain their AND/OR lead-in and peers.
        def clause_key(row):
            meta = row["metadata"]
            if not meta.get("clause"):
                return (row["id"],)
            return (
                meta.get("file_name"),
                meta.get("article"),
                meta["clause"],
                0 if meta.get("article") else meta.get("page", 0),
            )

        groups: Dict[Any, List[Dict[str, Any]]] = {}
        for row in rows:
            groups.setdefault(clause_key(row), []).append(row)

        selected = []
        seen = set()
        for row in ranked:
            key = clause_key(row)
            if key in seen:
                continue
            siblings = sorted(groups[key], key=lambda item: item["metadata"].get("chunk_index", 0))
            meta = row["metadata"]
            if meta.get("clause") and len(siblings) > 1:
                header = "\n".join(
                    dict.fromkeys(
                        meta.get(field, "")
                        for field in ("article", "section", "clause")
                        if meta.get(field)
                    )
                )
                bodies = []
                for sibling in siblings:
                    sibling_meta = sibling["metadata"]
                    prefix = "\n".join(
                        dict.fromkeys(
                            sibling_meta.get(field, "")
                            for field in ("article", "section", "clause")
                            if sibling_meta.get(field)
                        )
                    )
                    body = sibling["text"].removeprefix(prefix).strip()
                    if body and body != meta["clause"] and body not in bodies:
                        bodies.append(body)
                expanded = "\n\n".join([header, *bodies])
                if len(expanded) <= 4000:
                    pages = [item["metadata"].get("page", 0) for item in siblings]
                    row = {
                        **row,
                        "text": expanded,
                        "metadata": {
                            **meta,
                            "page": min(pages),
                            "page_end": max(pages),
                        },
                    }
                else:
                    key = (row["id"],)
            seen.add(key)
            selected.append(row)
            if len(selected) == k:
                break
        return selected

    def verify_vector_search(
        self,
        sample_query: str = "Sinh viên bị cảnh báo học tập mức 2 được đăng ký tối đa bao nhiêu tín chỉ?",
    ) -> Dict[str, Any]:
        """Verify live MongoDB ``$vectorSearch`` and hybrid retrieval end-to-end."""
        total_chunks = self.collection.count_documents({})
        index_state = self.get_vector_index_status()
        semantic_ranks, mode = self._vector_search(sample_query, limit=4)
        hybrid_hits = self.similarity_search(sample_query, k=4)
        ok = (
            total_chunks > 0
            and index_state.get("status") == "ready"
            and mode == "mongodb_vector_search"
            and len(semantic_ranks) > 0
            and len(hybrid_hits) > 0
        )
        return {
            "ok": ok,
            "total_chunks": total_chunks,
            "index_status": index_state,
            "vector_search_mode": mode,
            "vector_search_hits": len(semantic_ranks),
            "hybrid_hits": len(hybrid_hits),
            "top_hybrid_ids": [hit["id"] for hit in hybrid_hits],
            "error": self._last_vector_search_error,
        }

    def get_stats(self) -> Dict[str, Any]:
        """Lấy thống kê trạng thái hiện tại của Vector Store trong MongoDB.

        Chỉ mục hỏng không được làm hỏng cả /api/rag/status: trả ``error`` để
        giao diện vẫn hiển thị được trạng thái mô hình. Không trả URI hay thông
        tin kết nối nhạy cảm vì endpoint này công khai.
        """
        try:
            count = self.collection.count_documents({})
        except Exception as exc:
            print(f"[VectorStoreManager] Không đọc được chỉ mục MongoDB: {exc}")
            return {
                "collection_name": self.collection_name,
                "storage_backend": "mongodb",
                "total_chunks": 0,
                "indexed_sources": [],
                "vector_index_name": self.vector_index_name,
                "vector_search_status": "error",
                "embedding_model": getattr(self.embedder, "model_name", EMBEDDING_MODEL_NAME),
                "embedding_dimensions": int(getattr(self.embedder, "dimensions", EMBEDDING_DIMENSIONS)),
                "error": "index_unavailable",
            }

        sources: List[str] = []
        if count > 0:
            try:
                sources = [
                    str(item)
                    for item in self.collection.distinct("metadata.source")
                    if item
                ]
            except Exception:
                try:
                    sources = sorted(
                        {
                            str((doc.get("metadata") or {}).get("source", ""))
                            for doc in self.collection.find({}, {"metadata.source": 1})
                            if (doc.get("metadata") or {}).get("source")
                        }
                    )
                except Exception:
                    sources = []

        index_info = self.get_vector_index_status()
        return {
            "collection_name": self.collection_name,
            "storage_backend": "mongodb",
            "total_chunks": count,
            "indexed_sources": sorted(sources),
            "vector_index_name": self.vector_index_name,
            "vector_search_status": index_info.get("status", "unknown"),
            "embedding_model": getattr(self.embedder, "model_name", EMBEDDING_MODEL_NAME),
            "embedding_dimensions": int(getattr(self.embedder, "dimensions", EMBEDDING_DIMENSIONS)),
        }


vector_store = VectorStoreManager()
