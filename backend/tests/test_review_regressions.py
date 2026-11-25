import json
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from app.core import hust_rules
from app.engine.improve_engine import course_improvement_engine
from app.engine.recommender import course_recommender
from app.models.schemas import CttHtmlParseRequest, DegreeAuditResponse
from app.rag.rag_engine import rag_engine
from app.rag.vector_store import VectorStoreManager
from app.services.chatbot_service import chatbot_service
from app.services.conversation_context import previous_focus, resolve_followup
from app.services.conversation_service import MongoConversationService
from app.services.ctt_service import ctt_parser
from app.services.curriculum_repository import CurriculumRepository
from app.services.data_loader import data_loader
from app.services.student_service import student_service
from testing_support import isolated_database


class SecurityAndMiddlewareTests(unittest.TestCase):
    def test_trusted_hosts_accepts_private_cidrs_and_rejects_public_spoof(self):
        from uvicorn.middleware.proxy_headers import _TrustedHosts

        trusted = _TrustedHosts("10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10,127.0.0.1,::1")
        self.assertIn("10.0.0.5", trusted)
        self.assertIn("100.64.0.10", trusted)
        self.assertNotIn("203.0.113.9", trusted)

    def test_cross_site_write_middleware_blocks_sec_fetch_site_and_form_types(self):
        import app.main as main_mod

        with mock.patch.object(main_mod.rag_engine, "sync_knowledge_base", return_value={"status": "skipped", "total_chunks": 0}):
            with TestClient(main_mod.app) as client:
                r1 = client.post(
                    "/api/auth/logout",
                    headers={"Sec-Fetch-Site": "cross-site"},
                )
                self.assertEqual(r1.status_code, 403)

                r2 = client.post(
                    "/api/auth/logout",
                    headers={"Referer": "https://evil.example/attack"},
                )
                self.assertEqual(r2.status_code, 403)

                r3 = client.post(
                    "/api/auth/logout",
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                    content="a=b",
                )
                self.assertEqual(r3.status_code, 403)

    def test_ctt_html_parse_request_requires_table_and_size_bound(self):
        with self.assertRaises(Exception):
            CttHtmlParseRequest(html_content="<div>no table here</div>")
        req = CttHtmlParseRequest(html_content="<table><tr><td>ET2030</td></tr></table>")
        self.assertIn("<table>", req.html_content)

    def test_ctt_parser_sanitizes_names_and_ignores_ungraded_in_cpa(self):
        html = """
        <table>
          <tr><td>Kỳ 20241</td></tr>
          <tr><td>ET3220</td><td>Điện tử\x00 số\n  1</td><td>3</td><td>A</td><td>9.0</td><td>9.5</td></tr>
          <tr><td>ET4230</td><td>Mạng máy tính</td><td>3</td><td></td></tr>
        </table>
        """
        parsed = ctt_parser.parse_transcript_html(html)
        self.assertEqual(parsed["transcript"][0]["name"], "Điện tử số 1")
        self.assertEqual(parsed["cpa"], 4.0)


