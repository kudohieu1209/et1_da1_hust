import json
import tempfile
import unittest
from pathlib import Path

from app.rag.document_loader import DocumentLoader
from app.rag.lexical_search import bm25_scores


class DocumentTrustTests(unittest.TestCase):
    def test_only_explicitly_verified_text_and_pdf_sidecars_are_accepted(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "draft.md").write_text("# Draft\nNo approval", encoding="utf-8")
            (root / "approved.md").write_text("---\nrag_status: VERIFIED\n---\n# Approved", encoding="utf-8")
            (root / "blocked.md").write_text("---\nrag_status: UNVERIFIED\n---\n# Blocked", encoding="utf-8")
            (root / "draft.pdf").touch()
            (root / "approved.pdf").touch()
            (root / "approved.pdf.metadata.json").write_text(json.dumps({"rag_status": "VERIFIED"}), encoding="utf-8")
            self.assertEqual([p.name for p in DocumentLoader(root).get_document_files()], ["approved.md", "approved.pdf"])

    def test_article_context_continues_across_pages_without_indexing_page_numbers(self):
        text = ("## Trang PDF 8\nĐiều 5. Điểm học phần\n"
                "1. Đây là nội dung điều khoản đầu tiên, được giữ nguyên để tra cứu và dẫn nguồn.\n"
                "## Trang PDF 9\n9\n\n"
                "2. Đây là nội dung điều khoản thứ hai, được giữ nguyên để tra cứu và dẫn nguồn.")
        with tempfile.TemporaryDirectory() as directory:
            chunks = DocumentLoader(Path(directory))._structured_chunks(text)
        self.assertEqual(len(chunks), 2)
        self.assertEqual(chunks[1][1]["page"], 9)
        self.assertEqual(chunks[1][1]["article"], "Điều 5. Điểm học phần")

    def test_points_keep_wrapped_clause_context_and_education_scope(self):
        text = ("CHƯƠNG II\nĐÀO TẠO ĐẠI HỌC\nĐiều 15. Hạng tốt nghiệp\n"
                "2. Hạng tốt nghiệp của sinh viên giỏi trở lên sẽ bị\ngiảm một mức trong các trường hợp sau:\n"
                "a) Khối lượng phải học lại vượt quá 5% tổng số tín chỉ của chương trình.\n"
                "CHƯƠNG IV\nĐÀO TẠO THẠC SĨ\nĐiều 34. Tốt nghiệp thạc sĩ\n"
                "1. Học viên đáp ứng đầy đủ các điều kiện sau thì được xét công nhận tốt nghiệp.")
        with tempfile.TemporaryDirectory() as directory:
            chunks = DocumentLoader(Path(directory))._structured_chunks(text, "academic_regulation")
        point = next((content, metadata) for content, metadata in chunks if "a) Khối lượng" in content)
        self.assertIn("giảm một mức", point[0])
        self.assertEqual(point[1]["education_level"], "undergraduate")
        self.assertEqual(chunks[-1][1]["education_level"], "master")

    def _mock_vector_manager(self, docs, semantic_order):
        from unittest import mock
        from app.rag.vector_store import VectorStoreManager

        manager = VectorStoreManager()
        manager.embedder = mock.Mock()
        manager.embedder.embed_query.return_value = [0.0] * 384
        manager._indexes_ensured = True
        manager.collection = mock.Mock()
        manager.collection.count_documents.return_value = len(docs)
        manager.collection.find.return_value = docs
        manager.collection.aggregate.return_value = [
            {"_id": identifier, "score": 1.0 / rank}
            for rank, identifier in enumerate(semantic_order, 1)
        ]
        return manager

    def test_requested_graduate_scope_does_not_leak_into_student_queries(self):
        manager = self._mock_vector_manager(
            [
                {
                    "_id": "student",
                    "text": "Sinh viên bị buộc thôi học theo điều kiện đại học.",
                    "metadata": {"education_level": "undergraduate"},
                },
                {
                    "_id": "master",
                    "text": "Học viên thạc sĩ bị buộc thôi học theo các điều kiện sau.",
                    "metadata": {"education_level": "master"},
                },
            ],
            ["master", "student"],
        )
        self.assertEqual([row["id"] for row in manager.similarity_search("Sinh viên bị buộc thôi học khi nào?")], ["student"])
        self.assertEqual([row["id"] for row in manager.similarity_search("Học viên thạc sĩ bị buộc thôi học khi nào?")], ["master"])

    def test_programme_code_does_not_force_topic_questions_into_curriculum_documents(self):
        manager = self._mock_vector_manager(
            [
                {
                    "_id": "curriculum",
                    "text": "CTĐT ET1 năm 2023 có tổng 132 tín chỉ.",
                    "metadata": {"document_type": "curriculum", "effective_period": "2023"},
                },
                {
                    "_id": "language",
                    "text": "Sinh viên ET1 K71 cần TOEIC 500 để tốt nghiệp.",
                    "metadata": {"document_type": "language_regulation", "effective_period": "Từ K71"},
                },
            ],
            ["curriculum", "language"],
        )
        self.assertEqual(manager.similarity_search("Sinh viên ET1 K71 cần TOEIC bao nhiêu?")[0]["id"], "language")

    def test_retrieved_points_expand_to_complete_clause_and_keep_page_range(self):
        header = "Điều 15. Hạng tốt nghiệp\n2. Hạng giỏi bị giảm một mức khi:"
        common = {"file_name": "regulation.md", "article": "Điều 15. Hạng tốt nghiệp",
                  "clause": "2. Hạng giỏi bị giảm một mức khi:", "education_level": "undergraduate"}
        manager = self._mock_vector_manager(
            [
                {
                    "_id": "retake",
                    "text": header + "\n\na) Khối lượng học lại vượt quá 5% tổng số tín chỉ.",
                    "metadata": {**common, "chunk_index": 1, "page": 16},
                },
                {
                    "_id": "discipline",
                    "text": header + "\n\nb) Sinh viên đã chịu kỷ luật từ cảnh cáo trở lên.",
                    "metadata": {**common, "chunk_index": 2, "page": 17},
                },
            ],
            ["retake", "discipline"],
        )
        result = manager.similarity_search("Học lại nhiều có bị giảm hạng tốt nghiệp không?")
        self.assertEqual(len(result), 1)
        self.assertIn("5%", result[0]["text"])
        self.assertIn("cảnh cáo", result[0]["text"])
        self.assertEqual(result[0]["metadata"]["page"], 16)
        self.assertEqual(result[0]["metadata"]["page_end"], 17)

    def test_bm25_distinguishes_single_letter_grades_and_nfd(self):
        import unicodedata
        docs = ["Điểm R là điểm miễn học.", "Điểm W là điểm rút đăng ký học phần."]
        scores = bm25_scores(unicodedata.normalize("NFD", "Điểm W có nghĩa gì?"), docs)
        self.assertGreater(scores[1], scores[0])

    def test_revoking_all_sources_removes_stale_index_entries(self):
        from unittest import mock
        import mongomock
        from app.rag.vector_store import VectorStoreManager

        database = mongomock.MongoClient()["trust_test"]
        manager = VectorStoreManager(database=database)
        manager.collection.insert_many([
            {"_id": "old-1", "text": "x", "metadata": {}},
            {"_id": "old-2", "text": "y", "metadata": {}},
        ])
        from app.rag.vector_store import UnsafeSyncError

        with mock.patch("app.rag.vector_store.document_loader.load_all_chunks", return_value=[]):
            # An empty source must never silently wipe the index.
            with self.assertRaises(UnsafeSyncError):
                manager.sync_documents()
            self.assertEqual(manager.collection.count_documents({}), 2)
            # Revocation is applied only when explicitly allowed.
            res = manager.sync_documents(allow_prune=True)
        self.assertEqual(res["status"], "empty")
        self.assertEqual(res["deleted_chunks"], 2)
        self.assertEqual(manager.collection.count_documents({}), 0)


if __name__ == "__main__":
    unittest.main()
