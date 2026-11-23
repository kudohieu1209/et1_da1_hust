"""Local, user-operated CTT sign-in. Credentials never pass through our API.

Each attempt owns a fresh browser context. Only fixed CTT URLs are read after
the user signs in; neither browser cookies nor raw HTML leave this module.
"""
from __future__ import annotations

import hashlib
import logging
import math
import re
import secrets
import threading
import time
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Callable
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup

from app.core.config import CTT_BROWSER_CHANNEL, CTT_LOGIN_TIMEOUT_SECONDS
from app.core.hust_rules import GRADE_TO_SCALE4, PASSING_GRADES
from app.services.ctt_service import (
    CTT_BASE_URL, DEFAULT_HEADERS, LOGIN_URL, STUDENT_GRADE_URL, STUDENT_MARKS_URL, ctt_parser,
)

logger = logging.getLogger(__name__)


class SchoolPortalError(ValueError):
    pass


def _fold(value: str) -> str:
    value = unicodedata.normalize("NFD", value.lower().replace("đ", "d"))
    return " ".join("".join(c for c in value if not unicodedata.combining(c)).split()).strip(" :")


LABELS = {
    "ma so sinh vien": "student_id", "ma sinh vien": "student_id", "mssv": "student_id",
    "ho va ten": "student_name", "ho ten": "student_name", "ten sinh vien": "student_name",
    "lop sinh vien": "class_name", "lop quan ly": "class_name", "lop": "class_name",
    "lop hoc": "class_name",
    "email": "email", "email sinh vien": "email", "thu dien tu": "email",
    "ngay sinh": "date_of_birth", "sinh ngay": "date_of_birth", "ngay thang nam sinh": "date_of_birth", "ngay sinh nhat": "date_of_birth",
    "dien thoai": "phone", "so dien thoai": "phone", "dien thoai di dong": "phone", "dtdd": "phone", "sdt": "phone",
    "email ca nhan": "personal_email", "thu dien tu ca nhan": "personal_email", "email khac": "personal_email", "email lien he": "personal_email",
    "he dao tao": "education_level", "bac dao tao": "education_level",
    "khoa/vien": "faculty", "khoa / vien": "faculty", "khoa vien": "faculty",
    "truong": "faculty", "don vi": "faculty", "don vi dao tao": "faculty", "vien": "faculty",
}
_PROFILE_EMAIL_LABEL_KEY = "email"
ID_SUFFIXES = {
    "lblmssv": "student_id", "lbmssv": "student_id", "lblstudentid": "student_id",
    "lblstudentcode": "student_id", "lblmasinhvien": "student_id", "lbmasinhvien": "student_id",
    "lblhoten": "student_name", "lbhoten": "student_name", "lblfullname": "student_name",
    "lblstudentname": "student_name", "lbfullname": "student_name", "lbllop": "class_name",
    "lblclassname": "class_name", "lblclass": "class_name", "lblophoc": "class_name",
}


_SUPPLEMENTARY_FIELDS = {"date_of_birth", "phone", "personal_email", "education_level", "faculty"}
_STOP_LABELS = set(LABELS) | {
    "gioi tinh", "khoa", "nganh", "khoa hoc", "diem", "stt", "so tin chi", "diem chu", "trang thai",
}
_EXTERNAL_SECTION_RE = re.compile(
    r"\b(?:gia dinh|quan he gia dinh|thong tin ve cha|thong tin cha|thong tin me|ho ten cha|ho ten me|"
    r"cha me|bo me|phu huynh|nguoi giam ho|nguoi bao tin|lien he khan cap|co van hoc tap)\b"
)
_STUDENT_SECTION_RE = re.compile(
    r"\b(?:thong tin sinh vien|thong tin ca nhan|ho so sinh vien|ly lich sinh vien|thong tin chung|cap nhat ho so|so yeu ly lich)\b"
)
_EXTERNAL_LABEL_RE = re.compile(
    r"\b(?:cha|me|bo|vo|chong|con|anh|chi|em|gia dinh|phu huynh|giam ho|bao tin|khan cap|co van|giang vien|gvcn)\b"
)


def _label_key(label: str) -> tuple[str | None, str]:
    cleaned = re.sub(r"\([^)]*\)|\*+", " ", str(label or ""))
    cleaned = re.sub(r"\s*,\s*", " ", cleaned)
    folded = _fold(cleaned)
    return LABELS.get(folded), folded


def _prepare_ctt_soup(html: str) -> BeautifulSoup:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    for table in soup.find_all(
        "table",
        id=re.compile(r"(?:gvResults|gvCourseMarks|gvStudentProgram|gvClassGrade|gvTimetable).*DXMainTable", re.I),
    ):
        table.decompose()
    return soup


def _control_value(el) -> str:
    if el is None:
        return ""
    if el.name == "input":
        kind = str(el.get("type") or "text").lower()
        if kind in {"hidden", "password", "submit", "button", "checkbox", "radio"}:
            return ""
        return str(el.get("value") or "")
    if el.name == "select":
        selected_opt = el.select_one("option[selected]")
        return selected_opt.get_text(" ", strip=True) if selected_opt else ""
    if el.name == "textarea":
        return el.get_text(" ", strip=True)
    controls = el.select(
        'input:not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="button"]):'
        'not([type="checkbox"]):not([type="radio"]), select, textarea'
    )
    if controls:
        vals = [v for v in (_control_value(c).strip() for c in controls) if v]
        if len(vals) == 3 and all(re.fullmatch(r"\d{1,4}", v) for v in vals):
            return "/".join(vals)
        if vals:
            return vals[0]
    return el.get_text(" ", strip=True)