class AcademicAndDataRulesTests(unittest.TestCase):
    def test_mil_and_fl113x_excluded_from_cpa_and_improvements(self):
        cur_repo = CurriculumRepository()
        et1 = cur_repo.get("ET1", "2023")
        excluded = hust_rules.non_cpa_course_codes(et1)
        self.assertIn("FL1131", excluded)
        transcript = [
            {"code": "MIL1110", "name": "QP1", "credits": 3, "letter_grade": "D", "numeric_grade": 1.0, "is_passed": True},
            {"code": "FL1131", "name": "TA1", "credits": 4, "letter_grade": "D", "numeric_grade": 1.0, "is_passed": True},
            {"code": "ET3220", "name": "ĐTS", "credits": 3, "letter_grade": "A", "numeric_grade": 4.0, "is_passed": True},
        ]
        best = hust_rules.best_attempts(transcript, excluded_codes=excluded)
        cpa, _, credits = hust_rules.cpa_from_attempts(best)
        self.assertEqual(credits, 3.0)
        self.assertEqual(cpa, 4.0)

        imp = course_improvement_engine.analyze_improvements(
            {"transcript": transcript, "failed_courses": []},
            excluded_cpa_codes=excluded,
        )
        self.assertEqual(imp["total_candidates"], 0)
        self.assertEqual(imp["current_cpa"], 4.0)

    def test_elitech_warning_limit_is_18_and_unsupported_infer_rejected(self):
        elitech_limit = hust_rules.credit_limits_for_warning({"level": 2}, program_code="BF-E19")
        self.assertEqual(elitech_limit["max"], 18)
        std_limit = hust_rules.credit_limits_for_warning({"level": 2}, program_code="ET1")
        self.assertEqual(std_limit["max"], 14)

        self.assertIsNone(CurriculumRepository.infer_program_code("Kỹ thuật Hàng không 01-K68"))
        self.assertIsNone(CurriculumRepository.infer_program_code("Kỹ thuật Điện tử - Viễn thông (ELITECH) ET-E9 01-K68"))
        self.assertEqual(CurriculumRepository.infer_program_code("PFIEV Hàng không vũ trụ K68"), "TE-EP")

    def test_validate_curriculum_catches_overlapping_group_courses(self):
        project_root = Path(__file__).resolve().parents[2]
        sys.path.insert(0, str(project_root / "data" / "scripts"))
        from validate_curriculum import validate_curriculum

        et1_path = project_root / "data" / "processed" / "curricula" / "et1_2023.json"
        data = json.loads(et1_path.read_text(encoding="utf-8"))
        # Inject duplicate course across two GROUP_CREDITS components
        fixed_groups = [c["group_id"] for c in data["graduation_paths"][0]["components"] if c["type"] == "GROUP_CREDITS"]
        g_map = {g["id"]: g for g in data["groups"]}
        first_course = g_map[fixed_groups[0]]["course_codes"][0]
        g_map[fixed_groups[1]]["course_codes"].append(first_course)
        errors, _ = validate_curriculum(data)
        self.assertTrue(any("trùng học phần" in err for err in errors), errors)


