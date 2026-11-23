"""Hỏi chọn môn để cải thiện điểm khác với hỏi quy chế học cải thiện."""
import unittest
from unittest.mock import patch

from app.services.chatbot_service import chatbot_service


class ImprovementRoutingTests(unittest.TestCase):
    def route(self, question):
        """Only routing is under test; the handlers have their own tests."""
        handlers = {
            "_handle_course_improvement": "improve", "_handle_rag_query": "rag", "_handle_audit": "audit",
            "_handle_recommendation": "recommend", "_handle_simulation": "simulate", "_handle_course_check": "check",
        }
        patches = [patch.object(chatbot_service, name, return_value={"intent": label})
                   for name, label in handlers.items()]
        for patcher in patches:
            patcher.start()
        try:
            return chatbot_service.process_message(question)["intent"]
        finally:
            for patcher in patches:
                patcher.stop()

    def assert_routes(self, expected, questions):
        for question in questions:
            with self.subTest(question=question):
                self.assertEqual(self.route(question), expected)

    def test_choosing_a_course_to_improve(self):
        self.assert_routes("improve", (
            "Em nên cải thiện điểm môn nào?",
            "Muốn kéo điểm thì học lại môn gì?",
            "Muốn nâng CPA lên bằng giỏi thì học lại môn nào?",
            "Học phần nào nên cải thiện trước?",
            "Em cần học lại những môn nào?",
            "Để kéo GPA em nên học lại học phần gì?",
            "Cho em danh sách môn cần học lại",
            "Em nên nâng điểm môn nào trước?",
            "Em phải học lại môn nào?",
            "nên học cải thiện môn nào",
            "Em nên học lại môn nào để cải thiện CPA?",
            "Làm sao kéo CPA?",
        ))

    def test_regulation_questions_stay_with_rag(self):
        self.assert_routes("rag", (
            "Học cải thiện điểm thì lấy điểm lần nào làm điểm chính thức?",
            "Quy chế cho phép cải thiện điểm môn nào?",
            "Những môn nào được học cải thiện điểm?",
            "Môn nào không được học lại?",
            "Môn nào được phép học cải thiện điểm?",
            "Môn điểm gì thì được đăng ký học lại?",
            "Học lại môn nào cũng phải đóng học phí à?",
            "Học cải thiện có bị hạ bằng không?",
            "Được cải thiện điểm tối đa mấy lần, môn nào cũng được à?",
        ))

    def test_degree_target_without_course_choice_stays_with_audit(self):
        self.assert_routes("audit", ("Em muốn kéo điểm lên bằng khá", "Làm sao nâng CPA lên bằng giỏi?"))

    def test_other_questions_about_which_course(self):
        self.assert_routes("recommend", ("Kỳ tới em nên học môn nào?",))
        self.assert_routes("simulate", ("Học lại MI1111 thì ảnh hưởng môn nào?",))


if __name__ == "__main__":
    unittest.main()