def _normalize_field_value(key: str, raw_value: str) -> str | None:
    value = unicodedata.normalize("NFC", " ".join(str(raw_value or "").split()).strip(" :"))
    if not value or len(value) > 160 or _fold(value) in _STOP_LABELS:
        return None
    if key == "student_id" and not re.fullmatch(r"[0-9]{8}", value):
        return None
    if key == "student_name" and (sum(c.isalpha() for c in value) < 3 or re.search(r"[0-9:@<>]", value)):
        return None
    if key == "email" and not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
        return None
    if key == "class_name" and not re.search(r"[0-9]", value):
        return None
    if key == "date_of_birth":
        m_dmy = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+.*)?", value)
        m_prose = re.fullmatch(r"(?:ng[aà]y\s*)?(\d{1,2})\s*th[aá]ng\s*(\d{1,2})\s*n[aă]m\s*(\d{4})", value, flags=re.I)
        m_ymd = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?", value)
        try:
            if m_dmy:
                parsed_dob = datetime(int(m_dmy[3]), int(m_dmy[2]), int(m_dmy[1])).date()
            elif m_prose:
                parsed_dob = datetime(int(m_prose[3]), int(m_prose[2]), int(m_prose[1])).date()
            elif m_ymd:
                parsed_dob = datetime(int(m_ymd[1]), int(m_ymd[2]), int(m_ymd[3])).date()
            else:
                return None
        except ValueError:
            return None
        if parsed_dob > datetime.now(timezone.utc).date() or parsed_dob.year < 1900:
            return None
        return parsed_dob.isoformat()
    if key == "phone" and not re.fullmatch(r"\+?[0-9][0-9 .-]{7,14}", value):
        return None
    if key == "personal_email" and (len(value) > 120 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value)):
        return None
    if key == "education_level":
        folded_level = _fold(value)
        level_map = (
            ("cu nhan", "Cử nhân"),
            ("ky su", "Kỹ sư"),
            ("thac si", "Thạc sĩ"),
            ("tien si", "Tiến sĩ"),
        )
        matched_level = next((canonical for token, canonical in level_map if token in folded_level), None)
        return matched_level
    if key == "faculty":
        folded_faculty = _fold(value)
        if (
            sum(c.isalpha() for c in value) < 4
            or re.search(r"[:@<>]", value)
            or len(value.split()) < 2
            or not re.search(r"\b(?:truong|vien|khoa|school|faculty)\b", folded_faculty)
        ):
            return None
    return value


_DOB_ID_RE = re.compile(r"(?:ngaysinh|sinhnhat|dob|birthdate|birthday)", re.I)
_FAMILY_ID_RE = re.compile(r"father|mother|parent|giadinh|lienhe|covan", re.I)


def _extract_script_dob(raw_html: str) -> str | None:
    """Read ASP.NET / DevExpress date initializer scripts when static input value is omitted."""
    soup = BeautifulSoup(raw_html, "html.parser")
    for script in soup.find_all("script"):
        text = script.string or script.get_text() or ""
        if not text:
            continue
        for match in _DOB_ID_RE.finditer(text):
            ctx_start = max(0, match.start() - 80)
            ctx_end = min(len(text), match.end() + 450)
            snippet = text[ctx_start:ctx_end]
            if _FAMILY_ID_RE.search(text[max(0, match.start() - 60):match.end() + 40]):
                continue
            js_date = re.search(r"new\s+Date\(\s*(19\d{2}|20\d{2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})", snippet)
            if js_date:
                try:
                    year, month_idx, day = int(js_date[1]), int(js_date[2]), int(js_date[3])
                    parsed = datetime(year, month_idx + 1, day).date()
                    if 1900 <= parsed.year and parsed <= datetime.now(timezone.utc).date():
                        return parsed.isoformat()
                except ValueError:
                    pass
            str_date = re.search(r"""['"](\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})['"]""", snippet)
            if str_date:
                normalized = _normalize_field_value("date_of_birth", str_date[1])
                if normalized:
                    return normalized
    return None