class RagChatbotAndPersistenceTests(unittest.TestCase):
    def test_vector_store_hybrid_cache_and_orphan_cleanup(self):
        with tempfile.TemporaryDirectory() as tmp_dir:
            store = object.__new__(VectorStoreManager)
            store.vector_search = "on"
            store.collection_name = "test"
            store.persist_dir = Path(tmp_dir)
            store._bm25_rows = None
            store._hybrid_rows = None
            store._bm25_cache = None
            store._cached_stats = None
            store._sync_lock = threading.RLock()

            get_calls = 0

            class FakeCollection:
                def count(self):
                    return 2

                def get(self, include=None):
                    nonlocal get_calls
                    get_calls += 1
                    return {
                        "ids": ["doc1_0", "doc2_0"],
                        "documents": [
                            "Điều 10. Khối lượng học tập tối đa 24 TC trong học kỳ chính.",
                            "Quy định hoàn toàn khác không chứa từ khóa truy vấn nhưng gần ngữ nghĩa.",
                        ],
                        "metadatas": [
                            {"source": "Quy chế", "file_name": "qc.md", "title": "Điều 10", "chunk_index": 0, "document_type": "academic_regulation"},
                            {"source": "Quy chế", "file_name": "qc.md", "title": "Điều 11", "chunk_index": 1, "document_type": "academic_regulation"},
                        ],
                    }

                def query(self, query_texts=None, n_results=4):
                    if query_texts and "zzzz" in query_texts[0]:
                        return {"ids": [["doc2_0"]]}
                    return {"ids": [["doc2_0", "doc1_0"]]}

            store.collection = FakeCollection()
            r1 = store.similarity_search("24 TC học kỳ chính", k=2)
            r2 = store.similarity_search("zzzzsemanticqueryonly", k=2)
            self.assertEqual(get_calls, 1)
            self.assertEqual([r["id"] for r in r2], ["doc2_0"])
            self.assertEqual(len(r1), 2)

            def worker():
                return store.similarity_search("24 TC", k=2)

            with ThreadPoolExecutor(max_workers=4) as pool:
                results = list(pool.map(lambda _: worker(), range(8)))
            self.assertTrue(all(len(item) == 2 for item in results))

            # Test orphan UUID directory cleanup via minimal sqlite db
            import contextlib
            import sqlite3
            orphan = store.persist_dir / "11111111-1111-1111-1111-111111111111"
            live = store.persist_dir / "22222222-2222-2222-2222-222222222222"
            orphan.mkdir()
            live.mkdir()
            with contextlib.closing(sqlite3.connect(store.persist_dir / "chroma.sqlite3")) as conn:
                conn.execute("CREATE TABLE segments (id TEXT)")
                conn.execute("INSERT INTO segments VALUES ('22222222-2222-2222-2222-222222222222')")
                conn.commit()
            store._cleanup_orphan_segments()
            self.assertFalse(orphan.exists())
            self.assertTrue(live.exists())

    def test_rag_engine_does_not_block_general_tuition_regulation_queries(self):
        with mock.patch.object(
            rag_engine.vector_store,
            "similarity_search",
            return_value=[{
                "text": "Sinh viên rút học phần trong 7 tuần đầu phải đóng 50% học phí.",
                "metadata": {"document_type": "academic_regulation", "source": "Quy chế", "title": "Điều 9", "effective_period": ""},
                "distance": 0.2,
            }],
        ):
            res = rag_engine.query("Rút học phần trong học kỳ 2026.1 có được hoàn học phí không?")
            self.assertNotEqual(res["model_used"], "insufficient-evidence")

    def test_chatbot_routing_order_and_false_positives(self):
        # Textual order when alias precedes explicit code
        codes = chatbot_service._detect_courses("Nếu trượt Giải tích 1 thì có học MI1131 được không?")
        self.assertEqual(codes, ["MI1111", "MI1131"])
        # Academic year HK 2025 must not become fake course code
        self.assertEqual(chatbot_service._detect_courses("Quy định học phí HK 2025 là gì?"), [])

        fake_chunks = [{
            "text": "Quy chế đào tạo đại học chính quy về học bổng và tín chỉ đăng ký học tập.",
            "metadata": {"document_type": "academic_regulation", "source": "Quy chế", "title": "Điều 10", "effective_period": ""},
            "distance": 0.1,
        }]
        with mock.patch.object(rag_engine.vector_store, "similarity_search", return_value=fake_chunks):
            # "TC" in question should not trigger stadium campus map
            res_tc = chatbot_service.process_message("Quy định giới hạn 14 TC ở đâu trong quy chế?")
            self.assertEqual(res_tc["intent"], "RAG_HUST_KNOWLEDGE")

            # "Học lại ET3220 thì đóng học phí thế nào?" should route to RAG not IMPACT_SIMULATION
            res_fee = chatbot_service.process_message("Học lại ET3220 thì đóng học phí thế nào?")
            self.assertEqual(res_fee["intent"], "RAG_HUST_KNOWLEDGE")

            # Unaccented HUST query avoids OUT_OF_SCOPE
            res_ascii = chatbot_service.process_message("dieu kien hoc bong kkht la gi")
            self.assertEqual(res_ascii["intent"], "RAG_HUST_KNOWLEDGE")

        # Long question containing "mình chưa rõ" should not trigger repeat-request replacement
        self.assertFalse(chatbot_service._is_repeat_request("Mình chưa rõ quy định học bổng KKHT như thế nào?"))

        # Bare pronoun "nó" in scholarship follow-up must not inject previous course
        focus = {"course_codes": ["ET3220"], "topic_query": "ET3220"}
        resolved, clarification = resolve_followup(
            "Học bổng KKHT thì sao, điều kiện của nó là gì?",
            focus,
            chatbot_service._detect_courses,
        )
        self.assertIsNone(clarification)
        self.assertNotIn("ET3220", resolved)

        # Summer recommendation uses 8 TC max
        res_sum = chatbot_service.process_message("Gợi ý môn học kỳ hè tới cho mình")
        self.assertEqual(res_sum["intent"], "COURSE_RECOMMENDATION")
        self.assertLessEqual(res_sum["data_context"]["max_allowed_credits"], 8)

        # Audit trims bloated lists and omits transcript/avatar_url
        res_aud = chatbot_service.process_message("Tiến độ học tập của em thế nào?")
        self.assertEqual(res_aud["intent"], "DEGREE_AUDIT")
        self.assertNotIn("transcript", res_aud["data_context"])
        self.assertNotIn("all_courses_progress", res_aud["data_context"])
        self.assertNotIn("avatar_url", res_aud["data_context"].get("student_info", {}))

    def test_recommender_excludes_in_progress_and_honors_downgrade_applies_in_audit(self):
        fake_profile = {
            "info": {"student_id": "20220001", "program_code": "ET1", "curriculum_version": "2023", "warning_level": 0},
            "passed_courses": [],
            "failed_courses": [{"code": "MI1111", "credits": 4, "letter_grade": "F"}],
            "transcript": [
                {"code": "MI1111", "name": "GT1", "credits": 4, "letter_grade": "F", "numeric_grade": 0.0, "is_passed": False},
                {"code": "ET3220", "name": "ĐTS", "credits": 3, "letter_grade": "A", "numeric_grade": 4.0, "is_passed": True},
                {"code": "ET3230", "name": "ĐTTT1", "credits": 3, "letter_grade": "A", "numeric_grade": 4.0, "is_passed": True},
                {"code": "ET2040", "name": "CKĐT", "credits": 2, "letter_grade": "A", "numeric_grade": 4.0, "is_passed": True},
            ],
            "timetable": {"records": [{"course_code": "MI1111"}]},
        }
        rec = course_recommender.recommend(student_profile=fake_profile)
        self.assertNotIn("MI1111", [c["code"] for c in rec["recommended_courses"]])

        # Verify honors classification helper stays pure CPA-based
        self.assertEqual(hust_rules.get_academic_classification(3.40)["rank"], "Giỏi")
        # Điều 15.2a chỉ giảm hạng tốt nghiệp; xếp loại học lực hiện tại vẫn theo CPA.
        high_cpa_with_retake = {
            "info": {"student_id": "20220001", "program_code": "ET1", "curriculum_version": "2023", "warning_level": 0},
            "passed_courses": [{"code": "ET3220", "credits": 3}, {"code": "ET3230", "credits": 3}, {"code": "ET2040", "credits": 2}, {"code": "MI1111", "credits": 4}, {"code": "IT1110", "credits": 4}],
            "failed_courses": [{"code": "MI1111", "credits": 4}, {"code": "IT1110", "credits": 4}],
            "transcript": [
                {"code": "ET3220", "name": "ĐTS", "credits": 3, "letter_grade": "B", "numeric_grade": 3.0, "is_passed": True},
                {"code": "ET3230", "name": "ĐTTT1", "credits": 3, "letter_grade": "B", "numeric_grade": 3.0, "is_passed": True},
                {"code": "ET2040", "name": "CKĐT", "credits": 2, "letter_grade": "B", "numeric_grade": 3.0, "is_passed": True},
                {"code": "MI1111", "name": "GT1", "credits": 4, "letter_grade": "F", "numeric_grade": 0.0, "is_passed": False},
                {"code": "MI1111", "name": "GT1", "credits": 4, "letter_grade": "A", "numeric_grade": 4.0, "is_passed": True},
                {"code": "IT1110", "name": "Tin", "credits": 4, "letter_grade": "F", "numeric_grade": 0.0, "is_passed": False},
                {"code": "IT1110", "name": "Tin", "credits": 4, "letter_grade": "B+", "numeric_grade": 3.5, "is_passed": True},
            ],
        }
        with mock.patch.object(data_loader, "get_student_profile", return_value=high_cpa_with_retake):
            audit = student_service.audit_degree()
            self.assertGreaterEqual(audit["cpa"], 3.20)
            self.assertLess(audit["cpa"], 3.60)
            self.assertEqual(audit["academic_classification"]["rank"], "Giỏi")
            self.assertNotIn("honors_downgraded_from", audit["academic_classification"])
            projection = audit["graduation_rank_projection"]
            self.assertEqual(projection["rank"], "Khá")
            self.assertEqual(projection["downgraded_from"], "Giỏi")
            self.assertEqual(projection["retake_credits"], 8.0)
            # Schema phản hồi API phải giữ trường này.
            self.assertEqual(
                DegreeAuditResponse(**audit).graduation_rank_projection["rank"], "Khá"
            )

    def test_conversation_service_sorts_by_id_and_updates_title_atomically(self):
        svc = MongoConversationService(isolated_database())
        conv = svc.create("20220001")
        with mock.patch("app.services.conversation_service._now", return_value="2026-01-01T00:00:00+00:00"):
            m1 = svc.append_message(conv["id"], "20220001", "user", "Câu đầu tiên")
            m2 = svc.append_message(conv["id"], "20220001", "assistant", "Trả lời một")
            m3 = svc.append_message(conv["id"], "20220001", "user", "Câu thứ hai")
        fetched = svc.get(conv["id"], "20220001")
        self.assertEqual([m["id"] for m in fetched["messages"]], [m1["id"], m2["id"], m3["id"]])
        self.assertEqual(fetched["title"], "Câu đầu tiên")

        deleted = svc.delete_all("20220001")
        self.assertEqual(deleted, 1)
        self.assertEqual(svc._messages.count_documents({"conversation_id": conv["id"]}), 0)


if __name__ == "__main__":
    unittest.main()
