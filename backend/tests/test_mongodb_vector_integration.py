"""Live MongoDB Atlas integration tests (opt-in via RUN_LIVE_MONGO_TESTS=1).

Skipped automatically during offline CI / mongomock runs.
"""

from __future__ import annotations

import os
import unittest

from app.core.config import MONGODB_URI
from app.rag.vector_store import VectorStoreManager
from app.services.academic_migration import verify_academic_migration
from app.services.curriculum_repository import CurriculumRepository
from app.services.mongo_client import get_mongo_database
from app.services.program_catalog import ProgramCatalog


@unittest.skipUnless(
    os.getenv("RUN_LIVE_MONGO_TESTS") == "1" and bool(MONGODB_URI),
    "Set RUN_LIVE_MONGO_TESTS=1 with MONGODB_URI configured to run live Atlas Vector Search tests.",
)
class LiveMongoVectorIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        get_mongo_database.cache_clear()
        cls.database = get_mongo_database()
        cls.vector_store = VectorStoreManager(database=cls.database)

    def test_academic_collections_are_migrated_and_verified(self):
        report = verify_academic_migration(self.database)
        self.assertTrue(report["ok"], report["errors"])
        repo = CurriculumRepository(database=self.database)
        self.assertEqual(len(repo.list_programs()), 18)
        catalog = ProgramCatalog(database=self.database)
        self.assertEqual(len(catalog.list()), 68)

    def test_live_atlas_vector_search_index_is_ready_and_queryable(self):
        report = self.vector_store.verify_vector_search()
        self.assertTrue(report["ok"], report)
        self.assertEqual(report["index_status"]["status"], "ready")
        self.assertEqual(report["vector_search_mode"], "mongodb_vector_search")
        self.assertGreaterEqual(report["vector_search_hits"], 1)
        self.assertGreaterEqual(report["hybrid_hits"], 1)

    def test_live_hybrid_retrieval_queries_across_document_types(self):
        cases = (
            ("Sinh viên K71 cần chứng chỉ TOEIC bao nhiêu?", "Quy định ngoại ngữ từ K71"),
            ("Hạn rút học phần học kỳ 1 năm học 2026-2027 là khi nào?", "Khung kế hoạch năm học 2026-2027"),
            ("Chương trình ET1 2023 cần bao nhiêu tín chỉ?", "ET1–2023"),
        )
        for query, expected_source_fragment in cases:
            with self.subTest(query=query):
                hits = self.vector_store.similarity_search(query, k=3)
                self.assertTrue(hits)
                self.assertIn(expected_source_fragment, hits[0]["metadata"]["source"])


if __name__ == "__main__":
    unittest.main()