def parse_supplementary_profile(html: str) -> dict:
    """Extract optional contact/degree metadata from profile pages without failing on family contacts."""
    soup = _prepare_ctt_soup(html)
    found: dict[str, str] = {}
    in_external_section = False

    def record(label: str, raw_value: str):
        key, folded_label = _label_key(label)
        if not folded_label or _EXTERNAL_LABEL_RE.search(folded_label):
            return
        if key == _PROFILE_EMAIL_LABEL_KEY:
            candidate_email = _normalize_field_value("personal_email", raw_value)
            if candidate_email and not candidate_email.lower().endswith(("@sis.hust.edu.vn", "@hust.edu.vn")):
                found.setdefault("personal_email", candidate_email)
            return
        if key not in _SUPPLEMENTARY_FIELDS or key in found:
            return
        normalized = _normalize_field_value(key, raw_value)
        if normalized is not None:
            found[key] = normalized

    for node in soup.find_all(["h1", "h2", "h3", "h4", "legend", "caption", "tr", "label", "dt"]):
        if node.name == "tr":
            cells = node.find_all(["td", "th"], recursive=False)
            if not cells:
                continue
            if len(cells) == 1:
                if not cells[0].find("table"):
                    section_text = _fold(cells[0].get_text(" ", strip=True))
                    if len(section_text) <= 80:
                        if _EXTERNAL_SECTION_RE.search(section_text):
                            in_external_section = True
                        elif _STUDENT_SECTION_RE.search(section_text):
                            in_external_section = False
                continue
            if in_external_section or all(c.name == "th" for c in cells):
                continue
            for index in range(len(cells) - 1):
                if cells[index].find("tr") or cells[index + 1].name == "th":
                    continue
                next_val = _control_value(cells[index + 1])
                if (
                    _label_key(cells[index].get_text(" ", strip=True))[0] == "date_of_birth"
                    and re.fullmatch(r"\d{1,2}", next_val.strip())
                    and index + 3 < len(cells)
                ):
                    parts = [_control_value(cells[index + k]).strip() for k in (1, 2, 3)]
                    if all(re.fullmatch(r"\d{1,4}", p) for p in parts):
                        next_val = "/".join(parts)
                record(cells[index].get_text(" ", strip=True), next_val)
        elif node.name == "label":
            if in_external_section:
                continue
            label_text = node.get_text(" ", strip=True)
            if node.get("for"):
                target_id = str(node["for"])
                if not _FAMILY_ID_RE.search(target_id):
                    target = soup.find(id=target_id)
                    if target:
                        record(label_text, _control_value(target))
            if node.parent and _label_key(label_text)[0] in _SUPPLEMENTARY_FIELDS:
                sibling = node.find_next_sibling(["div", "span", "input", "select", "p"])
                if sibling:
                    record(label_text, _control_value(sibling))
        elif node.name == "dt":
            if in_external_section:
                continue
            sibling_dd = node.find_next_sibling("dd")
            if sibling_dd:
                record(node.get_text(" ", strip=True), _control_value(sibling_dd))
        else:
            section_text = _fold(node.get_text(" ", strip=True))
            if len(section_text) <= 80:
                if _EXTERNAL_SECTION_RE.search(section_text):
                    in_external_section = True
                elif _STUDENT_SECTION_RE.search(section_text):
                    in_external_section = False

    if "date_of_birth" not in found:
        for tag in soup.find_all(id=True):
            tag_id = str(tag["id"])
            if _DOB_ID_RE.search(tag_id) and not _FAMILY_ID_RE.search(tag_id):
                normalized_dob = _normalize_field_value("date_of_birth", _control_value(tag))
                if normalized_dob:
                    found["date_of_birth"] = normalized_dob
                    break

    in_external_lines = False
    lines = [line.strip() for line in soup.get_text("\n", strip=True).splitlines() if line.strip()]
    for index, line in enumerate(lines):
        folded_line = _fold(line)
        if _EXTERNAL_SECTION_RE.search(folded_line):
            in_external_lines = True
            continue
        if _STUDENT_SECTION_RE.search(folded_line):
            in_external_lines = False
            continue
        if in_external_lines:
            continue
        if ":" in line:
            label, value = line.split(":", 1)
            record(label, value or (lines[index + 1] if index + 1 < len(lines) else ""))
        elif folded_line in LABELS and index + 1 < len(lines):
            record(line, lines[index + 1])

    if "date_of_birth" not in found:
        script_dob = _extract_script_dob(html)
        if script_dob:
            found["date_of_birth"] = script_dob

    return found


def parse_school_identity(html: str) -> dict:
    """Resolve profile labels without confusing grid headings with identity.

    IDs stay strict. Display fields compare Unicode-normalized, case-insensitive
    values; ambiguous optional fields do not invalidate an authenticated ID.
    """
    soup = _prepare_ctt_soup(html)
    candidates: dict[str, list[tuple[int, str]]] = {}

    def add(label: str, value: str, priority: int):
        key, _ = _label_key(label)
        if not key:
            return
        normalized = _normalize_field_value(key, value)
        if normalized is not None:
            candidates.setdefault(key, []).append((priority, normalized))

    for row in soup.find_all("tr"):
        cells = row.find_all(["td", "th"], recursive=False)
        for index in range(len(cells) - 1):
            add(cells[index].get_text(" ", strip=True), _control_value(cells[index + 1]), 2)
    for label_tag in soup.find_all("label", attrs={"for": True}):
        target = soup.find(id=label_tag["for"])
        if target:
            add(label_tag.get_text(" ", strip=True), _control_value(target), 2)
    for tag in soup.find_all(id=True):
        suffix = tag["id"].split("_")[-1].lower()
        key = ID_SUFFIXES.get(suffix)
        if key:
            label = next(label for label, field_name in LABELS.items() if field_name == key)
            add(label, tag.get_text(" ", strip=True), 3)
    lines = [line.strip() for line in soup.get_text("\n", strip=True).splitlines() if line.strip()]
    for index, line in enumerate(lines):
        if ":" in line:
            label, value = line.split(":", 1)
            add(label, value or (lines[index + 1] if index + 1 < len(lines) else ""), 1)
        elif _fold(line) in LABELS and index + 1 < len(lines):
            add(line, lines[index + 1], 1)
    found = {}
    for key, values in candidates.items():
        if key == "student_id":
            selected = values  # Never conceal a genuinely different labeled MSSV.
        else:
            best_priority = max(priority for priority, _ in values)
            selected = [(priority, value) for priority, value in values if priority == best_priority]
        distinct = {value.casefold() for _, value in selected}
        if len(distinct) > 1:
            logger.warning("CTT profile label ambiguity: field=%s candidates=%d", key, len(distinct))
            if key == "student_id":
                raise SchoolPortalError("Các nhãn MSSV trên CTT không khớp. Chưa lưu dữ liệu để tránh gắn nhầm tài khoản.")
            if key == "student_name":
                raise SchoolPortalError("Chưa xác định được họ tên thống nhất từ hồ sơ CTT. Chưa lưu dữ liệu.")
            continue  # Email/class are optional; never choose an arbitrary value.
        found[key] = max(selected, key=lambda item: (not item[1].isupper(), len(item[1])))[1]
    return found


