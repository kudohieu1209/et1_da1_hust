"""Persistent conversation storage for the advisor chat.

The RAG vector store is intentionally not used for chat history. Conversation
and message records need ownership, ordering, update and delete semantics.

MongoDB is the only application conversation store.
"""

import json
import re
import unicodedata
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from pymongo import ASCENDING, DESCENDING, ReturnDocument

from app.services.mongo_client import get_mongo_database

DEFAULT_TITLE = "Cuộc trò chuyện mới"
LEGACY_DEFAULT_TITLES = {DEFAULT_TITLE, "Đoạn chat mới"}
NOT_FOUND_MESSAGE = "Không tìm thấy đoạn chat hoặc đoạn chat không thuộc tài khoản này."
MESSAGE_ROLES = {"user", "assistant", "system"}
MAX_TITLE_LENGTH = 120
TITLE_FALLBACK_MAX_CHARS = 40

_COURSE_CODE_RE = re.compile(r"\b[A-Za-z]{2,3}\s*\d{4}[A-Za-z]?\b")
_PURE_GREETING_RE = re.compile(
    r"^(?:xin\s+)?(?:chào|hi+|he+y|hello+|halo+|alo+|ê+|yo+|good\s+(?:morning|afternoon|evening))"
    r"(?:\s+(?:bạn|cậu|bot|ad|admin|ahust|trợ\s+lý|cố\s+vấn|mọi\s+người|buổi\s+(?:sáng|trưa|chiều|tối)|ngày\s+mới))?"
    r"(?:\s+(?:ạ|ơi|nha|nhé|nhá|nè|ha|nhỉ|nhé\s+bạn))*$",
    re.IGNORECASE,
)
_TRIVIAL_ACK_RE = re.compile(
    r"^(?:ok|oke|okay|okela|uk|ừ|ừm|vâng|dạ|uh|uhm|hmm|test|testing|123|(?:ha)+|(?:hi)+|(?:he)+)$",
    re.IGNORECASE,
)


