"""Dịch vụ hỗ trợ các tính năng sinh viên mở rộng:
- Thời khóa biểu chính thức & Tạm thời (Timetable & Temp Timetable)
- Lịch thi & Phòng thi (Exam Schedule)
- Tra cứu học phí & Chuẩn đầu ra Tiếng Anh TOEIC
- Tra cứu danh sách bạn cùng lớp (Classmates)
- Đánh giá & Review học phần (Course Reviews)
"""
import json
import logging
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.models.schemas import (
    ClassmateItem,
    ClassmatesResponse,
    CourseReviewCreate,
    CourseReviewItem,
    ExamScheduleItem,
    ExamScheduleResponse,
    TimetableItem,
    TimetableResponse,
    ToeicResponse,
    TuitionItem,
    TuitionResponse,
)

logger = logging.getLogger(__name__)

REPO_ROOT = Path(__file__).resolve().parents[3]
REVIEWS_FILE = REPO_ROOT / "data" / "course_reviews.json"

# Dữ liệu đánh giá mẫu để minh họa, không phải đánh giá đã xác minh.
INITIAL_REVIEWS = [
    {
        "id": "rev-1",
        "course_code": "MI1111",
        "course_name": "Giải tích I",
        "rating": 4,
        "difficulty": "Khó",
        "attendance": "Có điểm danh",
        "comment": "Dữ liệu mẫu: Môn đại cương tiên quyết quan trọng. Nên làm hết bài tập do giảng viên phụ trách cung cấp, ôn kỹ phần tích phân suy rộng và chuỗi số. Giữa kỳ thường dễ thở hơn cuối kỳ.",
        "author": "K66 - Điện tử",
        "created_at": "2024-10-15T08:30:00Z"
    },
    {
        "id": "rev-2",
        "course_code": "PH1110",
        "course_name": "Vật lý đại cương I",
        "rating": 3,
        "difficulty": "Rất khó",
        "attendance": "Thỉnh thoảng",
        "comment": "Dữ liệu mẫu: Lý thuyết rộng, phần cơ học và nhiệt học nhiều công thức. Chú ý thí nghiệm vật lý lấy trọn 1.0 điểm cộng, đừng để mất điểm thí nghiệm.",
        "author": "K67 - Cơ điện tử",
        "created_at": "2024-11-02T14:20:00Z"
    },
    {
        "id": "rev-3",
        "course_code": "ET3210",
        "course_name": "Kỹ thuật số",
        "rating": 5,
        "difficulty": "Trung bình",
        "attendance": "Có điểm danh",
        "comment": "Dữ liệu mẫu: Môn cơ sở ngành cực hay của viện Điện tử. Thầy cô dạy rất tâm huyết, phần bìa Karnaugh và thiết kế mạch tuần hoàn FSM nếu nắm chắc thì thi trắc nghiệm điểm A rất dễ.",
        "author": "K67 - ET1",
        "created_at": "2024-12-05T09:15:00Z"
    },
    {
        "id": "rev-4",
        "course_code": "IT1110",
        "course_name": "Tin học đại cương",
        "rating": 4,
        "difficulty": "Trung bình",
        "attendance": "Không điểm danh",
        "comment": "Dữ liệu mẫu: Học lập trình C. Điểm thực hành trên máy chiếm 30%, thi trắc nghiệm thuật toán và đọc code cuối kỳ. Nên tự code bài tập trên HackerEarth hoặc LeetCode trước.",
        "author": "K68 - IT1",
        "created_at": "2025-01-10T16:45:00Z"
    },
    {
        "id": "rev-5",
        "course_code": "ET3220",
        "course_name": "Tín hiệu và hệ thống",
        "rating": 4,
        "difficulty": "Khó",
        "attendance": "Có điểm danh",
        "comment": "Dữ liệu mẫu: Toán nhiều: biến đổi Fourier, Laplace, Z. Nắm chắc bảng biến đổi và tính chất tích chập. Đề thi cuối kỳ thường theo dạng đề cương ôn tập.",
        "author": "K67 - ET-E9",
        "created_at": "2025-02-18T11:00:00Z"
    }
]