def authenticated_ctt_html(url: str, html: str, status: int = 200) -> bool:
    parsed = urlsplit(url)
    if status != 200 or parsed.scheme != "https" or parsed.netloc.lower() != "ctt-sis.hust.edu.vn":
        return False
    if re.search(r"/account/(?:login|logout)\.aspx", parsed.path, re.I):
        return False
    soup = BeautifulSoup(html, "html.parser")
    if soup.select_one('input[type="password"]'):
        return False
    # A real anchor, not a reference in a script or an error page.
    return any(
        urlsplit(urljoin(CTT_BASE_URL, a.get("href", ""))).netloc.lower() == "ctt-sis.hust.edu.vn"
        and re.search(r"/(?:account/)?logout\.aspx$", urlsplit(a.get("href", "")).path, re.I)
        for a in soup.find_all("a", href=True)
    )


@dataclass
class SchoolSnapshot:
    info: dict
    transcript: list[dict]
    semesters: list[dict]
    services: dict = field(default_factory=dict)


def build_school_snapshot(pages: list[tuple[str, str]], grade_html: str) -> SchoolSnapshot:
    info: dict = {}
    for url, html in pages:
        if not authenticated_ctt_html(url, html):
            raise SchoolPortalError("Phiên CTT chưa được xác thực hoặc đã hết hạn. Vui lòng đăng nhập lại.")
        parsed = parse_school_identity(html)
        if info.get("student_id") and parsed.get("student_id") not in (None, info["student_id"]):
            raise SchoolPortalError("MSSV giữa các trang CTT không khớp. Chưa lưu dữ liệu.")
        for key, value in parsed.items():
            info.setdefault(key, value)
    if not info.get("student_id") or not info.get("student_name"):
        raise SchoolPortalError("Chưa đọc được MSSV và họ tên từ CTT. Chưa tạo tài khoản hay lưu bảng điểm.")
    soup = BeautifulSoup(grade_html, "html.parser")
    # Refuse a partial transcript rather than replacing a complete saved one.
    page_numbers = {a.get_text(strip=True) for a in soup.select('[class*="dxp-num"], [class*="dxpPageNumber"]')}
    if len(page_numbers) > 1 or re.search(r"Page\s+\d+\s+of\s+[2-9]\d*", soup.get_text(" "), re.I):
        raise SchoolPortalError("CTT đang chia bảng điểm thành nhiều trang. Chưa thay bảng điểm; hãy dùng mục dán toàn bộ bảng điểm.")
    result = ctt_parser.parse_transcript_html(grade_html)
    transcript = []
    seen = set()
    for item in result["transcript"]:
        letter = item.get("letter_grade", "")
        if letter not in GRADE_TO_SCALE4:
            continue  # Unreleased grades are never guessed from an exam score.
        if item.get("credits") is None:
            raise SchoolPortalError("Không xác định được số tín chỉ của học phần từ CTT. Chưa lưu bảng điểm.")
        credits = float(item["credits"])
        if not math.isfinite(credits) or not 0 <= credits <= 30:
            raise SchoolPortalError("CTT trả về số tín chỉ không hợp lệ. Chưa lưu bảng điểm.")
        key = (item["code"], item.get("semester"), letter, item.get("midterm_grade"), item.get("final_grade"))
        if key in seen:
            continue
        seen.add(key)
        transcript.append({**item, "credits": credits, "numeric_grade": GRADE_TO_SCALE4[letter],
                           "is_passed": letter in PASSING_GRADES})
    if not transcript:
        raise SchoolPortalError("Chưa đọc được học phần có điểm chữ từ CTT. Bảng điểm hiện tại được giữ nguyên.")
    return SchoolSnapshot(info, transcript, result.get("semesters", []))


def _school_page_ready(page) -> bool:
    """Only inspect an authenticated CTT document, never Office 365 form data.

    Read the origin and marker together: a URL observed before navigation may
    refer to a different document by the time a locator is evaluated.
    This page-controlled signal only schedules the read; identity and grades
    must come from _fetch_ctt_html's trusted Playwright request context.
    """
    from playwright.sync_api import Error
    parsed = urlsplit(page.url)
    if (parsed.scheme != "https" or parsed.netloc.lower() != "ctt-sis.hust.edu.vn"
            or re.search(r"/account/(?:login|logout)\.aspx", parsed.path, re.I)):
        return False
    try:
        return page.evaluate("""() => {
            if (location.origin !== 'https://ctt-sis.hust.edu.vn'
                || /\\/account\\/(login|logout)\\.aspx/i.test(location.pathname)
                || document.querySelector('input[type="password"]')) return false;
            return Array.from(document.querySelectorAll('a[href]')).some(a => {
                const target = new URL(a.href, location.href);
                return target.origin === location.origin && /\\/(account\\/)?logout\\.aspx$/i.test(target.pathname);
            });
        }""") is True
    except Error:
        return False  # An OAuth redirect can destroy the previous document.


