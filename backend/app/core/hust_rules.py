"""
Quy chế đào tạo và hằng số học tập Đại học Bách khoa Hà Nội (HUST)
Dùng chung cho mọi CTĐT đại học; số tín chỉ riêng của từng CTĐT nằm trong dataset.
"""

import math
import re
from typing import Any, Dict, Iterable, Optional, TypedDict

GRADE_TO_SCALE4 = {
    "A+": 4.0,
    "A": 4.0,
    "B+": 3.5,
    "B": 3.0,
    "C+": 2.5,
    "C": 2.0,
    "D+": 1.5,
    "D": 1.0,
    "F": 0.0
}

PASSING_GRADES = {"A+", "A", "B+", "B", "C+", "C", "D+", "D"}

# QĐ 5445/QĐ-ĐHBK (Quy chế đào tạo 2025):
# - Điều 11.2a: SV không bị cảnh báo đăng ký 12–24 TC kỳ chính, tối đa 8 TC kỳ hè.
# - Điều 19.2a: chỉ SV cảnh báo từ mức 2 trở lên bị hạn chế còn 8–14 TC kỳ chính
#   (CTĐT chuẩn; ELITECH/hợp tác quốc tế là 8–18 TC). Mức 1 không bị hạn chế.
CREDIT_LIMITS = {
    0: {"min": 12, "max": 24, "summer_max": 8, "desc": "Bình thường"},
    1: {"min": 12, "max": 24, "summer_max": 8, "desc": "Cảnh báo học tập mức 1"},
    2: {"min": 8, "max": 14, "summer_max": 8,
        "desc": "Cảnh báo học tập mức 2 (hạn chế khối lượng học tập)"},
    3: {"min": 8, "max": 14, "summer_max": 8,
        "desc": "Cảnh báo học tập mức 3 (lần thứ hai liên tiếp sẽ bị buộc thôi học)"}
}

# Điều 19.1c: số TC nợ đọng từ đầu khóa lớn hơn 24 -> cảnh báo mức 3.
MAX_DEBT_CREDITS_BEFORE_LEVEL3 = 24

_GRADE_TOKEN = re.compile(r"(?<![A-Z0-9])([ABCD]\+?|F)\s*$")


def parse_grade_from_line(line: str) -> Optional[str]:
    """Lấy điểm chữ từ một dòng bảng điểm copy từ CTT.

    Điểm chữ nằm ở cuối dòng, sau tên học phần, nên lấy token cuối cùng để
    tên như "Ngôn ngữ C" không bị đọc thành điểm C. Trả về None nếu không có
    điểm; không được tự gán điểm thay sinh viên.
    """
    matches = _GRADE_TOKEN.findall(line.upper())
    return matches[-1] if matches else None


def debt_credits(profile: Dict[str, Any]) -> float:
    """Số TC nợ đọng: học phần có điểm F mà chưa học lại đạt."""
    passed = {item["code"] for item in profile.get("passed_courses", [])}
    owed: Dict[str, float] = {}
    for item in profile.get("failed_courses", []):
        if item["code"] not in passed:
            owed[item["code"]] = float(item.get("credits", 0.0))
    return sum(owed.values())


def assess_academic_warning(profile: Dict[str, Any]) -> Dict[str, Any]:
    """Xác định mức cảnh báo học tập theo Điều 19 QĐ 5445.

    Mức 1/2 phụ thuộc số TC không đạt trong từng học kỳ (Điều 19.1a,b), mà
    bảng điểm hiện không có thông tin học kỳ. Vì vậy ưu tiên mức cảnh báo
    khai báo trong hồ sơ (lấy từ CTT); nếu không có thì chỉ áp dụng được
    quy tắc nợ đọng > 24 TC (Điều 19.1c).
    """
    owed = debt_credits(profile)
    declared = profile.get("info", {}).get("warning_level")
    if declared is not None and str(declared).strip() != "":
        level = max(0, min(3, int(declared)))
        basis = "Mức cảnh báo đồng bộ trực tiếp từ CTT" if profile.get("info", {}).get("warning_source") == "ctt" else "Mức cảnh báo khai báo trong hồ sơ (theo CTT)"
    elif owed > MAX_DEBT_CREDITS_BEFORE_LEVEL3:
        level = 3
        basis = (f"Nợ đọng {owed:g} TC > {MAX_DEBT_CREDITS_BEFORE_LEVEL3} TC "
                 "(Điều 19.1c QĐ 5445)")
    else:
        level = None
        basis = (
            "Không có mức cảnh báo trong hồ sơ; bảng điểm chưa có thông tin học kỳ "
            "nên chưa xét được Điều 19.1a,b"
        )
    return {"level": level, "basis": basis, "debt_credits": owed,
            "status": "unverified" if level is None else "determined"}


