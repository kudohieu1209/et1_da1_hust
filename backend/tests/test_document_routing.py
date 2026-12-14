import unittest
from unittest import mock

from app.rag.document_loader import DOCUMENT_DISPLAY_NAMES, document_loader
from app.rag.gemini_service import clean_display_source
from app.rag.vector_store import (
    HEADING_INTENT_BOOST,
    VectorStoreManager,
    heading_intent_boost,
    lexical_text,
    preferred_document_types,
)


def _manager(rows, semantic_order):
    manager = object.__new__(VectorStoreManager)
    manager._database = None
    manager.collection_name = "rag_chunks"
    manager.vector_index_name = "rag_chunks_vector_index"
    manager.embedder = mock.Mock()
    manager.embedder.embed_query.return_value = [0.0] * 384
    manager._indexes_ensured = True
    manager._corpus_cache = None
    manager._last_vector_search_error = None
    manager.collection = mock.Mock()
    manager.collection.count_documents.return_value = len(rows)
    manager.collection.find.return_value = [
        {"_id": row[0], "text": row[1], "metadata": row[2]} for row in rows
    ]
    manager.collection.aggregate.return_value = [
        {"_id": identifier, "score": 1.0 / idx} for idx, identifier in enumerate(semantic_order, 1)
    ]
    return manager


class PreferredTypeTests(unittest.TestCase):
    def test_topics_map_to_their_document_types(self):
        cases = {
            "Sinh viên K71 cần chứng chỉ TOEIC bao nhiêu?": {"language_regulation"},
            "Hạn rút học phần học kỳ 1 là khi nào?": {"academic_calendar"},
            "Bị cảnh báo học tập mức 2 thì sao?": {"academic_regulation"},
        }
        for query, expected in cases.items():
            with self.subTest(query=query):
                self.assertEqual(preferred_document_types(query), expected)


class LexicalTextTests(unittest.TestCase):
    SOURCE = "Quy định Học bổng Trần Đại Nghĩa"

    def test_article_chunk_gains_missing_document_name_words(self):
        row = {"text": "Học bổng có 2 mức.", "metadata": {"source": self.SOURCE, "title": "Điều 8. Mức Học bổng"}}
        self.assertEqual(lexical_text(row).splitlines()[0], "Quy định Trần Đại Nghĩa")

    def test_name_already_in_chunk_is_not_repeated(self):
        row = {"text": "Hội đồng xét Học bổng Trần Đại Nghĩa theo quy định.", "metadata": {"source": self.SOURCE}}
        self.assertEqual(lexical_text(row).splitlines()[0], "")


class HeadingIntentTests(unittest.TestCase):
    def test_level_question_prefers_level_heading(self):
        metadata = {"article": "Điều 8. Mức Học bổng"}
        self.assertEqual(
            heading_intent_boost("Học bổng Trần Đại Nghĩa có những mức nào?", metadata),
            HEADING_INTENT_BOOST,
        )

    def test_unrelated_heading_is_not_boosted(self):
        metadata = {"article": "Điều 13. Hội đồng xét học bổng"}
        self.assertEqual(
            heading_intent_boost("Học bổng Trần Đại Nghĩa có những mức nào?", metadata),
            1.0,
        )

    def test_conditions_and_application_headings_are_supported(self):
        self.assertEqual(
            heading_intent_boost("Điều kiện nhận học bổng là gì?", {"section": "Tiêu chuẩn xét cấp"}),
            HEADING_INTENT_BOOST,
        )
        self.assertEqual(
            heading_intent_boost("Hồ sơ đăng ký gồm gì?", {"article": "Điều 9. Hồ sơ đăng ký"}),
            HEADING_INTENT_BOOST,
        )


class NewDocumentIndexTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.chunks = document_loader.load_all_chunks()

    def _metadata(self, file_name):
        return [chunk.metadata for chunk in self.chunks if chunk.metadata["file_name"] == file_name]

    def test_new_documents_are_indexed_with_type_and_display_name(self):
        expected = {
            "quy_dinh_ngoai_ngu_k71_verified.md": "language_regulation",
            "ke_hoach_nam_hoc_2026_2027_verified.md": "academic_calendar",
        }
        for file_name, document_type in expected.items():
            with self.subTest(file_name=file_name):
                metadata = self._metadata(file_name)
                self.assertTrue(metadata)
                self.assertEqual({meta["document_type"] for meta in metadata}, {document_type})
                self.assertEqual({meta["source"] for meta in metadata}, {DOCUMENT_DISPLAY_NAMES[file_name]})

    def test_hand_transcribed_calendar_cites_pdf_page_one(self):
        # The editorial note before the first page heading has no PDF page.
        pages = {chunk.metadata["page"] for chunk in self.chunks
                 if chunk.metadata["file_name"] == "ke_hoach_nam_hoc_2026_2027_verified.md" and "Tuần" in chunk.text}
        self.assertEqual(pages, {1})


class DisplaySourceTests(unittest.TestCase):
    def test_new_file_and_unmapped_display_name_are_supported(self):
        self.assertEqual(clean_display_source("nguon_moi.md"), "Nguon Moi")
        self.assertEqual(clean_display_source("Thông báo mới"), "Thông báo mới")

    def test_display_names_pass_through_unchanged(self):
        name = DOCUMENT_DISPLAY_NAMES["quy_dinh_ngoai_ngu_k71_verified.md"]
        self.assertEqual(clean_display_source(name), name)

    def test_file_names_map_to_display_names(self):
        self.assertEqual(clean_display_source("ke_hoach_nam_hoc_2026_2027_verified.md"),
                         DOCUMENT_DISPLAY_NAMES["ke_hoach_nam_hoc_2026_2027_verified.md"])


if __name__ == "__main__":
    unittest.main()
