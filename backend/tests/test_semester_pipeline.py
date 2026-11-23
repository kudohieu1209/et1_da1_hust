"""Học kỳ của bảng điểm: parser CTT -> import -> CPA theo kỳ. Dữ liệu giả."""
import copy
import unicodedata
import unittest

from app.core.hust_rules import compute_grade_stats
from app.services.ctt_service import ctt_parser
from app.services.data_loader import data_loader
from app.services.profile_repository import MongoProfileRepository
from app.services.student_service import student_service
from testing_support import isolated_database

HEADER = ["Học kỳ", "Mã HP", "Tên HP", "TC", "Điểm chữ"]
ROWS = [
    ["20221", "MI1111", "Giải tích I", "4", "C"],
    ["20222", "ET2050", "Lý thuyết mạch", "3", "B"],
]
TERMS = ["20221", "20222"]


def row(cells):
    return "<tr>" + "".join(f"<td>{cell}</td>" for cell in cells) + "</tr>"


def grid(*rows, part="DXMainTable", prefix="ctl00_gvCourseMarks"):
    return f'<table id="{prefix}_{part}">{"".join(rows)}</table>'


def parsed_terms(html):
    return [item["semester"] for item in ctt_parser.parse_transcript_html(html)["transcript"]]


def attempt(code, grade, value, semester=None, credits=4.0):
    return {"code": code, "credits": credits, "letter_grade": grade, "numeric_grade": value, "semester": semester}


class UnassignedAttemptTests(unittest.TestCase):
    def test_losing_attempt_without_term_hides_cpa_by_term(self):
        stats = compute_grade_stats([
            attempt("MI1111", "F", 0.0),
            attempt("MI1111", "A", 4.0, "20222"),
            attempt("PH1110", "A", 4.0, "20221"),
        ])
        self.assertEqual(stats["unassigned_credits"], 4.0)
        self.assertEqual([term["cpa"] for term in stats["terms"]], [None, None])

    def test_course_with_several_unknown_attempts_counts_once(self):
        stats = compute_grade_stats([
            attempt("MI1111", "F", 0.0), attempt("MI1111", "D", 1.0, "HK1"), attempt("PH1110", "A", 4.0, "20221"),
        ])
        self.assertEqual(stats["unassigned_credits"], 4.0)

    def test_courses_outside_cpa_do_not_hide_cpa(self):
        stats = compute_grade_stats([
            attempt("PE1015", "A", 4.0, credits=1.0), attempt("MIL1110", "A", 4.0, credits=0.0),
            attempt("PH1110", "A", 4.0, "20221"),
        ])
        self.assertEqual(stats["unassigned_credits"], 0)
        self.assertEqual(stats["terms"][0]["cpa"], 4.0)


class ParserSemesterTests(unittest.TestCase):
    def test_two_cell_group_row_is_not_a_column_header(self):
        html = grid(*[row(["Học kỳ", r[0]]) + row(["1", *r[1:]]) for r in ROWS])
        self.assertEqual(parsed_terms(html), TERMS)

    def test_header_in_separate_devexpress_table(self):
        html = grid(row(HEADER), part="DXHeaderTable") + grid(*map(row, ROWS))
        self.assertEqual(parsed_terms(html), TERMS)

    def test_header_table_of_another_grid_is_not_used(self):
        html = grid(row(HEADER), part="DXHeaderTable", prefix="other_gvResults") + grid(*map(row, ROWS))
        self.assertEqual(parsed_terms(html), ["Chưa rõ", "Chưa rõ"])

    def test_decomposed_unicode_header_and_group(self):
        for html in (
            grid(row(HEADER), *map(row, ROWS)),
            grid(*[row([f"Học kỳ: {r[0]}"]) + row(["1", *r[1:]]) for r in ROWS]),
        ):
            self.assertEqual(parsed_terms(unicodedata.normalize("NFD", html)), TERMS)

    def test_header_words_split_by_markup(self):
        header = ["Học<br>kỳ", "<span>Mã</span><span>học phần</span>", *HEADER[2:]]
        self.assertEqual(parsed_terms(grid(row(header), *map(row, ROWS))), TERMS)

    def test_group_and_column_share_one_semester_key(self):
        html = grid(row(HEADER), *[row([f"Học kỳ: {r[0][:4]}.{r[0][4]} - GPA: 3.0"]) + row(r) for r in ROWS])
        parsed = ctt_parser.parse_transcript_html(html)
        self.assertEqual([item["semester"] for item in parsed["transcript"]], TERMS)
        self.assertEqual([(s["semester"], s["gpa"], s["courses"]) for s in parsed["semesters"]],
                         [("20221", 3.0, ["MI1111"]), ("20222", 3.0, ["ET2050"])])

    def test_invalid_group_heading_does_not_keep_previous_term(self):
        for heading in ("Học kỳ: 2022.4", "Học kỳ 2022-2023", "Học kỳ 1 năm học 2022-2023"):
            with self.subTest(heading=heading):
                html = grid(row(["Học kỳ: 20221"]), row(["1", *ROWS[0][1:]]),
                            row([heading]), row(["2", *ROWS[1][1:]]))
                self.assertEqual(parsed_terms(html), ["20221", "Chưa rõ"])


class TextImportSemesterTests(unittest.TestCase):
    def setUp(self):
        data_loader.load_student_profile("20220001")
        self.original = data_loader._profiles
        profile = copy.deepcopy(data_loader.get_student_profile())
        repository = MongoProfileRepository(isolated_database())
        repository.save("20220001", profile)
        data_loader._profiles = repository
        data_loader.load_student_profile("20220001")

    def tearDown(self):
        data_loader._profiles = self.original
        data_loader.load_student_profile("20220001")

    def imported_terms(self, *lines):
        result = student_service.import_transcript({"raw_text": "\n".join(lines)}, "20220001")
        return [item["semester"] for item in result["profile"]["transcript"]]

    def test_heading_applies_to_courses_below(self):
        self.assertEqual(self.imported_terms(
            "Học kỳ: 2022.1", "1\tMI1111\tGiải tích I\t4\tC",
            "Học kỳ: 2022.2", "2\tET2050\tLý thuyết mạch\t3\tB",
        ), TERMS)

    def test_decomposed_unicode_heading(self):
        self.assertEqual(self.imported_terms(
            unicodedata.normalize("NFD", "Học kỳ 20221"), "MI1111\tGiải tích I\t4\tC",
        ), ["20221"])

    def test_token_on_course_line_wins_over_heading(self):
        self.assertEqual(self.imported_terms(
            "Học kỳ: 20221", "20222\tMI1111\tGiải tích I\t4\tC", "ET2050\tLý thuyết mạch\t3\tB",
        ), ["20222", "20221"])

    def test_column_header_keeps_remembered_term(self):
        self.assertEqual(self.imported_terms(
            "Học kỳ: 20221", "Học kỳ\tMã HP\tTên HP", "MI1111\tGiải tích I\t4\tC",
        ), ["20221"])

    def test_invalid_heading_clears_remembered_term(self):
        self.assertEqual(self.imported_terms(
            "Học kỳ: 20221", "MI1111\tGiải tích I\t4\tC", "Học kỳ: 2022.4", "ET2050\tLý thuyết mạch\t3\tB",
        ), ["20221", None])


if __name__ == "__main__":
    unittest.main()