def credit_limits_for_warning(warning: Dict[str, Any]) -> Dict[str, Any]:
    """Hạn mức theo mức cảnh báo; chưa biết mức thì dùng hạn mức thận trọng 8–14 TC."""
    if warning["level"] is None:
        return {**CREDIT_LIMITS[2], "is_provisional": True,
                "desc": "Hạn mức lập kế hoạch tạm thời; cần đối chiếu mức cảnh báo trên CTT"}
    return {**CREDIT_LIMITS[warning["level"]], "is_provisional": False}

# Hằng số học vụ chung đặt ở đây; tổng tín chỉ riêng của từng CTĐT (126, 132, ...)
# được nạp từ dataset CTĐT có phiên bản tương ứng.
MIN_GRADUATION_CPA = 2.0

HONORS_RETAKE_RATIO = 0.05


class GradeAttempt(TypedDict):
    scale4: float
    credits: float
    letter: str
    name: str


def best_attempts(transcript: Iterable[Dict[str, Any]]) -> Dict[str, GradeAttempt]:
    """Điểm lần cao nhất được công nhận là điểm chính thức của học phần."""
    best: Dict[str, GradeAttempt] = {}
    for item in transcript:
        code = item["code"]
        credits = float(item.get("credits", 0.0))
        if code.startswith("PE") or credits <= 0:
            continue
        letter = item.get("letter_grade", "")
        scale4 = float(item.get("numeric_grade", GRADE_TO_SCALE4.get(letter, 0.0)))
        if code not in best or scale4 > best[code]["scale4"]:
            best[code] = {
                "scale4": scale4,
                "credits": credits,
                "letter": letter,
                "name": item.get("name") or code,
            }
    return best


GRADE_ORDER = tuple(GRADE_TO_SCALE4.keys())

_SEMESTER_PATTERN = re.compile(r"^\s*(20\d{2})[.\-_]?([123])\s*$")
_SEMESTER_LABEL = r"(?:học\s*k[ỳì]|k[ỳì]\s*học|semester)\s*[:\-]?\s*"
# "2022-2023" là năm học, không phải kỳ 20232.
_SEMESTER_HEADING = re.compile(_SEMESTER_LABEL + r"(20\d{2}[.\-_]?[123])(?!\d|[.\-_]\d)", re.IGNORECASE)
_NUMBERED_HEADING = re.compile(r"^\W*" + _SEMESTER_LABEL + r"\d", re.IGNORECASE)