class ExtraStudentServices:
    def __init__(self):
        self._reviews_lock = threading.RLock()
        self._ensure_reviews_storage()

    def _ensure_reviews_storage(self):
        with self._reviews_lock:
            if not REVIEWS_FILE.exists():
                try:
                    REVIEWS_FILE.parent.mkdir(parents=True, exist_ok=True)
                    with open(REVIEWS_FILE, "w", encoding="utf-8") as f:
                        json.dump(INITIAL_REVIEWS, f, ensure_ascii=False, indent=2)
                except Exception as e:
                    logger.warning(f"Could not initialize reviews file: {e}")

    @staticmethod
    def _reviews_collection():
        from app.core.config import MONGODB_URI
        if not MONGODB_URI:
            return None
        from app.services.mongo_client import get_mongo_database
        collection = get_mongo_database()["course_reviews"]
        return collection

    def _load_reviews(self) -> List[Dict[str, Any]]:
        with self._reviews_lock:
            collection = self._reviews_collection()
            if collection is not None:
                docs = list(collection.find({}, {"_id": 0}).sort("created_at", -1))
                if not docs:
                    collection.insert_many([dict(item) for item in INITIAL_REVIEWS])
                    docs = [dict(item) for item in INITIAL_REVIEWS]
                return docs
            if not REVIEWS_FILE.exists():
                return list(INITIAL_REVIEWS)
            try:
                with open(REVIEWS_FILE, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return list(INITIAL_REVIEWS)

    def _save_reviews(self, reviews: List[Dict[str, Any]]):
        with self._reviews_lock:
            import os
            import tempfile
            temporary = None
            try:
                REVIEWS_FILE.parent.mkdir(parents=True, exist_ok=True)
                with tempfile.NamedTemporaryFile(
                    mode="w",
                    encoding="utf-8",
                    dir=REVIEWS_FILE.parent,
                    prefix="course_reviews-",
                    suffix=".tmp",
                    delete=False,
                ) as f:
                    temporary = Path(f.name)
                    json.dump(reviews, f, ensure_ascii=False, indent=2)
                    f.write("\n")
                os.replace(temporary, REVIEWS_FILE)
            except Exception as e:
                logger.error(f"Error saving reviews: {e}")
            finally:
                if temporary is not None:
                    temporary.unlink(missing_ok=True)

    def _student_profile(self, student_id: str) -> dict:
        from app.services.data_loader import data_loader
        profile_key = data_loader.profiles.find_key(student_id)
        profile = data_loader.profiles.get(profile_key) if profile_key else None
        if not profile or profile.get("info", {}).get("student_id") != student_id:
            raise ValueError("Không tìm thấy hồ sơ của tài khoản đang đăng nhập.")
        return profile

    def _section(self, student_id: str, key: str, *, include_coursework: bool = True, profile=None) -> dict:
        if profile is None:
            profile = self._student_profile(student_id)
        from app.services.ctt_sections import normalize_saved_section
        saved = profile.get("school_services", {}).get(key)
        if key == 'certificates' and include_coursework:
            from app.services.curriculum_repository import curriculum_repository
            from app.services.non_credit_coursework import with_coursework
            saved = with_coursework(saved or {'records': [], 'tables': [], 'requirements': {}}, profile, curriculum_repository.resolve_profile(profile))
        if saved:
            return normalize_saved_section(key, saved)
        return {
            "status": "not_synced", "message": "Mục này chưa được đồng bộ từ CTT. Hãy kết nối lại tài khoản trường.",
            "tables": [], "records": [],
        }

    def get_sync_summary(self, student_id: str) -> dict:
        profile = self._student_profile(student_id)
        keys = ("english", "timetable", "temporary_timetable", "exams", "classmates", "tuition", "warning", "certificates")
        return {"sections": {key: self._section(student_id, key, profile=profile) for key in keys}}

    def get_timetable(self, student_id: str, profile=None) -> TimetableResponse:
        from app.services.ctt_sections import merge_timetable_records

        if profile is None:
            profile = self._student_profile(student_id)
        section = self._section(student_id, "timetable", profile=profile)
        temporary = self._section(student_id, "temporary_timetable", profile=profile)
        items = merge_timetable_records(section.get("records", []), temporary.get("records", []))
        return TimetableResponse(**{**section, "tables": section.get("tables", []) + temporary.get("tables", []),
            "items": items, "total_classes": len(items), "has_temp": any(x.get("is_temp") for x in items)})

    def get_exam_schedule(self, student_id: str) -> ExamScheduleResponse:
        section = self._section(student_id, "exams")
        return ExamScheduleResponse(**{**section, "exams": section.get("records", []), "total": len(section.get("records", []))})

    def get_tuition(self, student_id: str) -> TuitionResponse:
        section = self._section(student_id, "tuition")
        semesters = section.get("records", [])
        debts = [row.get("debt") for row in semesters]
        total = sum(debts) if debts and all(x is not None for x in debts) else None
        return TuitionResponse(**{**section, "student_id": student_id, "current_debt": total, "semesters": semesters})

    def get_toeic_status(self, student_id: str, program_code: str = "") -> ToeicResponse:
        from app.services.english_standard import latest_score
        section = self._section(student_id, "english")
        records = section.get("records", [])
        latest = latest_score(records) or {}
        return ToeicResponse(**{**section, "student_id": student_id, "score": latest.get("score"),
            "test_date": latest.get("test_date"), "certificate_type": latest.get("certificate_type", "")})

    def get_english_standard(self, student_id: str) -> dict:
        from app.services.english_standard import english_standard

        profile = self._student_profile(student_id)
        sections = {
            key: self._section(student_id, key, include_coursework=False, profile=profile)
            for key in ("english", "certificates")
        }
        return english_standard(profile, sections)

    def get_classmates(self, class_code: str, student_id: str) -> ClassmatesResponse:
        from app.services.ctt_sections import minimize_classmate_section
        section = minimize_classmate_section(self._section(student_id, "classmates"))
        actual_code = section.get("class_code") or "current"
        if class_code and class_code != actual_code:
            raise ValueError("Lớp này chưa có trong dữ liệu CTT đã đồng bộ của bạn.")
        students = section.get("records", [])
        return ClassmatesResponse(**{**section, "class_code": actual_code, "course_name": section.get("course_name", ""),
            "lecturer": section.get("lecturer", ""), "room": section.get("room", ""), "students": students,
            "total": len(students), "available_classes": [{"code": actual_code, "label": section.get("class_name") or "Danh sách lớp trên CTT"}] if students else []})

    # ==================== 6. COURSE REVIEWS ====================
    def get_course_reviews(self, course_code: Optional[str] = None) -> List[CourseReviewItem]:
        """Lấy danh sách review môn học, có thể lọc theo mã môn."""
        raw = self._load_reviews()
        if course_code:
            code_upper = course_code.strip().upper()
            raw = [r for r in raw if r.get("course_code", "").upper() == code_upper]
        return [CourseReviewItem(**r) for r in raw]

    def add_course_review(self, course_code: str, data: CourseReviewCreate, author_name: str = "Sinh viên HUST") -> CourseReviewItem:
        """Thêm review mới cho môn học."""
        with self._reviews_lock:
            item = {
                "id": f"rev-{uuid.uuid4().hex[:8]}",
                "course_code": course_code.strip().upper(),
                "course_name": None,
                "rating": data.rating,
                "difficulty": data.difficulty,
                "attendance": data.attendance,
                "comment": data.comment,
                "author": author_name,
                "created_at": datetime.now(timezone.utc).isoformat()
            }
            collection = self._reviews_collection()
            if collection is not None:
                self._load_reviews()
                collection.insert_one(dict(item))
            else:
                raw = self._load_reviews()
                raw.insert(0, item)
                self._save_reviews(raw)
        return CourseReviewItem(**item)


extra_student_services = ExtraStudentServices()
