import unittest

from app.services.ctt_sections import merge_timetable_records, normalize_saved_section, parse_section

STAMP = "2026-11-15T00:00:00+00:00"
ROOT = "https://ctt-sis.hust.edu.vn/"

# Đúng thứ tự cột của trang TKB trên CTT (Students/Timetables.aspx).
CTT_HEADERS = ["Thời gian", "Tuần học", "Phòng học", "Mã lớp", "Loại lớp", "Nhóm", "Mã HP", "Tên lớp",
               "Ghi chú", "Hình thức dạy", "Giảng viên", "Link Online", "Mã Code"]
CTT_ROW = ["Thứ 3,12h30 - 15h50", "2,3,4,5,6,7,8,9,11,12", "D9-304", "173875", "LT+BT", "", "ET4291", "Hệ điều hành",
           "", "Offline", "Giảng viên A, Giảng viên B", "https://teams.example/abc", "x1y2z3"]


def table(headers, rows):
    header = "".join(f"<th>{x}</th>" for x in headers)
    data = "".join("<tr>" + "".join(f"<td>{x}</td>" for x in row) + "</tr>" for row in rows)
    return f'<table id="gvResults_DXMainTable"><tr>{header}</tr>{data}</table>'


class TimetableDetailFieldsTests(unittest.TestCase):
    def test_parses_class_type_teaching_mode_and_online_details(self):
        record = parse_section("timetable", table(CTT_HEADERS, [CTT_ROW]), ROOT, STAMP)["records"][0]

        self.assertEqual(record["class_type"], "LT+BT")
        self.assertEqual(record["teaching_mode"], "Offline")
        self.assertEqual(record["online_link"], "https://teams.example/abc")
        self.assertEqual(record["teams_code"], "x1y2z3")
        self.assertEqual(record["group"], "")
        self.assertEqual(record["note"], "")

    def test_saved_v2_timetable_is_reparsed_with_detail_fields(self):
        saved = {"status": "synced", "parser_version": 2, "source_url": ROOT, "synced_at": STAMP,
                 "tables": [{"id": "t", "headers": CTT_HEADERS, "rows": [CTT_ROW]}],
                 "records": [{"course_code": "ET4291", "class_code": "173875"}]}

        upgraded = normalize_saved_section("timetable", saved)

        self.assertEqual(upgraded["records"][0]["class_type"], "LT+BT")
        self.assertGreaterEqual(upgraded["parser_version"], 3)

    def test_current_parser_version_is_not_reparsed(self):
        saved = {"status": "synced", "parser_version": 3, "tables": [{"id": "t", "headers": CTT_HEADERS, "rows": [CTT_ROW]}],
                 "records": [{"course_code": "KEEP"}]}

        self.assertEqual(normalize_saved_section("timetable", saved)["records"], [{"course_code": "KEEP"}])

    def test_merge_fills_detail_fields_from_the_other_source(self):
        main = [{"id": "m", "course_code": "ET4291", "course_name": "Hệ điều hành", "class_code": "173875",
                 "room": "D9-304", "day_of_week": 3, "start_period": 1, "end_period": 4, "time_str": "",
                 "weeks": "2-9,11-18", "lecturer": "", "is_temp": False, "class_type": "", "teaching_mode": ""}]
        temp = [{**main[0], "id": "t", "is_temp": True, "class_type": "LT+BT", "teaching_mode": "Offline"}]

        merged = merge_timetable_records(main, temp)

        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["class_type"], "LT+BT")
        self.assertEqual(merged[0]["teaching_mode"], "Offline")


if __name__ == "__main__":
    unittest.main()