class ConversationNotFoundError(LookupError):
    """Raised when a conversation is missing or owned by another student."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def is_substantive_title_message(content: str) -> bool:
    """Trả True nếu tin nhắn có nội dung thực chất để đặt tên cuộc trò chuyện."""
    normalized = " ".join(unicodedata.normalize("NFC", str(content or "")).strip().split())
    if not normalized:
        return False
    cleaned = re.sub(r"[\.,!?:;~\"'()\[\]{}\-_…/\\]+", " ", normalized.lower())
    cleaned = " ".join(cleaned.split())
    if not cleaned:
        return False
    if _PURE_GREETING_RE.fullmatch(cleaned) or _TRIVIAL_ACK_RE.fullmatch(cleaned):
        return False
    if _COURSE_CODE_RE.search(normalized):
        return True
    words = re.findall(r"[^\W_]+", cleaned, flags=re.UNICODE)
    return len(words) >= 3


def fallback_title_from_message(content: str, max_chars: int = TITLE_FALLBACK_MAX_CHARS) -> str:
    """Cắt tiêu đề dự phòng theo ranh giới từ (mặc định ~40 ký tự) và thêm dấu '…'."""
    cleaned = " ".join(unicodedata.normalize("NFC", str(content or "")).split())
    if not cleaned:
        return DEFAULT_TITLE
    if len(cleaned) <= max_chars:
        return cleaned
    cut = cleaned[:max_chars]
    if " " in cut:
        cut = cut.rsplit(" ", 1)[0]
    cut = cut.rstrip(" ,;:-")
    if not cut:
        cut = cleaned[:max_chars].rstrip()
    return f"{cut}…"


def _effective_title_source(document: Dict[str, Any]) -> str:
    source = document.get("title_source")
    if source:
        return str(source)
    return "default" if document.get("title") in LEGACY_DEFAULT_TITLES else "user"


def _require_student_id(student_id: Any) -> str:
    cleaned = str(student_id or "").strip()
    if not cleaned:
        raise ValueError("Thiếu mã sinh viên để tạo đoạn chat.")
    return cleaned


def _validate_message(role: str, content: str) -> None:
    if role not in MESSAGE_ROLES:
        raise ValueError("Vai trò tin nhắn không hợp lệ.")
    if not str(content or "").strip():
        raise ValueError("Nội dung tin nhắn không được để trống.")


def _clean_title(title: str) -> str:
    cleaned = str(title).strip()
    if not cleaned:
        raise ValueError("Tiêu đề đoạn chat không được để trống.")
    return cleaned[:MAX_TITLE_LENGTH]


def _json_compatible(value: Any) -> Any:
    """Chuẩn hóa giá trị như khi lưu JSON (tuple→list, khóa số→chuỗi).

    Giữ dữ liệu trả về tương thích JSON, đồng thời từ chối
    sớm các giá trị không tuần tự hóa được.
    """
    if value is None:
        return None
    return json.loads(json.dumps(value, ensure_ascii=False))


class MongoConversationService:
    """Kho hội thoại trên MongoDB.

    - ``conversations``: mỗi đoạn chat một document; ``message_count`` và
      ``last_message_preview`` được ghi sẵn để liệt kê không cần đếm lại.
    - ``messages``: tin nhắn tách riêng vì ``data_context`` có thể lớn; ``id``
      là số nguyên tăng dần lấy từ ``counters`` để giữ thứ tự ổn định.
    """

    def __init__(self, database):
        self._conversations = database["conversations"]
        self._messages = database["messages"]
        self._counters = database["counters"]
        self._conversations.create_index(
            [("student_id", ASCENDING), ("is_archived", ASCENDING), ("updated_at", DESCENDING)]
        )
        self._messages.create_index([("conversation_id", ASCENDING), ("created_at", ASCENDING), ("id", ASCENDING)])
        self._messages.create_index("id", unique=True)

    def _next_message_id(self) -> int:
        counter = self._counters.find_one_and_update(
            {"_id": "messages"},
            {"$inc": {"seq": 1}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return int(counter["seq"])

    def _owned(self, conversation_id: str, student_id: str) -> Dict[str, Any]:
        document = self._conversations.find_one(
            {"_id": str(conversation_id), "student_id": str(student_id)}
        )
        if document is None:
            raise ConversationNotFoundError(NOT_FOUND_MESSAGE)
        return document

    @staticmethod
    def _summary(document: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": document["_id"],
            "student_id": document["student_id"],
            "title": document["title"],
            "is_archived": bool(document.get("is_archived")),
            "is_pinned": bool(document.get("is_pinned")),
            "created_at": document["created_at"],
            "updated_at": document["updated_at"],
            "message_count": int(document.get("message_count") or 0),
            "last_message_preview": document.get("last_message_preview") or "",
        }

    @staticmethod
    def _message(document: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": int(document["id"]),
            "conversation_id": document["conversation_id"],
            "role": document["role"],
            "content": document["content"],
            "intent": document.get("intent"),
            "suggested_actions": document.get("suggested_actions") or [],
            "data_context": document.get("data_context"),
            "sources": document.get("sources") or [],
            "model_used": document.get("model_used"),
            "created_at": document["created_at"],
        }

    def _ordered_messages(self, conversation_id: str) -> List[Dict[str, Any]]:
        cursor = self._messages.find({"conversation_id": conversation_id}).sort(
            [("created_at", ASCENDING), ("id", ASCENDING)]
        )
        return [self._message(item) for item in cursor]

    def reassign_owner(self, old_student_id: str, new_student_id: str) -> int:
        """Chuyển toàn bộ hội thoại sang MSSV mới khi sinh viên đổi MSSV."""
        return self._conversations.update_many(
            {"student_id": str(old_student_id)}, {"$set": {"student_id": _require_student_id(new_student_id)}}
        ).modified_count

    def create(self, student_id: str, title: Optional[str] = None) -> Dict[str, Any]:
        now = _now()
        explicit_title = (title or "").strip()
        document = {
            "_id": str(uuid.uuid4()),
            "student_id": _require_student_id(student_id),
            "title": explicit_title or DEFAULT_TITLE,
            "title_source": "user" if explicit_title else "default",
            "is_archived": False,
            "is_pinned": False,
            "created_at": now,
            "updated_at": now,
            "message_count": 0,
            "last_message_preview": "",
        }
        self._conversations.insert_one(document)
        return self._summary(document)

    def ensure(self, conversation_id: Optional[str], student_id: str) -> Dict[str, Any]:
        if conversation_id:
            return self.get(conversation_id, student_id, include_messages=False)
        return self.create(student_id)

    def list(self, student_id: str, include_archived: bool = False) -> List[Dict[str, Any]]:
        query: Dict[str, Any] = {"student_id": str(student_id)}
        if not include_archived:
            query["is_archived"] = False
        cursor = self._conversations.find(query).sort(
            [("is_pinned", DESCENDING), ("updated_at", DESCENDING)]
        )
        return [self._summary(item) for item in cursor]

    def get_messages(self, conversation_id: str, student_id: str, limit: Optional[int] = None) -> List[Dict[str, Any]]:
        self._owned(conversation_id, student_id)
        if limit and limit > 0:
            cursor = self._messages.find({"conversation_id": str(conversation_id)}).sort(
                [("created_at", DESCENDING), ("id", DESCENDING)]
            ).limit(limit)
            return list(reversed([self._message(item) for item in cursor]))
        return self._ordered_messages(conversation_id)

    def get(self, conversation_id: str, student_id: str, include_messages: bool = True) -> Dict[str, Any]:
        result = self._summary(self._owned(conversation_id, student_id))
        if include_messages:
            result["messages"] = self._ordered_messages(conversation_id)
        return result

    def append_message(
        self,
        conversation_id: str,
        student_id: str,
        role: str,
        content: str,
        *,
        intent: Optional[str] = None,
        suggested_actions: Optional[List[str]] = None,
        data_context: Optional[Dict[str, Any]] = None,
        sources: Optional[List[Dict[str, Any]]] = None,
        model_used: Optional[str] = None,
    ) -> Dict[str, Any]:
        _validate_message(role, content)
        conversation = self._owned(conversation_id, student_id)
        now = _now()
        document = {
            "id": self._next_message_id(),
            "conversation_id": conversation["_id"],
            "role": role,
            "content": str(content),
            "intent": intent,
            "suggested_actions": _json_compatible(suggested_actions),
            "data_context": _json_compatible(data_context),
            "sources": _json_compatible(sources),
            "model_used": model_used,
            "created_at": now,
        }
        self._messages.insert_one(document)

        changes: Dict[str, Any] = {"updated_at": now, "last_message_preview": document["content"]}
        if (
            role == "user"
            and _effective_title_source(conversation) == "default"
            and is_substantive_title_message(content)
        ):
            changes["title"] = fallback_title_from_message(content)
            changes["title_source"] = "fallback"
        self._conversations.update_one(
            {"_id": conversation["_id"]}, {"$set": changes, "$inc": {"message_count": 1}}
        )
        return self._message(document)

    def has_default_title(self, conversation_id: str, student_id: str) -> bool:
        return _effective_title_source(self._owned(conversation_id, student_id)) == "default"

    def needs_llm_title(self, conversation_id: str, student_id: str) -> bool:
        return _effective_title_source(self._owned(conversation_id, student_id)) == "fallback"

    def first_substantive_exchange(self, conversation_id: str, student_id: str) -> Optional[Tuple[str, str]]:
        self._owned(conversation_id, student_id)
        messages = self._ordered_messages(conversation_id)
        for idx, msg in enumerate(messages):
            if msg["role"] != "user" or not is_substantive_title_message(msg["content"]):
                continue
            reply = ""
            for nxt in messages[idx + 1 :]:
                if nxt["role"] == "assistant":
                    reply = nxt["content"]
                    break
            return msg["content"], reply
        return None

    def apply_generated_title(self, conversation_id: str, student_id: str, title: str) -> Optional[Dict[str, Any]]:
        cleaned = _clean_title(title)
        self._owned(conversation_id, student_id)
        result = self._conversations.update_one(
            {
                "_id": str(conversation_id),
                "student_id": str(student_id),
                "$or": [
                    {"title_source": {"$in": ["default", "fallback"]}},
                    {"title_source": {"$exists": False}, "title": {"$in": list(LEGACY_DEFAULT_TITLES)}},
                ],
            },
            {"$set": {"title": cleaned, "title_source": "llm"}},
        )
        if result.matched_count == 0:
            return None
        return self.get(conversation_id, student_id, include_messages=False)

    def update(
        self,
        conversation_id: str,
        student_id: str,
        *,
        title: Optional[str] = None,
        is_archived: Optional[bool] = None,
        is_pinned: Optional[bool] = None,
    ) -> Dict[str, Any]:
        changes: Dict[str, Any] = {}
        if title is not None:
            changes["title"] = _clean_title(title)
            changes["title_source"] = "user"
        if is_archived is not None:
            changes["is_archived"] = bool(is_archived)
        if is_pinned is not None:
            changes["is_pinned"] = bool(is_pinned)
        self._owned(conversation_id, student_id)
        if changes:
            changes["updated_at"] = _now()
            self._conversations.update_one(
                {"_id": str(conversation_id), "student_id": str(student_id)}, {"$set": changes}
            )
        return self.get(conversation_id, student_id, include_messages=False)

    def delete(self, conversation_id: str, student_id: str) -> None:
        self._owned(conversation_id, student_id)
        self._conversations.delete_one({"_id": str(conversation_id), "student_id": str(student_id)})
        self._messages.delete_many({"conversation_id": str(conversation_id)})


def create_conversation_service():
    return MongoConversationService(get_mongo_database())


conversation_service = create_conversation_service()