def normalize_semester(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    match = _SEMESTER_PATTERN.match(str(raw))
    return f"{match.group(1)}{match.group(2)}" if match else None


def read_semester_heading(text: str) -> tuple[bool, Optional[str]]:
    """(có phải dòng học kỳ, kỳ YYYYS). Dòng học kỳ không đọc được thì trả (True, None)."""
    match = _SEMESTER_HEADING.search(text)
    if match:
        return True, normalize_semester(match.group(1))
    return bool(_NUMBERED_HEADING.match(text)), None


def _attempt_scale4(item: Dict[str, Any]) -> float:
    letter = str(item.get("letter_grade", "")).strip().upper()
    numeric = item.get("numeric_grade")
    if numeric is not None:
        return float(numeric)
    return float(GRADE_TO_SCALE4.get(letter, 0.0))


def _build_grade_distribution(best: Dict[str, GradeAttempt]) -> tuple[list[Dict[str, Any]], float | int]:
    credits_by_letter: Dict[str, float] = {letter: 0.0 for letter in GRADE_ORDER}
    for attempt in best.values():
        letter = str(attempt.get("letter", "")).strip().upper()
        if letter in credits_by_letter:
            credits_by_letter[letter] += float(attempt.get("credits", 0.0))

    total_credits = sum(credits_by_letter.values())
    if total_credits <= 0:
        return [], 0

    raw_percents = {
        letter: (credits_by_letter[letter] / total_credits * 100.0) if credits_by_letter[letter] > 0 else 0.0
        for letter in GRADE_ORDER
    }
    percents = {letter: int(math.floor(raw_percents[letter])) for letter in GRADE_ORDER}
    remainder = 100 - sum(percents.values())
    if remainder > 0:
        positive_letters = [letter for letter in GRADE_ORDER if credits_by_letter[letter] > 0]
        positive_letters.sort(
            key=lambda letter: (-(raw_percents[letter] - percents[letter]), GRADE_ORDER.index(letter))
        )
        for letter in positive_letters[:remainder]:
            percents[letter] += 1

    distribution = [
        {"letter": letter, "credits": round(credits_by_letter[letter], 2), "percent": percents[letter]}
        for letter in GRADE_ORDER
    ]
    return distribution, round(total_credits, 2)


def _unassigned_cpa_credits(items: list[Dict[str, Any]], best: Dict[str, GradeAttempt]) -> float:
    """Tín chỉ của môn có bất kỳ lần học nào thiếu kỳ.

    Lần F thua vẫn làm thay đổi CPA của các kỳ trước khi học lại.
    """
    unknown_codes = {
        item["code"]
        for item in items
        if item["code"] in best
        and float(item.get("credits", 0.0)) > 0
        and normalize_semester(item.get("semester")) is None
    }
    return round(sum(float(best[code]["credits"]) for code in unknown_codes), 2)


def _build_term_trends(items: list[Dict[str, Any]], has_unassigned: bool) -> list[Dict[str, Any]]:
    semester_items: Dict[str, list[Dict[str, Any]]] = {}
    for item in items:
        sem = normalize_semester(item.get("semester"))
        if sem is not None:
            semester_items.setdefault(sem, []).append(item)

    terms = []
    cumulative_items: list[Dict[str, Any]] = []
    for sem in sorted(semester_items):
        term_list = semester_items[sem]
        cumulative_items.extend(term_list)

        term_points = 0.0
        term_credits = 0.0
        for item in term_list:
            code = str(item.get("code", ""))
            credits = float(item.get("credits", 0.0))
            if code.startswith("PE") or credits <= 0:
                continue
            term_points += _attempt_scale4(item) * credits
            term_credits += credits

        if term_credits <= 0:
            continue

        term_cpa = None if has_unassigned else cpa_from_attempts(best_attempts(cumulative_items))[0]
        terms.append({
            "semester": sem,
            "gpa": round(term_points / term_credits, 2),
            "cpa": term_cpa,
            "credits": round(term_credits, 2),
        })
    return terms


def compute_grade_stats(transcript: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    """Tính phân bố điểm chữ (best_attempts) và xu hướng GPA/CPA theo từng học kỳ."""
    items = list(transcript or [])
    if not items:
        return {"distribution": [], "terms": [], "total_credits": 0, "unassigned_credits": 0}

    best = best_attempts(items)
    distribution, total_credits_out = _build_grade_distribution(best)
    if total_credits_out <= 0:
        return {"distribution": [], "terms": [], "total_credits": 0, "unassigned_credits": 0}

    unassigned_credits = _unassigned_cpa_credits(items, best)
    terms = _build_term_trends(items, has_unassigned=unassigned_credits > 0)
    return {
        "distribution": distribution,
        "total_credits": total_credits_out,
        "unassigned_credits": unassigned_credits,
        "terms": terms,
    }


def cpa_from_attempts(best: Dict[str, GradeAttempt]) -> tuple[float, float, float]:
    points = sum(item["scale4"] * item["credits"] for item in best.values())
    credits = sum(item["credits"] for item in best.values())
    return (round(points / credits, 2) if credits else 0.0), points, credits


# Xếp loại học lực và tốt nghiệp theo Quy chế Đào tạo ĐHBK Hà Nội (thang 4.0)
ACADEMIC_CLASSIFICATIONS = [
    {"rank": "Xuất sắc", "color": "#10b981", "min_cpa": 3.60, "desc": "CPA ≥ 3.60"},
    {"rank": "Giỏi", "color": "#38bdf8", "min_cpa": 3.20, "desc": "3.20 ≤ CPA < 3.60"},
    {"rank": "Khá", "color": "#818cf8", "min_cpa": 2.50, "desc": "2.50 ≤ CPA < 3.20"},
    {"rank": "Trung bình", "color": "#f59e0b", "min_cpa": 2.00,
     "desc": "2.00 ≤ CPA < 2.50 (Đủ điều kiện tốt nghiệp)"},
    {"rank": "Yếu", "color": "#ef4444", "min_cpa": 1.00,
     "desc": "1.00 ≤ CPA < 2.00 (Chưa đủ chuẩn tốt nghiệp)"},
    {"rank": "Kém", "color": "#dc2626", "min_cpa": 0.0, "desc": "CPA < 1.00"},
]


def get_academic_classification(cpa: float) -> dict:
    for classification in ACADEMIC_CLASSIFICATIONS:
        if cpa >= classification["min_cpa"]:
            return classification.copy()
    return ACADEMIC_CLASSIFICATIONS[-1].copy()
