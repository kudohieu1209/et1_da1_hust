from datetime import date
import re
from typing import Annotated, List, Literal, Optional, Dict, Any
from pydantic import BaseModel, ConfigDict, Field, field_validator

# Ảnh đại diện đã được frontend thu về ~256px; giới hạn này chặn ảnh gốc nhiều
# MB bị lưu vào hồ sơ (và bị gửi lại trong mọi phản hồi audit).
MAX_AVATAR_DATA_URL_LENGTH = 300_000
AVATAR_DATA_URL_PATTERN = r"^(data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+)?$"
AVATAR_GRADIENT_PATTERN = r"^linear-gradient\(135deg, #[0-9a-fA-F]{6}, #[0-9a-fA-F]{6}\)$"


class TranscriptImportRequest(BaseModel):
    """Bảng điểm copy từ CTT. MSSV/tên/lớp lấy từ tài khoản đăng nhập; các
    trường đó nếu client còn gửi kèm sẽ bị bỏ qua (không ghi đè danh tính)."""

    model_config = ConfigDict(extra="ignore")

    raw_text: str = Field(..., min_length=1, max_length=100_000)
    warning_level: Optional[int] = Field(None, ge=0, le=3)
    course_credit_overrides: Dict[str, Annotated[float, Field(ge=0, allow_inf_nan=False)]] = Field(default_factory=dict)
    non_credit_status: Dict[str, Literal["completed", "incomplete", "unverified"]] = Field(default_factory=dict)