def _wait_for_browser_activity(context, browser, cancel: threading.Event):
    """Pump events on the context, which survives tabs being replaced by SSO."""
    from playwright.sync_api import Error, TimeoutError as BrowserTimeout
    try:
        context.wait_for_event("page", timeout=700)
    except BrowserTimeout:
        pass  # No new tab is normal while the user enters email/password/MFA.
    except Error:
        if not browser.is_connected():
            raise SchoolPortalError("Trình duyệt đăng nhập đã ngắt kết nối trước khi xác thực xong. Chưa lưu dữ liệu CTT.") from None
        # A closing context must not cause a busy loop; the caller also applies
        # a short grace period for an empty page list during a window handoff.
        cancel.wait(.1)


def _fetch_ctt_html(page, url: str) -> dict:
    """Read CTT through Playwright's authenticated browser request context.

    The context shares browser cookies without trusting page-controlled JS.
    Both the requested origin and the returned origin remain validated.
    """
    target = urlsplit(url)
    if target.scheme != "https" or target.netloc.lower() != "ctt-sis.hust.edu.vn":
        raise SchoolPortalError("Không cho phép đọc dữ liệu ngoài cổng CTT.")
    response = page.context.request.get(url, timeout=30000)
    result = {"url": response.url, "status": response.status, "html": response.text()}
    if not authenticated_ctt_html(result["url"], result["html"], result["status"]):
        raise SchoolPortalError("Phiên CTT chưa được xác nhận hoặc đã hết hạn. Chưa đọc hay lưu bảng điểm.")
    return result


def _collect_school_services_with_fetcher(fetch_fn, identity_pages, cancel):
    from app.services.ctt_sections import PATHS, fold, parse_section
    synced_at = datetime.now(timezone.utc).isoformat()
    services = {}
    requirement_pages = [html for _, html in identity_pages]
    assessment_sources = [url for url, _ in identity_pages]
    exam_url = None
    assessment_urls = set()
    # Discover the student's real exam page; do not invent an API endpoint.
    for base, html in identity_pages:
        soup = BeautifulSoup(html, "html.parser")
        for link in soup.find_all("a", href=True):
            label = fold(link.get_text(" ", strip=True))
            target = urljoin(base, link["href"])
            parsed = urlsplit(target)
            safe = (parsed.scheme == "https" and parsed.netloc.lower() == "ctt-sis.hust.edu.vn"
                    and parsed.path.lower().endswith(".aspx") and not parsed.query
                    and (parsed.path.lower().startswith("/students/") or parsed.path.lower() == "/default.aspx"))
            if safe and any(x in label for x in ("thong tin sinh vien", "thong tin ca nhan", "ho so sinh vien", "thong tin hoc tap", "chung chi", "canh bao", "canh cao")):
                assessment_urls.add(target)
            if ("lich thi" in label and parsed.scheme == "https" and parsed.netloc.lower() == "ctt-sis.hust.edu.vn"
                    and parsed.path.lower().startswith("/students/") and parsed.path.lower().endswith(".aspx")):
                exam_url = target
    seen = {url for url, _ in identity_pages}
    for url in sorted(assessment_urls - seen)[:8]:
        if cancel.is_set():
            raise SchoolPortalError("Đã hủy kết nối CTT.")
        try:
            details = fetch_fn(url)
            if urlsplit(details['url']).path.lower() == urlsplit(url).path.lower():
                requirement_pages.append(details['html'])
                assessment_sources.append(details['url'])
        except Exception as exc:
            logger.warning("CTT assessment page failed: error_type=%s", type(exc).__name__)
    targets = {**PATHS, "exams": exam_url}
    for kind, path in targets.items():
        if cancel.is_set():
            raise SchoolPortalError("Đã hủy kết nối CTT.")
        if not path:
            services[kind] = {"status": "unavailable", "synced_at": synced_at, "source_url": "", "tables": [], "records": [],
                              "message": "Chưa thấy trang lịch thi trong tài khoản CTT. Có thể nhập PDF lịch thi do trường cung cấp."}
            continue
        url = urljoin(CTT_BASE_URL, path)
        try:
            result = fetch_fn(url)
            if urlsplit(result["url"]).path.lower() != urlsplit(url).path.lower():
                raise SchoolPortalError("CTT chuyển hướng khỏi trang dữ liệu được yêu cầu.")
            services[kind] = parse_section(kind, result["html"], result["url"], synced_at)
            if kind == "requirements":
                requirement_pages.append(result["html"])
                assessment_sources.append(result['url'])
        except Exception as exc:
            logger.warning("CTT service sync failed: section=%s error_type=%s", kind, type(exc).__name__)
            services[kind] = {"status": "error", "synced_at": synced_at, "source_url": url, "tables": [], "records": [],
                              "message": "Chưa đọc được mục này từ CTT. Dữ liệu lần đồng bộ trước được giữ lại nếu có."}
    assessment = parse_section("requirements", "\n".join(requirement_pages), CTT_BASE_URL + "/", synced_at)
    assessment["checked_pages"] = sorted(set(assessment_sources))
    services["warning"] = {**assessment, "status": "synced" if assessment["warning_level"] is not None else "unavailable"}
    services['warning']['message'] = '' if assessment['warning_level'] is not None else 'Chưa đọc được mức cảnh báo từ các trang CTT đã kiểm tra.'
    states = assessment["requirements"]
    services["certificates"] = {**assessment, "status": "synced" if all(x != "unverified" for x in states.values()) else "partial" if any(x != "unverified" for x in states.values()) else "unavailable"}
    services['certificates']['message'] = '' if all(x != 'unverified' for x in states.values()) else 'Chưa xác định được đầy đủ trạng thái chứng chỉ từ các trang CTT đã kiểm tra. Điểm học phần không thay thế trạng thái cấp chứng chỉ.'
    return services


