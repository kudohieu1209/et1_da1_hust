"""Bounded conversation state, reconstructed from the current conversation only.

Course focus comes from user questions, never course codes mentioned in answers
(which may just be prerequisites). No student profile or grades are inferred.
"""
import re

EXPLICIT_REFERENCE = re.compile(r"(?:môn|học phần)\s+(?:đó|này|ấy|vừa (?:hỏi|nói|nhắc))", re.I)
PRONOUN_REFERENCE = re.compile(r"\bnó\b", re.I)
NON_COURSE_TOPIC_FOR_PRONOUN = re.compile(
    r"\b(?:học bổng|học phí|miễn giảm|quy chế|quy định|cảnh báo|cảnh cáo|buộc thôi học|"
    r"tốt nghiệp|rèn luyện|ngoại ngữ|toeic|ielts|vstep|bảo lưu|kế hoạch năm học|lịch thi|rút học phần)\b",
    re.I,
)
PLURAL = re.compile(r"(?:cả|hai|các|những)\s+(?:hai\s+)?(?:môn|học phần)", re.I)


def _reference_pattern(message: str):
    if EXPLICIT_REFERENCE.search(message):
        return EXPLICIT_REFERENCE
    if PRONOUN_REFERENCE.search(message) and not NON_COURSE_TOPIC_FOR_PRONOUN.search(message):
        return PRONOUN_REFERENCE
    return None


def previous_focus(history, detect_courses, is_repeat):
    for item in reversed((history or [])[-12:]):
        if item.get("role") == "assistant":
            context = (item.get("data_context") or {}).get("conversation_context")
            if isinstance(context, dict):
                return context
        if item.get("role") == "user":
            query = item.get("content", "")
            if is_repeat(query):
                continue
            if detect_courses(query) or any(word in query.lower() for word in ("tín chỉ", "học phí", "quy chế")):
                return {"course_codes": detect_courses(query), "topic_query": query[:1200]}
    return {}


def resolve_followup(message, focus, detect_courses):
    """Return a resolved query, or a clarification when a reference is ambiguous."""
    if detect_courses(message):
        return message, None
    if re.fullmatch(r"(?:vậy\s+)?(?:nếu\s+)?(?:trượt|rớt|tạch)(?:\s+thì)?\s+(?:sao|thế nào)[?!.\s]*", message, re.I):
        message = re.sub(r"(trượt|rớt|tạch)", r"\1 môn đó", message, count=1, flags=re.I)
    ref_pattern = _reference_pattern(message)
    if ref_pattern is not None:
        codes = focus.get("course_codes") or []
        if not codes:
            return message, "Bạn đang nói tới môn nào? Bạn gửi tên hoặc mã học phần giúp mình nhé."
        if len(codes) > 1 and not PLURAL.search(message):
            return message, f"Bạn muốn hỏi môn nào trong {', '.join(codes)}? Bạn gửi mã môn để mình kiểm tra đúng nhé."
        return ref_pattern.sub(" / ".join(codes), message), None
    if re.search(r"^(?:vậy\s+)?(?:còn\s+)?(?:học\s+)?kỳ\s+(?:hè|chính)\b", message, re.I):
        previous = focus.get("topic_query", "")
        if "tín chỉ" in previous.lower() and not detect_courses(previous):
            # Remove the old term so retrieval does not favor the previous answer.
            base = re.sub(r"(?:học\s+)?kỳ\s+(?:hè|chính)", "học kỳ", previous, flags=re.I)
            return f"{base[:800]}\nCâu hỏi tiếp theo: {message}", None
    return message, None
