"""Các lỗi CTĐT đã sửa theo tài liệu gốc: chặn việc báo đủ hoặc báo thiếu sai."""
import json
import unittest
from pathlib import Path

from app.core.config import PROJECT_DIR
from app.engine.recommender import course_recommender
from app.services.data_loader import _build_state, data_loader
from app.services.student_service import student_service

CURRICULA_DIR = Path(PROJECT_DIR) / "data" / "processed" / "curricula"

# File CTĐT -> học phần Technical Writing 3 TC mà nguồn ghi là phần bắt buộc riêng.
TECHNICAL_WRITING = {
    "bf1_2022": "BF2020", "bf2_2025": "BF2020", "bf_e19_2023": "BF2020", "bf_e19_2025": "BF2020",
    "ev1_2025": "EV2020", "ev2_2022": "EV2020", "ev2_2025": "EV2020",
    "me1_2025": "ME2021", "ms1_2023": "MSE2024", "te_ep_2023": "FL1807",
}


def _load(name):
    return json.loads((CURRICULA_DIR / f"{name}.json").read_text(encoding="utf-8"))


def _audit(curriculum, passed_codes):
    """Tiến độ từng khối và tổng TC khi sinh viên đã qua ``passed_codes``."""
    profile = {"info": {}, "transcript": [], "passed_courses": [], "failed_courses": []}
    token = data_loader.enter_scope(_build_state(profile, curriculum, "synthetic-corrections"))
    try:
        components = student_service._audit_graduation_components(set(passed_codes))
    finally:
        data_loader.exit_scope(token)
    return components, sum(component["earned_credits"] for component in components)


def _component_with(components, code):
    return next(c for c in components if code in c.get("course_codes", []))


class CurriculumCorrectionTests(unittest.TestCase):
    def test_skipping_technical_writing_leaves_three_credits(self):
        for name, code in TECHNICAL_WRITING.items():
            with self.subTest(curriculum=name):
                curriculum = _load(name)
                total = curriculum["program"]["total_required_credits"]
                every_code = {course["code"] for course in curriculum["courses"]}
                self.assertEqual(_audit(curriculum, every_code)[1], total)

                components, earned = _audit(curriculum, every_code - {code})
                self.assertEqual(earned, total - 3)
                self.assertFalse(_component_with(components, code)["is_complete"])
                writing = next(c for c in curriculum["courses"] if c["code"] == code)
                self.assertTrue(writing["is_compulsory"])

    def test_second_language_credits_cannot_be_mixed(self):
        curriculum = _load("fl2_2022")

        def language(codes):
            return next(c for c in _audit(curriculum, codes)[0] if c["type"] == "ONE_OF_GROUPS")

        mixed = language({"FL1421", "FL1422", "FL1433", "FL1434"})
        self.assertFalse(mixed["is_complete"])
        self.assertEqual(mixed["earned_credits"], 6)
        for prefix in ("FL142", "FL143", "FL144"):
            with self.subTest(language=prefix):
                self.assertTrue(language({f"{prefix}{i}" for i in range(1, 5)})["is_complete"])

    def test_french_credits_come_only_from_the_first_two_courses(self):
        curriculum = _load("te_ep_2023")

        def earned(*codes):
            return _audit(curriculum, codes)[1]

        self.assertEqual(earned("FL1401", "FL1802"), 6)
        self.assertEqual(earned("FL1801", "FL1802"), 6)  # từ K69 FL1801 thay FL1401
        self.assertEqual(earned("FL1401", "FL1801"), 3)  # hai mã của cùng một học phần
        self.assertEqual(earned("FL1803", "FL1804", "FL1805", "FL1806"), 0)

    def test_bf_e19_2023_counts_every_published_english_course(self):
        curriculum = _load("bf_e19_2023")
        self.assertEqual(_audit(curriculum, {"FL1141", "FL1143"})[1], 6)
        self.assertEqual(_audit(curriculum, {"FL1121", "FL1122", "FL1125", "FL1126"})[1], 4)

    def test_bf_e19_2025_counts_courses_added_for_k70(self):
        curriculum = _load("bf_e19_2025")
        self.assertEqual(_audit(curriculum, {"BF2020", "CH2021", "ME3123", "ME3124"})[1], 9)
        self.assertEqual(_audit(curriculum, {"ED3220E", "TEX3123"})[1], 4)


class SecondLanguageRecommendationTests(unittest.TestCase):
    """FL2 chỉ công nhận trọn một thứ tiếng nên không gợi ý xen kẽ các thứ tiếng."""

    def _suggested_languages(self, passed=(), failed=(), track=None):
        curriculum = _load("fl2_2022")
        by_code = {course["code"]: course for course in curriculum["courses"]}
        # Đã học xong các khối khác để chỉ còn Ngoại ngữ 2.
        done = [code for code in by_code if not code.startswith("FL14")] + list(passed)
        profile = {
            "info": {"warning_level": 0}, "transcript": [],
            "passed_courses": [by_code[code] for code in done],
            "failed_courses": [by_code[code] for code in failed],
        }
        token = data_loader.enter_scope(_build_state(profile, curriculum, "synthetic-fl2"))
        try:
            items = course_recommender.recommend(target_track=track, max_credits=24)["recommended_courses"]
        finally:
            data_loader.exit_scope(token)
        return {item["code"][:5] for item in items if item["code"].startswith("FL14")}

    def test_continues_the_language_already_started(self):
        for prefix in ("FL142", "FL143", "FL144"):
            with self.subTest(language=prefix):
                self.assertEqual(self._suggested_languages(passed=[f"{prefix}1", f"{prefix}2"]), {prefix})

    def test_follows_the_language_with_most_credits_when_two_were_started(self):
        self.assertEqual(self._suggested_languages(passed=["FL1421", "FL1431", "FL1432"]), {"FL143"})

    def test_failed_first_course_still_counts_as_started(self):
        self.assertEqual(self._suggested_languages(failed=["FL1431"]), {"FL143"})

    def test_explicit_choice_overrides_the_language_already_started(self):
        self.assertEqual(self._suggested_languages(passed=["FL1421"], track="MOD2"), {"FL143"})

    def test_all_languages_stay_open_before_one_is_started(self):
        self.assertEqual(self._suggested_languages(), {"FL142", "FL143", "FL144"})


if __name__ == "__main__":
    unittest.main()