def _collect_school_services(page, identity_pages, cancel):
    return _collect_school_services_with_fetcher(lambda url: _fetch_ctt_html(page, url), identity_pages, cancel)


def _collect_snapshot_with_fetcher(fetch_fn: Callable[[str], dict], cancel: threading.Event | None = None) -> SchoolSnapshot:
    cancel = cancel or threading.Event()
    pages = []
    supplementary_pages = []
    grade_html = None
    for url in (CTT_BASE_URL + "/", STUDENT_GRADE_URL, STUDENT_MARKS_URL):
        if cancel.is_set():
            raise SchoolPortalError("Đã hủy kết nối CTT.")
        try:
            result = fetch_fn(url)
        except SchoolPortalError:
            if url == CTT_BASE_URL + "/":
                raise
            continue
        html = result["html"]
        pages.append((result["url"], html))
        if url == CTT_BASE_URL + "/":
            home_has_identity = {"student_id", "student_name"} <= parse_school_identity(html).keys()
            home = BeautifulSoup(html, "html.parser")
            profile_urls: list[str] = []
            seen_urls = {result["url"]}
            for link in home.find_all("a", href=True):
                destination = urljoin(result["url"], link["href"])
                target = urlsplit(destination)
                label = _fold(link.get_text(" ", strip=True))
                path_lower = target.path.lower()
                if (target.scheme != "https" or target.netloc.lower() != "ctt-sis.hust.edu.vn"
                        or not path_lower.startswith("/students/") or not path_lower.endswith(".aspx")
                        or target.query or destination in seen_urls):
                    continue
                if (any(token in label for token in ("thong tin sinh vien", "thong tin ca nhan", "ho so sinh vien", "cap nhat ho so"))
                        or path_lower.endswith("/students/updatestudentprofiles.aspx")):
                    seen_urls.add(destination)
                    profile_urls.append(destination)
            for destination in profile_urls[:3]:
                try:
                    details = fetch_fn(destination)
                    if not home_has_identity:
                        pages.append((details["url"], details["html"]))
                        home_has_identity = True
                    else:
                        supplementary_pages.append((details["url"], details["html"]))
                except SchoolPortalError:
                    pass
        if url != CTT_BASE_URL + "/" and any(c["letter_grade"] in GRADE_TO_SCALE4 for c in ctt_parser.parse_transcript_html(html)["transcript"]):
            grade_html = html
            break
    if grade_html is None:
        raise SchoolPortalError("Không lấy được bảng điểm từ CTT. Chưa lưu dữ liệu.")
    snapshot = build_school_snapshot(pages, grade_html)
    for _, page_html in supplementary_pages:
        extracted = parse_supplementary_profile(page_html)
        logger.info("CTT supplementary profile parsed: fields=%s", sorted(extracted))
        for key, value in extracted.items():
            snapshot.info.setdefault(key, value)
    snapshot.services = _collect_school_services_with_fetcher(fetch_fn, pages + supplementary_pages, cancel)
    return snapshot


def _parse_ctt_cookie_header(ctt_cookie: str) -> list[tuple[str, str]]:
    if not isinstance(ctt_cookie, str) or not ctt_cookie.strip() or len(ctt_cookie) > 8192 or "\r" in ctt_cookie or "\n" in ctt_cookie:
        raise SchoolPortalError("Phiên CTT không hợp lệ. Vui lòng đăng nhập lại.")
    pairs: list[tuple[str, str]] = []
    for part in ctt_cookie.split(";"):
        piece = part.strip()
        if not piece or "=" not in piece:
            continue
        name, value = piece.split("=", 1)
        name = name.strip()
        value = value.strip()
        if not name or any(ch.isspace() for ch in name):
            continue
        pairs.append((name, value))
    if not pairs:
        raise SchoolPortalError("Phiên CTT không hợp lệ. Vui lòng đăng nhập lại.")
    return pairs