class ProfileDisplayUpdate(BaseModel):
    """Các trường hiển thị sinh viên được tự sửa trong Cài đặt.

    MSSV, lớp không sửa tay được. Sinh viên có thể đổi tên hiển thị, ảnh đại diện,
    hoặc chọn lại CTĐT nếu học song bằng / chương trình đặc biệt.
    """

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    student_name: Optional[str] = Field(None, min_length=1, max_length=80)
    program_code: Optional[str] = Field(None, min_length=2, max_length=12, pattern=r"^[A-Z0-9-]+$")
    avatar_url: Optional[str] = Field(
        None, max_length=MAX_AVATAR_DATA_URL_LENGTH, pattern=AVATAR_DATA_URL_PATTERN
    )
    avatar_emoji: Optional[str] = Field(None, max_length=8)
    avatar_gradient: Optional[str] = Field(None, pattern=AVATAR_GRADIENT_PATTERN)
    phone: Optional[str] = Field(None, pattern=r"^(\+?[0-9][0-9 .-]{7,14})?$")
    date_of_birth: Optional[str] = Field(None, max_length=10)
    personal_email: Optional[str] = Field(None, max_length=120)
    education_level: Optional[Literal["", "Cử nhân", "Kỹ sư", "Thạc sĩ", "Tiến sĩ"]] = None

    @field_validator("student_name")
    @classmethod
    def _collapse_inner_spaces(cls, value: Optional[str]) -> Optional[str]:
        return " ".join(value.split()) if value is not None else value

    @field_validator("date_of_birth")
    @classmethod
    def _validate_date_of_birth(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return value
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError("Ngày sinh phải theo định dạng YYYY-MM-DD.")
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("Ngày sinh không hợp lệ.") from exc
        if parsed > date.today():
            raise ValueError("Ngày sinh không được ở tương lai.")
        if parsed.year < 1900:
            raise ValueError("Ngày sinh không hợp lệ.")
        return value

    @field_validator("personal_email")
    @classmethod
    def _validate_personal_email(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return value
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Email cá nhân không đúng định dạng.")
        return value

class CourseConditionItem(BaseModel):
    code: str
    type: str # PREREQUISITE | COREQUISITE | PRIOR

class CourseRule(BaseModel):
    code: str
    name: str
    suggested_semester: Optional[int] = None
    credits: float = 0.0
    is_compulsory: bool = False
    category: Optional[str] = ""
    raw_condition: Optional[str] = ""
    condition_tree: List[List[CourseConditionItem]] = []
    flat_prerequisites: List[str] = []
    flat_prior_courses: List[str] = []
    flat_corequisites: List[str] = []
    min_credits_accumulated: int = 0

class StudentGradeItem(BaseModel):
    code: str
    name: str
    credits: float
    letter_grade: str
    numeric_grade: float
    is_passed: bool
    semester: Optional[str] = None
    midterm_grade: Optional[float] = None
    final_grade: Optional[float] = None
    class_code: Optional[str] = None

class StudentProfile(BaseModel):
    info: Dict[str, str]
    total_courses_completed: int
    passed_courses: List[StudentGradeItem]
    failed_courses: List[StudentGradeItem]
    transcript: List[StudentGradeItem]

class CheckEligibilityRequest(BaseModel):
    course_code: str
    simulated_passed_codes: Optional[List[str]] = None


class AdvisingMemoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    target_track: Optional[str] = Field(None, pattern=r"^MOD([1-9]\d?)$")
    max_credits: Optional[int] = Field(None, ge=1, le=30, strict=True)
    target_cpa: Optional[float] = Field(None, ge=0, le=4, allow_inf_nan=False)

class CheckEligibilityResponse(BaseModel):
    course_code: str
    course_name: str
    is_eligible: bool
    status: str # ELIGIBLE | BLOCKED | ALREADY_PASSED | NOT_FOUND | UNVERIFIED
    reasons: List[str] = []
    missing_prerequisites: List[str] = []
    missing_prior_courses: List[str] = []
    # Khi điều kiện có phép OR, mỗi nhánh được giữ riêng để UI/chatbot không
    # diễn giải nhầm danh sách hợp (A hoặc B) thành bắt buộc học cả A và B.
    missing_alternative_branches: List[Dict[str, Any]] = []
    satisfied_branch: Optional[List[Dict[str, str]]] = None

class GradeDistributionItem(BaseModel):
    letter: str
    credits: float
    percent: int


class TermGradeStatItem(BaseModel):
    semester: str
    gpa: float
    cpa: Optional[float] = None
    credits: float


class GradeStats(BaseModel):
    distribution: List[GradeDistributionItem] = Field(default_factory=list)
    total_credits: float = 0.0
    unassigned_credits: float = 0.0
    terms: List[TermGradeStatItem] = Field(default_factory=list)


class DegreeAuditResponse(BaseModel):
    student_info: Dict[str, Any]
    curriculum: Dict[str, Any]
    cpa: float
    warning_level: Optional[int]
    warning_status: str = "unverified"
    warning_description: str
    warning_basis: str = ""
    debt_credits: float = 0.0
    credit_limit: Dict[str, Any]
    total_credits_accumulated: float
    total_credits_required: float
    completion_percentage: float
    passed_count: int
    failed_count: int
    unlearned_compulsory_courses: List[Dict[str, Any]]
    unlearned_elective_courses: List[Dict[str, Any]]
    graduation_group_audit: List[Dict[str, Any]] = []
    non_credit_requirements: List[Dict[str, Any]] = []
    academic_classification: Optional[Dict[str, Any]] = None
    # Hạng tốt nghiệp dự kiến (Điều 15): tách khỏi xếp loại học lực hiện tại.
    graduation_rank_projection: Optional[Dict[str, Any]] = None
    target_kha_advice: Optional[Dict[str, Any]] = None
    grade_stats: GradeStats = Field(default_factory=GradeStats)
    graduation_ready: bool
    graduation_status: str = "unverified"
    pending_requirements: List[str]

class RecommendationRequest(BaseModel):
    target_track: Optional[str] = None  # MOD1 ... MOD6
    max_credits: Optional[int] = Field(20, ge=1, le=30)
    is_summer_term: Optional[bool] = False

class RecommendedCourseItem(BaseModel):
    code: str
    name: str
    credits: float
    suggested_semester: Optional[int]
    is_compulsory: bool
    category: str
    priority_reason: str
    prerequisite_summary: str

class RecommendationResponse(BaseModel):
    target_track: Optional[str]
    track_name: Optional[str]
    total_credits_suggested: float
    max_allowed_credits: int
    recommended_courses: List[RecommendedCourseItem]
    advice_note: str

class ImpactSimulationRequest(BaseModel):
    failed_course_code: str

class ImpactSimulationResponse(BaseModel):
    failed_course_code: str
    failed_course_name: str
    direct_blocked_courses: List[Dict[str, Any]]
    direct_at_risk_courses: List[Dict[str, Any]] = []
    indirect_blocked_courses: List[Dict[str, Any]]
    total_blocked: int
    severity: str # HIGH | MEDIUM | LOW
    analysis: str

class ChatMessage(BaseModel):
    role: str # user | assistant
    content: str

class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    history: Optional[List[ChatMessage]] = []
    conversation_id: Optional[str] = None

class ChatResponse(BaseModel):
    reply: str
    conversation_id: Optional[str] = None
    intent: Optional[str] = None
    suggested_actions: Optional[List[str]] = []
    data_context: Optional[Dict[str, Any]] = None
    sources: Optional[List[Dict[str, str]]] = []
    model_used: Optional[str] = None

class ConversationCreateRequest(BaseModel):
    title: Optional[str] = None

class ConversationUpdateRequest(BaseModel):
    title: Optional[str] = None
    is_archived: Optional[bool] = None
    is_pinned: Optional[bool] = None


class CttHtmlParseRequest(BaseModel):
    """Nhập mã nguồn HTML DevExpress copy từ trang CTT (An toàn 100%)."""
    html_content: str = Field(..., min_length=1, max_length=1_000_000)

    @field_validator("html_content")
    @classmethod
    def _require_html_table(cls, value: str) -> str:
        lowered = value.lower()
        if "<table" not in lowered and "<tr" not in lowered:
            raise ValueError("Nội dung HTML cần chứa bảng điểm (<table> hoặc <tr>).")
        return value


class UpcomingCourseItem(BaseModel):
    code: str
    name: str
    credits: Optional[float] = None
    source: str
    suggested_semester: Optional[int] = None
    is_compulsory: bool = False
    credits_known: bool = True


class ImprovementCandidateItem(BaseModel):
    code: str
    name: str
    credits: float
    current_letter_grade: str
    current_numeric_grade: float
    is_failed: bool
    priority: str
    reason: str
    projections: Dict[str, Dict[str, float]]
    efficiency_score: float
    category: str = "improve"
    max_delta_cpa: float = 0.0
    in_current_term: bool = False


class CourseImprovementResponse(BaseModel):
    current_cpa: float
    current_classification: Dict[str, Any]
    total_credits: float
    total_candidates: int
    improve_candidates: List[ImprovementCandidateItem]
    summary: str
    cpa_credits: float = 0.0
    has_transcript: bool = True
    honors_rule: Dict[str, Any] = Field(default_factory=dict)
    classification_ladder: List[Dict[str, Any]] = Field(default_factory=list)
    cpa_points: float = 0.0
    upcoming_courses: List[UpcomingCourseItem] = Field(default_factory=list)
    program_projection: Optional[Dict[str, float]] = None


class CampusLocationItem(BaseModel):
    name: str
    code: Optional[str] = None
    category: str
    center: Dict[str, Optional[float]]
    google_maps_url: str


class CampusLocationResponse(BaseModel):
    locations: List[CampusLocationItem]
    total: int


class TimetableItem(BaseModel):
    id: str
    course_code: str
    course_name: str
    class_code: str
    room: str
    day_of_week: int  # 2: Thứ 2 ... 7: Thứ 7, 8: CN
    start_period: Optional[int] = None  # CTT may publish clock times only.
    end_period: Optional[int] = None
    time_str: str
    weeks: str
    lecturer: Optional[str] = None
    is_temp: bool = False
    # Cột phụ trên CTT (parser bản 3); rỗng khi CTT không có.
    class_type: str = ""
    group: str = ""
    note: str = ""
    teaching_mode: str = ""
    online_link: str = ""
    teams_code: str = ""


class SchoolServiceMeta(BaseModel):
    status: str = "not_synced"
    message: str = ""
    source_url: str = ""
    synced_at: Optional[str] = None
    last_attempt_at: Optional[str] = None
    tables: List[Dict[str, Any]] = []
    records: List[Dict[str, Any]] = []
    source_type: str = "ctt"


class TimetableResponse(SchoolServiceMeta):
    semester: str = ""
    items: List[TimetableItem]
    total_classes: int
    has_temp: bool = False


class ExamScheduleItem(BaseModel):
    course_code: str
    course_name: str
    exam_date: str
    exam_time: str
    room: str
    exam_type: str = ""
    student_index: Optional[str] = None
    notes: Optional[str] = None
    class_code: str = ""


class ExamScheduleResponse(SchoolServiceMeta):
    semester: str = ""
    exams: List[ExamScheduleItem]
    total: int


class TuitionItem(BaseModel):
    semester: str
    tuition_fee: Optional[float] = None
    paid: Optional[float] = None
    debt: Optional[float] = None
    deadline: Optional[str] = None
    status: str = ""


class TuitionResponse(SchoolServiceMeta):
    student_id: str
    current_debt: Optional[float] = None
    semesters: List[TuitionItem]
    charges: List[Dict[str, Any]] = []
    payments: List[Dict[str, Any]] = []


class ToeicResponse(SchoolServiceMeta):
    student_id: str
    score: Optional[float] = None
    max_score: Optional[int] = None
    required_score: Optional[int] = None
    is_qualified: Optional[bool] = None
    test_date: Optional[str] = None
    certificate_type: str = ""


class ClassmateItem(BaseModel):
    student_id: str
    student_name: str
    class_name: str


class ClassmatesResponse(SchoolServiceMeta):
    class_code: str
    course_name: str
    lecturer: str
    room: str
    students: List[ClassmateItem]
    total: int
    available_classes: List[Dict[str, str]] = []


class CourseReviewItem(BaseModel):
    id: str
    course_code: str
    course_name: Optional[str] = None
    rating: int
    difficulty: str
    attendance: str
    comment: str
    author: str
    created_at: str


class CourseReviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    rating: int = Field(..., ge=1, le=5)
    difficulty: str = Field(..., min_length=1, max_length=40)
    attendance: str = Field(..., min_length=1, max_length=60)
    comment: str = Field(..., min_length=3, max_length=2000)
    author: Optional[str] = Field(None, max_length=80)
