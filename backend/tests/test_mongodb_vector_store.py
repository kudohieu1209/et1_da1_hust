"""Tests for MongoDB-backed VectorStoreManager, ONNX embedder, and zero ChromaDB usage."""

from __future__ import annotations

import sys
import unittest
from unittest import mock

import mongomock
import numpy as np
from pymongo.errors import OperationFailure

from app.rag.document_loader import DocumentChunk
from app.rag.embeddings import LocalMiniLMEmbedder
from app.rag.rag_engine import RAGEngine
from app.rag.vector_store import VectorStoreManager, vector_search_index_definition


class _StubEmbedder:
    model_name = "all-MiniLM-L6-v2"
    dimensions = 384

    def embed_texts(self, texts):
        out = []
        for idx, _ in enumerate(texts):
            vec = [0.0] * self.dimensions
            vec[idx % self.dimensions] = 1.0
            out.append(vec)
        return out

    def embed_query(self, text):
        vec = [0.0] * self.dimensions
        vec[0] = 1.0
        return vec


class MongoVectorStoreTests(unittest.TestCase):
    def test_no_chromadb_dependency_in_runtime_modules(self):
        with mock.patch.dict(sys.modules, {"chromadb": None}):
            import importlib
            import app.rag.embeddings as emb_mod
            import app.rag.vector_store as vs_mod

            importlib.reload(emb_mod)
            importlib.reload(vs_mod)
        self.assertNotIn("chromadb", [m.split(".")[0] for m in sys.modules if sys.modules[m] is not None and m.startswith("chromadb")])

    def test_local_minilm_embedder_produces_384_dim_unit_vectors(self):
        embedder = LocalMiniLMEmbedder()
        vectors = embedder.embed_texts(
            [
                "Sinh viên bị cảnh báo học tập mức 2 được đăng ký tối đa 14 tín chỉ.",
                "Chuẩn đầu ra ngoại ngữ K71.",
            ]
        )
        self.assertEqual(len(vectors), 2)
        for vec in vectors:
            self.assertEqual(len(vec), 384)
            self.assertAlmostEqual(float(np.linalg.norm(vec)), 1.0, places=4)

    def test_vector_index_definition_matches_384_dim_cosine(self):
        defn = vector_search_index_definition()
        vector_field = next(f for f in defn["fields"] if f["type"] == "vector")
        self.assertEqual(vector_field["path"], "embedding")
        self.assertEqual(vector_field["numDimensions"], 384)
        self.assertEqual(vector_field["similarity"], "cosine")
        filter_paths = {f["path"] for f in defn["fields"] if f["type"] == "filter"}
        self.assertEqual(filter_paths, {"document_type", "education_level", "file_name"})

    def test_incremental_sync_and_stale_chunk_cleanup(self):
        database = mongomock.MongoClient()["rag_sync_test"]
        embedder = _StubEmbedder()
        manager = VectorStoreManager(database=database, embedder=embedder)

        chunks_v1 = [
            DocumentChunk(
                "Nội dung điều 19 quy chế đào tạo đại học.",
                {"source": "Quy chế 2025", "file_name": "qc.md", "chunk_index": 0, "file_hash": "h1", "document_type": "academic_regulation"},
            ),
            DocumentChunk(
                "Nội dung điều 20 quy chế đào tạo đại học.",
                {"source": "Quy chế 2025", "file_name": "qc.md", "chunk_index": 1, "file_hash": "h1", "document_type": "academic_regulation"},
            ),
        ]
        with mock.patch("app.rag.vector_store.document_loader.load_all_chunks", return_value=chunks_v1):
            res1 = manager.sync_documents(ensure_index=False)
        self.assertEqual(res1["updated_chunks"], 2)
        self.assertEqual(res1["unchanged_chunks"], 0)
        self.assertEqual(database["rag_chunks"].count_documents({}), 2)

        # Second sync with identical file_hash skips re-embedding.
        with mock.patch("app.rag.vector_store.document_loader.load_all_chunks", return_value=chunks_v1), \
                mock.patch.object(embedder, "embed_texts", side_effect=AssertionError("Should not re-embed unchanged")):
            res2 = manager.sync_documents(ensure_index=False)
        self.assertEqual(res2["updated_chunks"], 0)
        self.assertEqual(res2["unchanged_chunks"], 2)

        # Updating chunk 0 and removing chunk 1 deletes stale chunk.
        chunks_v2 = [
            DocumentChunk(
                "Nội dung điều 19 đã cập nhật.",
                {"source": "Quy chế 2025", "file_name": "qc.md", "chunk_index": 0, "file_hash": "h2", "document_type": "academic_regulation"},
            )
        ]
        with mock.patch("app.rag.vector_store.document_loader.load_all_chunks", return_value=chunks_v2):
            res3 = manager.sync_documents(ensure_index=False)
        self.assertEqual(res3["updated_chunks"], 1)
        self.assertEqual(res3["deleted_chunks"], 1)
        self.assertEqual(database["rag_chunks"].count_documents({}), 1)

    def test_vector_search_pipeline_and_hybrid_ranking(self):
        manager = VectorStoreManager(embedder=_StubEmbedder())
        manager._indexes_ensured = True
        mock_col = mock.Mock()
        mock_col.count_documents.return_value = 2
        mock_col.find.return_value = [
            {
                "_id": "doc_a",
                "text": "Điều 19. Cảnh báo học tập mức 2 được đăng ký tối đa 14 tín chỉ.",
                "metadata": {
                    "source": "Quy chế đào tạo HUST 2025",
                    "file_name": "qc.md",
                    "article": "Điều 19. Cảnh báo học tập",
                    "document_type": "academic_regulation",
                    "education_level": "undergraduate",
                    "page": 19,
                },
            },
            {
                "_id": "doc_b",
                "text": "Điều 10. Đăng ký học phần thông thường.",
                "metadata": {
                    "source": "Quy chế đào tạo HUST 2025",
                    "file_name": "qc.md",
                    "article": "Điều 10. Đăng ký học phần",
                    "document_type": "academic_regulation",
                    "education_level": "undergraduate",
                    "page": 10,
                },
            },
        ]
        mock_col.aggregate.return_value = [{"_id": "doc_a", "score": 0.91}]
        manager.collection = mock_col

        results = manager.similarity_search("cảnh báo học tập mức 2 tối đa bao nhiêu tín chỉ?", k=2)
        self.assertEqual(results[0]["id"], "doc_a")
        pipeline = mock_col.aggregate.call_args[0][0]
        self.assertIn("$vectorSearch", pipeline[0])
        vs_stage = pipeline[0]["$vectorSearch"]
        self.assertEqual(vs_stage["path"], "embedding")
        self.assertEqual(len(vs_stage["queryVector"]), 384)
        self.assertEqual(pipeline[1]["$project"]["score"], {"$meta": "vectorSearchScore"})

    def test_unsupported_vector_search_reports_honest_status_and_falls_back_gracefully(self):
        database = mongomock.MongoClient()["unsupported_vs_test"]
        manager = VectorStoreManager(database=database, embedder=_StubEmbedder())
        database["rag_chunks"].insert_one(
            {
                "_id": "doc_1",
                "text": "Sinh viên K71 cần chứng chỉ tiếng Anh bậc 3.",
                "metadata": {
                    "source": "Quy định ngoại ngữ K71",
                    "file_name": "nn_k71.md",
                    "document_type": "language_regulation",
                    "education_level": "undergraduate",
                    "page": 3,
                },
            }
        )
        stats = manager.get_stats()
        self.assertEqual(stats["storage_backend"], "mongodb")
        self.assertEqual(stats["vector_search_status"], "unsupported")

        # Simulated OperationFailure in $vectorSearch still yields BM25 results without crash,
        # while verify_vector_search honestly marks ok=False.
        with mock.patch.object(database["rag_chunks"], "aggregate", side_effect=OperationFailure("no atlas search")):
            verify = manager.verify_vector_search("tiếng Anh K71")
        self.assertFalse(verify["ok"])
        self.assertEqual(verify["vector_search_mode"], "unavailable")
        self.assertEqual(verify["hybrid_hits"], 1)

    def test_rag_engine_local_extractive_fallback_preserves_citations(self):
        database = mongomock.MongoClient()["rag_fallback_test"]
        manager = VectorStoreManager(database=database, embedder=_StubEmbedder())
        database["rag_chunks"].insert_one(
            {
                "_id": "qc_19",
                "text": "Điều 19. Cảnh báo học tập\nSinh viên bị cảnh báo học tập mức 2 được đăng ký tối đa 14 tín chỉ.",
                "metadata": {
                    "source": "Quy chế đào tạo HUST 2025 (QĐ 5445/QĐ-ĐHBK)",
                    "file_name": "quy_che_dao_tao_2025_verified.md",
                    "title": "Điều 19. Cảnh báo học tập",
                    "article": "Điều 19. Cảnh báo học tập",
                    "document_type": "academic_regulation",
                    "education_level": "undergraduate",
                    "effective_period": "Từ năm học 2025-2026",
                    "source_url": "https://ctt.hust.edu.vn/example.pdf",
                    "page": 19,
                },
            }
        )
        from app.rag.gemini_service import GeminiService

        engine = RAGEngine()
        engine.vector_store = manager
        engine.gemini = GeminiService()
        engine.gemini.api_key = ""
        res = engine.query("Cảnh báo mức 2 được đăng ký tối đa bao nhiêu tín chỉ?", k=2)
        self.assertEqual(res["model_used"], "rag-knowledge-engine")
        self.assertTrue(res["sources"])
        self.assertEqual(res["sources"][0]["source_url"], "https://ctt.hust.edu.vn/example.pdf")
        self.assertEqual(res["retrieved_chunks"][0]["page"], 19)
        self.assertIn("trang PDF 19", res["reply"])
        self.assertIn("14 tín chỉ", res["reply"])


if __name__ == "__main__":
    unittest.main()