def read_school_with_cookie(ctt_cookie: str, user_agent: str | None = None) -> SchoolSnapshot:
    """Verify an authenticated Android WebView CTT session directly against CTT."""
    cookies = _parse_ctt_cookie_header(ctt_cookie)
    ua = DEFAULT_HEADERS["User-Agent"]
    if isinstance(user_agent, str):
        cleaned_ua = user_agent.replace("\r", "").replace("\n", "").strip()
        if cleaned_ua:
            ua = cleaned_ua[:300]

    session = requests.Session()
    session.headers.update({**DEFAULT_HEADERS, "User-Agent": ua})
    for name, value in cookies:
        session.cookies.set(name, value, domain="ctt-sis.hust.edu.vn", path="/")

    def fetch_url(url: str) -> dict:
        current_url = url
        resp = None
        for _ in range(4):
            target = urlsplit(current_url)
            if target.scheme != "https" or target.netloc.lower() != "ctt-sis.hust.edu.vn":
                raise SchoolPortalError("Không cho phép đọc dữ liệu ngoài cổng CTT.")
            try:
                resp = session.get(current_url, timeout=25, allow_redirects=False)
            except requests.RequestException:
                raise SchoolPortalError("Không kết nối được cổng CTT. Vui lòng kiểm tra mạng và thử lại.") from None
            if resp.status_code in {301, 302, 303, 307, 308} and resp.headers.get("Location"):
                current_url = urljoin(current_url, resp.headers["Location"])
                continue
            break
        else:
            raise SchoolPortalError("Phiên CTT chuyển hướng quá nhiều lần. Vui lòng đăng nhập lại.")

        final_url = resp.url or current_url
        if not authenticated_ctt_html(final_url, resp.text, resp.status_code):
            raise SchoolPortalError("Phiên CTT chưa được xác nhận hoặc đã hết hạn. Vui lòng đăng nhập lại.")
        return {"url": final_url, "status": resp.status_code, "html": resp.text}

    try:
        return _collect_snapshot_with_fetcher(fetch_url)
    finally:
        try:
            session.get(f"{CTT_BASE_URL}/Account/Logout.aspx", timeout=5, allow_redirects=False)
        except Exception:
            pass
        session.cookies.clear()
        session.close()


def read_school_in_browser(cancel: threading.Event, notify: Callable[[str], None]) -> SchoolSnapshot:
    """The user performs all authentication, including CAPTCHA and Office 365."""
    try:
        from playwright.sync_api import Error, sync_playwright
    except ImportError:
        raise SchoolPortalError("Máy chủ chưa cài Playwright. Xem hướng dẫn kết nối CTT trong README.") from None
    with sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch(headless=False, channel=CTT_BROWSER_CHANNEL, timeout=15000)
        except Error:
            raise SchoolPortalError("Không mở được trình duyệt đăng nhập riêng. Chạy trong môi trường backend: python -m playwright install chromium.") from None
        phase = "opening"
        intentional_close = False
        def disconnected(*_):
            if not intentional_close:
                # Only lifecycle metadata; no URL, page contents or identity.
                logger.warning("CTT browser disconnected before cleanup: phase=%s", phase)
        browser.on("disconnected", disconnected)
        try:
            context = browser.new_context(locale="vi-VN", accept_downloads=False)
            page = context.new_page()
            page.goto(LOGIN_URL, wait_until="commit", timeout=45000)
            phase = "waiting"
            notify("waiting")
            deadline = time.monotonic() + CTT_LOGIN_TIMEOUT_SECONDS
            empty_since = None
            while not cancel.is_set() and time.monotonic() < deadline:
                if not browser.is_connected():
                    raise SchoolPortalError("Trình duyệt đăng nhập đã ngắt kết nối trước khi xác thực xong. Chưa lưu dữ liệu CTT.")
                pages_now = list(context.pages)
                if pages_now:
                    empty_since = None
                else:
                    empty_since = empty_since if empty_since is not None else time.monotonic()
                    if time.monotonic() - empty_since >= 5:
                        raise SchoolPortalError("Không còn cửa sổ đăng nhập đang mở. Bạn có thể kết nối lại.")
                signed_in_page = next((candidate for candidate in pages_now if _school_page_ready(candidate)), None)
                if signed_in_page is not None:
                    phase = "syncing"
                    notify("syncing")
                    # Read identity and grades through Playwright's request
                    # context; page JavaScript only signals when to start.
                    return _collect_snapshot_with_fetcher(lambda url: _fetch_ctt_html(signed_in_page, url), cancel)
                _wait_for_browser_activity(context, browser, cancel)
            raise SchoolPortalError("Đã hủy kết nối CTT." if cancel.is_set() else "Hết thời gian chờ đăng nhập. Vui lòng thử lại.")
        except SchoolPortalError:
            raise
        except Error as exc:
            # Operational metadata only: no exception text, URLs, email, tokens
            # or form contents are recorded.
            logger.warning("CTT browser failure: phase=%s error_type=%s", phase, type(exc).__name__)
            if not browser.is_connected():
                raise SchoolPortalError("Trình duyệt đăng nhập đã ngắt kết nối trước khi xác thực xong. Chưa lưu dữ liệu CTT.") from None
            if phase == "opening":
                raise SchoolPortalError("Không mở được trang đăng nhập CTT. Kiểm tra kết nối và thử lại.") from None
            raise SchoolPortalError("Đã qua bước đăng nhập nhưng chưa đọc được dữ liệu CTT. Vui lòng thử kết nối lại.") from None
        finally:
            intentional_close = True
            try:
                browser.close()
            except Error:
                pass  # Closing an already closed window must not replace the result/error.


@dataclass
class _Attempt:
    owner: str
    program_code: str
    expected_student_id: str | None
    expires: float
    status: str = "opening"
    error: str = ""
    snapshot: SchoolSnapshot | None = None
    cancel: threading.Event = field(default_factory=threading.Event)


