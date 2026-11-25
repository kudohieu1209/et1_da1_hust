import hashlib
import json
import os
import re
import tempfile
import threading
from datetime import date
from pathlib import Path
from typing import List, Dict, Any, Optional

from app.core.config import RAG_VECTOR_SEARCH, VECTOR_DB_DIR
from app.rag.document_loader import document_loader
from app.rag.lexical_search import bm25_scores, prepare_bm25_index, tokenize

# Strong enough that a topical document (e.g. a fee table) outranks another
# document type that merely repeats the programme names in the question.
PREFERRED_TYPE_BOOST = 1.5
HEADING_INTENT_BOOST = 1.6

def embedding_identity() -> Dict[str, str]:
    # Read class constants without constructing/loading the ONNX model.
    # Only hybrid manifest checks call this function.
    import chromadb
    from chromadb.utils.embedding_functions import ONNXMiniLM_L6_V2

    return {"model": ONNXMiniLM_L6_V2.MODEL_NAME,
            "revision": ONNXMiniLM_L6_V2._MODEL_SHA256,
            "chromadb_version": chromadb.__version__}


# Topic keywords -> document types whose chunks get a ranking boost. Several
# topics may match one question (e.g. scholarship conditions on conduct score).
TOPIC_DOCUMENT_TYPES = (
    (("miễn giảm", "miễn, giảm", "giảm học phí", "hỗ trợ chi phí học tập"), {"tuition_support_regulation"}),
    (("học phí",), {"tuition_decision"}),
    (("khuyến khích học tập", "kkht"), {"student_handbook"}),
    (("ngoại ngữ", "tiếng anh", "toeic", "ielts", "toefl", "vstep", "aptis"), {"language_regulation"}),
    (("rèn luyện", "drl"), {"conduct_regulation"}),
    (("kỷ luật", "khen thưởng", "công tác sinh viên", "nghĩa vụ của sinh viên", "quyền của sinh viên"),
     {"student_affairs_regulation"}),
    (("kế hoạch năm học", "lịch năm học", "rút học phần", "rút bớt", "nghỉ tết", "tuần thi",
      "khai giảng", "bắt đầu học kỳ", "kết thúc học kỳ", "lịch thi"), {"academic_calendar"}),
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
    missing = [word for word in re.findall(r"[^\W_]+", metadata.get("source", ""))
               if word.lower() not in present]
    return f"{' '.join(missing)}\n{body}"


def preferred_document_types(query: str) -> set:
    """Document types a question is about; quy chế đào tạo when no topic matches."""
    lowered = query.lower()
    types = set()
    for keywords, document_types in TOPIC_DOCUMENT_TYPES:
        if any(re.search(rf"\b{re.escape(keyword)}\b", lowered) for keyword in keywords):
            types |= document_types
    if "tuition_support_regulation" in types:
        # "miễn giảm học phí" is about exemptions, not the fee schedule.
        types.discard("tuition_decision")
    if re.search(r"\b(?:rút\s+học\s+phần|rút\s+bớt|rút\s+môn)\b", lowered) and re.search(
        r"\b(?:học\s+phí|hoàn|đóng|nộp|tiền|điểm\s+w|quy\s+chế)\b", lowered
    ):
        # Withdrawal fee rules (e.g. 50% within 7 weeks) live in Quy chế đào tạo Điều 9.
        types.discard("tuition_decision")
        types.discard("academic_calendar")
        types.add("academic_regulation")
    elif "tuition_decision" in types and re.search(r"\b(?:học\s+lại|lớp\s+rút\s+gọn|đình\s+chỉ|muộn)\b", lowered):
        types.add("academic_regulation")
    if re.search(r"\bhọc bổng\b", lowered):
        # The handbook summarises every scholarship and governs KKHT, the one
        # meant when none is named; dedicated rules hold the named ones.
        types.add("student_handbook")
        if re.search(r"\b(trần đại nghĩa|tđn|trao đổi)\b", lowered):
            types.add("scholarship_regulation")
        # Discipline or conduct terms here are eligibility conditions, which
        # the scholarship documents themselves state.
        types -= {"student_affairs_regulation", "conduct_regulation"}
    return types or {"academic_regulation"}


def requested_academic_year(query: str, today: Optional[date] = None) -> str:
    """The academic year named in the query, else the one in progress (starts in August)."""
    match = re.search(r"\b(20\d{2})\s*[-–/]\s*(20\d{2})\b", query)
    if match:
        return f"{match.group(1)}-{match.group(2)}"
    today = today or date.today()
    start = today.year if today.month >= 8 else today.year - 1
    return f"{start}-{start + 1}"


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


class VectorStoreManager:
    vector_search = RAG_VECTOR_SEARCH
    _bm25_rows = None
    _hybrid_rows = None
    _bm25_cache = None  # (chữ ký kho, chỉ mục): gán một lần để không bao giờ lệch nhau
    _cached_stats = None
    _sync_lock = threading.RLock()
    _UUID_DIR_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

    @property
    def mode(self) -> str:
        return "hybrid" if self.vector_search == "on" else "bm25_only"

    def __init__(self, persist_dir: Path = VECTOR_DB_DIR, *, vector_search: str = RAG_VECTOR_SEARCH):
        self.persist_dir = Path(persist_dir)
        self.vector_search = vector_search
        self.collection_name = "hust_documents"
        self.client = None
        self.collection = None
        self._bm25_rows = None
        self._hybrid_rows = None
        self._bm25_cache = None
        self._cached_stats = None
        self._sync_lock = threading.RLock()
        if self.vector_search == "on":
            self._init_client()

    @staticmethod
    def _rows_signature(rows: List[Dict[str, Any]]) -> int:
        """Đủ mọi thứ lexical_text dùng, của mọi chunk, theo đúng thứ tự."""
        return hash(tuple(
            (row["id"], row["text"], row["metadata"].get("title", ""), row["metadata"].get("source", ""))
            for row in rows
        ))

    def _cleanup_orphan_segments(self) -> None:
        db_path = self.persist_dir / "chroma.sqlite3"
        if not db_path.exists():
            return
        try:
            import contextlib
            import shutil
            import sqlite3
            with contextlib.closing(sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)) as conn:
                rows = conn.execute("SELECT id FROM segments").fetchall()
            active_ids = {str(row[0]).lower() for row in rows if row and row[0]}
            if not active_ids:
                return
            for child in self.persist_dir.iterdir():
                if child.is_dir() and self._UUID_DIR_RE.fullmatch(child.name.lower()):
                    if child.name.lower() not in active_ids:
                        shutil.rmtree(child, ignore_errors=True)
        except Exception:
            pass

    def _init_client(self):
        if self.vector_search == "off":
            return
        try:
            import chromadb
            from chromadb.config import Settings

            self.persist_dir.mkdir(parents=True, exist_ok=True)
            self.client = chromadb.PersistentClient(
                path=str(self.persist_dir),
                settings=Settings(anonymized_telemetry=False)
            )
            self.collection = self.client.get_or_create_collection(
                name=self.collection_name,
                metadata={"description": "Kho tri thức quy chế đào tạo và sổ tay sinh viên HUST"}
            )
            print(f"[VectorStoreManager] Đã kết nối ChromaDB tại {self.persist_dir}. Tổng chunks hiện có: {self.collection.count()}")
        except Exception as e:
            print(f"[VectorStoreManager] Lỗi khởi tạo ChromaDB: {e}")

    @staticmethod
    def _chunk_rows(chunks) -> List[Dict[str, Any]]:
        documents = []
        metadatas = []
        ids = []

        for c in chunks:
            meta = c.metadata
            chunk_id = f"{meta['file_name']}_chunk_{meta['chunk_index']}"
            documents.append(c.text)
            # ChromaDB metadata chỉ chấp nhận str, int, float, bool
            clean_meta = {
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
            metadatas.append(clean_meta)
            ids.append(chunk_id)

        if len(set(ids)) != len(ids):
            raise ValueError("Duplicate chunk IDs in approved corpus")
        return [{"id": identifier, "text": text, "metadata": meta}
                for identifier, text, meta in zip(ids, documents, metadatas)]

    def sync_documents(self, force: bool = False) -> Dict[str, Any]:
        """
        Đồng bộ tài liệu từ data/documents vào ChromaDB Vector Store.
        Tự động nạp các chunks mới hoặc cập nhật khi có thay đổi.
        """
        with self._sync_lock:
            self._cached_stats = None
            if self.vector_search == "off":
                # Precompute BM25 bags/IDF once on sync so queries avoid re-tokenizing the corpus.
                rows = self._chunk_rows(document_loader.load_all_chunks())
                self._bm25_rows = rows
                self._bm25_cache = (self._rows_signature(rows),
                                    prepare_bm25_index([lexical_text(row) for row in rows]))
                print(f"RAG: chế độ chỉ BM25 ({len(rows)} chunks).")
                return {"status": "success", "mode": self.mode,
                        "synced_chunks": len(rows), "total_chunks": len(rows),
                        "sources": sorted({row["metadata"]["source"] for row in rows})}

            if not self.collection:
                self._init_client()

            chunks = document_loader.load_all_chunks()
            if not chunks:
                self._manifest_path.unlink(missing_ok=True)
                self._bm25_cache = None
                self._hybrid_rows = None
                if self.collection:
                    existing_ids = self.collection.get(include=[]).get("ids", [])
                    if existing_ids:
                        self.collection.delete(ids=existing_ids)
                return {"status": "empty", "message": "Không tìm thấy tài liệu nào trong data/documents/", "count": 0}

            rows = self._chunk_rows(chunks)
            ids = [row["id"] for row in rows]
            documents = [row["text"] for row in rows]
            metadatas = [row["metadata"] for row in rows]
            manifest = self._corpus_manifest(ids, documents, metadatas)
            current_count = self.collection.count() if self.collection else 0
            if not force and current_count == len(ids) and self._read_manifest() == manifest:
                self._hybrid_rows = (id(self.collection), len(rows), list(rows))
                self._bm25_cache = (self._rows_signature(rows),
                                    prepare_bm25_index([lexical_text(row) for row in rows]))
                print(f"[VectorStoreManager] Index khớp, bỏ qua đồng bộ: {current_count} chunks.")
                return {"status": "skipped", "synced_chunks": 0, "total_chunks": current_count}

            # Invalidate before mutations: a partially failed sync must never leave
            # an old manifest that could incorrectly approve the index later.
            self._manifest_path.unlink(missing_ok=True)
            self._bm25_cache = None
            self._hybrid_rows = None
            if force and self.client:
                self.client.delete_collection(self.collection_name)
                self.collection = self.client.get_or_create_collection(
                    name=self.collection_name,
                    metadata={"description": "Kho tri thức quy chế đào tạo và sổ tay sinh viên HUST"},
                )
                print("[VectorStoreManager] Đã làm mới collection cho kho tri thức môn học.")

            # Batch upsert vào ChromaDB (mỗi batch tối đa 200 chunks)
            batch_size = 100
            for i in range(0, len(ids), batch_size):
                end = i + batch_size
                self.collection.upsert(
                    ids=ids[i:end],
                    documents=documents[i:end],
                    metadatas=metadatas[i:end]
                )

            # Giữ collection là bản phản chiếu chính xác của thư mục documents:
            # xóa chunk cũ khi file bị xóa hoặc số chunk giảm sau khi biên tập.
            existing = self.collection.get(include=[])
            stale_ids = sorted(set(existing.get("ids", [])) - set(ids))
            if stale_ids:
                self.collection.delete(ids=stale_ids)
                print(f"[VectorStoreManager] Đã xóa {len(stale_ids)} chunks cũ không còn trong nguồn.")

            new_total = self.collection.count()
            if new_total != len(ids):
                raise RuntimeError("Vector index count differs from approved corpus")
            if force:
                self._cleanup_orphan_segments()
            self._hybrid_rows = (id(self.collection), len(rows), list(rows))
            self._bm25_cache = (self._rows_signature(rows),
                                prepare_bm25_index([lexical_text(row) for row in rows]))
            self._write_manifest(manifest)
            print(f"[VectorStoreManager] Đồng bộ thành công {len(ids)} chunks vào ChromaDB. Tổng hiện có: {new_total}")

            return {
                "status": "success",
                "synced_chunks": len(ids),
                "total_chunks": new_total,
                "sources": list(set([m["source"] for m in metadatas]))
            }

    @property
    def _manifest_path(self) -> Path:
        return self.persist_dir / "corpus_manifest.json"

    @staticmethod
    def _corpus_manifest(ids, documents, metadatas) -> Dict[str, Any]:
        # Stable across loader order, metadata key order and deployment paths.
        identity = embedding_identity()
        payload = {"embedding": identity,
                   "chunks": sorted(zip(ids, documents, metadatas), key=lambda row: row[0])}
        encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True,
                             separators=(",", ":")).encode("utf-8")
        return {"schema_version": 1, "embedding": identity,
                "chunk_count": len(ids), "corpus_sha256": hashlib.sha256(encoded).hexdigest()}

    def _read_manifest(self):
        try:
            return json.loads(self._manifest_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def _write_manifest(self, manifest):
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=self.persist_dir,
                                             prefix="corpus_manifest-", suffix=".tmp", delete=False) as output:
                temporary = Path(output.name)
                json.dump(manifest, output, ensure_ascii=False, sort_keys=True)
                output.write("\n")
            temporary.replace(self._manifest_path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def similarity_search(self, query: str, k: int = 4) -> List[Dict[str, Any]]:
        """Combine BM25 scores and vector ranks within the requested academic scope."""
        if k <= 0:
            return []
        with self._sync_lock:
            if self.vector_search == "off":
                if self._bm25_rows is None:
                    self.sync_documents()
                source_rows = self._bm25_rows or []
                collection_ref = None
            else:
                if not self.collection or self.collection.count() == 0:
                    self.sync_documents()
                if not self.collection:
                    return []
                collection_ref = self.collection
                count = collection_ref.count()
                cached = self._hybrid_rows
                if cached is not None and cached[0] == id(collection_ref) and cached[1] == count:
                    source_rows = cached[2]
                else:
                    corpus = collection_ref.get(include=["documents", "metadatas"])
                    source_rows = [
                        {"id": identifier, "text": document, "metadata": metadata or {}}
                        for identifier, document, metadata in zip(corpus["ids"], corpus["documents"], corpus["metadatas"])
                    ]
                    self._hybrid_rows = (id(collection_ref), len(source_rows), source_rows)
            # Ranking annotates rows: keep the cached corpus unchanged.
            rows = [dict(row) for row in source_rows]

            search_query = query.replace("cảnh cáo học tập", "cảnh báo học tập")
            # The active supported curricula are bachelor's programmes. Explicit
            # graduate-level questions and article numbers override that default.
            requested_level = next((level for term, level in (
                ("thạc sĩ", "master"), ("tiến sĩ", "doctorate"), ("nghiên cứu sinh", "doctorate"),
                ("kỹ sư", "engineer"), ("sau đại học", "postgraduate"),
                ("vừa làm vừa học", "continuing"), ("đào tạo thường xuyên", "continuing"),
            ) if term in query.lower()), "undergraduate")
            allowed_levels = {"general", requested_level}
            if requested_level in {"master", "doctorate"}:
                allowed_levels.add("postgraduate")
            search_query = re.sub("cử nhân", "đại học", search_query, flags=re.I)
            if "học bổng" in search_query.lower():
                search_query = re.sub(r"loại A\b", "loại xuất sắc", search_query, flags=re.I)
                search_query = re.sub(r"loại B\b", "loại giỏi", search_query, flags=re.I)
                search_query = re.sub(r"loại C\b", "loại khá", search_query, flags=re.I)
            if not rows:
                return []
            signature = self._rows_signature(rows)
            cache = self._bm25_cache
            if cache is None or cache[0] != signature:
                cache = (signature, prepare_bm25_index([lexical_text(row) for row in rows]))
                self._bm25_cache = cache
            lexical = bm25_scores(search_query, [], index=cache[1])
            lexical_order = sorted(range(len(rows)), key=lambda index: lexical[index], reverse=True)
            lexical_ranks = {rows[index]["id"]: rank for rank, index in enumerate(lexical_order, 1) if lexical[index] > 0}
            semantic_ranks = {}
            if self.vector_search == "on" and collection_ref is not None:
                try:
                    semantic = collection_ref.query(query_texts=[search_query], n_results=min(k * 4, len(rows)))
                    semantic_ranks = {identifier: rank for rank, identifier in enumerate(semantic["ids"][0], 1)}
                except Exception as exc:
                    print(f"[VectorStoreManager] Vector search unavailable; using BM25: {type(exc).__name__}")
        years = set(re.findall(r"\b20\d{2}\b", query))
        codes = set(re.findall(r"\b[A-Z]{2,3}\d{4}[A-Z]?\b", query.upper()))
        articles = set(re.findall(r"điều\s+(\d+)\b", query.lower()))
        is_curriculum = bool(re.search(r"\bET\d\b|mô[ -]đun|mô đun|ctđt", query, re.I))
        preferred_types = preferred_document_types(query)
        academic_year = requested_academic_year(query)
        if preferred_types != {"academic_regulation"}:
            # A programme code identifies the student, not the document type.
            is_curriculum = False
        max_lexical = max(lexical) or 1
        ranked = []
        for index, row in enumerate(rows):
            identifier = row["id"]
            if identifier not in lexical_ranks and identifier not in semantic_ranks:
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
            if metadata.get("document_type") == "tuition_decision" and academic_year in metadata.get("effective_period", ""):
                # Fee decisions differ only by year; prefer the requested one.
                score *= 1.15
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
            return (meta.get("file_name"), meta.get("article"), meta["clause"],
                    0 if meta.get("article") else meta.get("page", 0))

        groups = {}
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
                header = "\n".join(dict.fromkeys(meta.get(field, "") for field in ("article", "section", "clause") if meta.get(field)))
                bodies = []
                for sibling in siblings:
                    sibling_meta = sibling["metadata"]
                    prefix = "\n".join(dict.fromkeys(sibling_meta.get(field, "") for field in ("article", "section", "clause") if sibling_meta.get(field)))
                    body = sibling["text"].removeprefix(prefix).strip()
                    if body and body != meta["clause"] and body not in bodies:
                        bodies.append(body)
                expanded = "\n\n".join([header, *bodies])
                if len(expanded) <= 4000:
                    pages = [item["metadata"].get("page", 0) for item in siblings]
                    row = {**row, "text": expanded, "metadata": {
                        **meta, "page": min(pages), "page_end": max(pages),
                    }}
                else:
                    key = (row["id"],)
            seen.add(key)
            selected.append(row)
            if len(selected) == k:
                break
        return selected

    def get_stats(self) -> Dict[str, Any]:
        """Lấy thống kê trạng thái hiện tại của Vector Store.

        Chỉ mục hỏng không được làm hỏng cả /api/rag/status: trả ``error`` để
        giao diện vẫn hiển thị được trạng thái mô hình. Không trả đường dẫn
        thư mục vì endpoint này công khai.
        """
        with self._sync_lock:
            if self.vector_search == "off":
                if self._bm25_rows is None:
                    self.sync_documents()
                return {"mode": self.mode, "collection_name": self.collection_name,
                        "total_chunks": len(self._bm25_rows),
                        "indexed_sources": sorted({row["metadata"]["source"] for row in self._bm25_rows})}

            try:
                if not self.collection:
                    self._init_client()
                count = self.collection.count() if self.collection else 0
            except Exception:
                self._init_client()
                try:
                    count = self.collection.count() if self.collection else 0
                except Exception as exc:
                    print(f"[VectorStoreManager] Không đọc được chỉ mục: {exc}")
                    return {
                        "mode": self.mode,
                        "collection_name": self.collection_name,
                        "total_chunks": 0,
                        "indexed_sources": [],
                        "error": "index_unavailable",
                    }

            cached = self._cached_stats
            if cached is not None and cached[0] == (self.mode, count):
                return dict(cached[1])

            sources = []
            if self.collection and count > 0:
                hybrid_cached = self._hybrid_rows
                if hybrid_cached is not None and hybrid_cached[0] == id(self.collection) and hybrid_cached[1] == count:
                    sources = list({row["metadata"].get("source", "") for row in hybrid_cached[2] if row.get("metadata")})
                else:
                    try:
                        sample = self.collection.get(include=["metadatas"])
                        if sample and "metadatas" in sample:
                            sources = list({m.get("source", "") for m in sample["metadatas"] if m})
                    except Exception:
                        pass

            stats = {
                "mode": self.mode,
                "collection_name": self.collection_name,
                "total_chunks": count,
                "indexed_sources": sorted(sources),
            }
            self._cached_stats = ((self.mode, count), stats)
            return dict(stats)

vector_store = VectorStoreManager()