class SchoolLoginManager:
    """Bounded, one-time results bound to a separate HttpOnly browser cookie.

    This local connector runs in one backend process. No shared desktop or
    externally reachable browser-control endpoint is exposed.
    """
    def __init__(self, runner=read_school_in_browser, clock=time.monotonic):
        self.runner = runner
        self.clock = clock
        self._lock = threading.RLock()
        self._attempts: dict[str, _Attempt] = {}
        self._running = 0

    @staticmethod
    def _owner(value: str) -> str:
        return hashlib.sha256(value.encode()).hexdigest()

    def _prune(self):
        for key, attempt in list(self._attempts.items()):
            if self.clock() >= attempt.expires:
                attempt.cancel.set()
                attempt.snapshot = None
                del self._attempts[key]

    def start(self, owner: str, program_code: str, expected_student_id: str | None,
              before_start: Callable[[], None] | None = None) -> str:
        with self._lock:
            self._prune()
            owner_hash = self._owner(owner)
            for existing_id, existing in list(self._attempts.items()):
                if existing.owner != owner_hash:
                    continue
                if existing.status == "error":
                    existing.cancel.set()
                    existing.snapshot = None
                    del self._attempts[existing_id]
                    continue
                if existing.program_code != program_code or existing.expected_student_id != expected_student_id:
                    raise SchoolPortalError("Đang có kết nối CTT cho lựa chọn trước. Hãy hủy kết nối đó trước khi đổi tài khoản hoặc chương trình.")
                # Reloads, lost responses and repeated clicks resume the same
                # owned browser. They neither launch a worker nor use quota.
                return existing_id
            if len(self._attempts) >= 2 or self._running >= 2:
                raise SchoolPortalError("Máy đang có phiên kết nối CTT khác. Vui lòng thử lại sau.")
            if before_start:
                before_start()
            attempt_id = secrets.token_urlsafe(32)
            attempt = _Attempt(owner_hash, program_code, expected_student_id,
                               self.clock() + CTT_LOGIN_TIMEOUT_SECONDS + 60)
            self._attempts[attempt_id] = attempt
            self._running += 1
            threading.Thread(target=self._run, args=(attempt_id, attempt), daemon=True,
                             name="ctt-school-login").start()
            return attempt_id

    def _run(self, attempt_id: str, attempt: _Attempt):
        def notify(status):
            with self._lock:
                if self._attempts.get(attempt_id) is attempt and not attempt.cancel.is_set():
                    attempt.status = status
                    if status == "syncing":
                        attempt.expires = max(attempt.expires, self.clock() + 600)
        try:
            snapshot = self.runner(attempt.cancel, notify)
            if attempt.expected_student_id and snapshot.info["student_id"] != attempt.expected_student_id:
                raise SchoolPortalError("Tài khoản CTT khác MSSV đang đăng nhập HUST Advisor. Chưa thay đổi dữ liệu.")
            with self._lock:
                if self._attempts.get(attempt_id) is attempt and not attempt.cancel.is_set():
                    attempt.snapshot, attempt.status = snapshot, "ready"
        except SchoolPortalError as exc:
            with self._lock:
                attempt.status, attempt.error = "error", str(exc)
        except Exception:
            # Never expose URLs, page text, cookies or credentials through errors/logs.
            with self._lock:
                attempt.status, attempt.error = "error", "Kết nối CTT gặp lỗi. Vui lòng thử lại."
        finally:
            with self._lock:
                self._running -= 1
                attempt.expires = min(attempt.expires, self.clock() + 90)
            timer = threading.Timer(90, self._expire, args=(attempt_id, attempt))
            timer.daemon = True
            timer.start()

    def _expire(self, attempt_id: str, attempt: _Attempt):
        with self._lock:
            if self._attempts.get(attempt_id) is attempt:
                attempt.cancel.set()
                attempt.snapshot = None
                del self._attempts[attempt_id]

    def _get(self, attempt_id: str, owner: str) -> _Attempt:
        self._prune()
        attempt = self._attempts.get(attempt_id)
        if not owner or attempt is None or not secrets.compare_digest(attempt.owner, self._owner(owner)):
            raise KeyError("Kết nối CTT không tồn tại hoặc đã hết hạn. Vui lòng mở lại.")
        return attempt

    def status(self, attempt_id: str, owner: str) -> dict:
        with self._lock:
            attempt = self._get(attempt_id, owner)
            return {"status": attempt.status, "error": attempt.error}

    def take(self, attempt_id: str, owner: str) -> _Attempt:
        with self._lock:
            attempt = self._get(attempt_id, owner)
            if attempt.status != "ready" or attempt.snapshot is None:
                raise SchoolPortalError(attempt.error or "Bạn chưa hoàn tất đăng nhập trên trang trường.")
            del self._attempts[attempt_id]
            return attempt

    def cancel(self, attempt_id: str, owner: str):
        with self._lock:
            attempt = self._get(attempt_id, owner)
            attempt.cancel.set()
            attempt.snapshot = None
            del self._attempts[attempt_id]

    def close(self):
        with self._lock:
            for attempt in self._attempts.values():
                attempt.cancel.set()
                attempt.snapshot = None
            self._attempts.clear()


school_login_manager = SchoolLoginManager()
