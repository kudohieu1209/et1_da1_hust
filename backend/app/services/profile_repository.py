"""Kho hồ sơ sinh viên (thông tin + bảng điểm).

Hồ sơ nghiệp vụ chỉ lưu tại collection ``student_profiles`` của MongoDB.

Khóa hồ sơ là tên file cũ (MSSV hoặc "custom"). Khóa luôn được kiểm tra vì
nó đến từ header/payload và từng được ghép vào đường dẫn file.
"""
import json
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from pymongo import ASCENDING

from app.services.mongo_client import get_mongo_database

PROFILE_KEY_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,32}")


def is_valid_profile_key(key: Any) -> bool:
    return isinstance(key, str) and PROFILE_KEY_PATTERN.fullmatch(key) is not None


def _require_valid_key(key: Any) -> str:
    if not is_valid_profile_key(key):
        raise ValueError(f"Mã hồ sơ không hợp lệ: {key!r}")
    return key


class MongoProfileRepository:
    """Mỗi hồ sơ là một document ``{_id: khóa, student_id, profile, updated_at}``.

    ``profile`` giữ nguyên cấu trúc JSON cũ; ``student_id`` được tách ra để
    tra cứu theo MSSV có chỉ mục.
    """

    def __init__(self, database):
        self._collection = database["student_profiles"]
        self._collection.create_index([("student_id", ASCENDING)])

    def get(self, key: str) -> Optional[Dict[str, Any]]:
        if not is_valid_profile_key(key):
            return None
        document = self._collection.find_one({"_id": key}, {"profile": 1})
        return document["profile"] if document else None

    def list(self) -> List[Tuple[str, Dict[str, Any]]]:
        cursor = self._collection.find({}, {"profile": 1}).sort("_id", ASCENDING)
        return [(document["_id"], document["profile"]) for document in cursor]

    def find_key(self, student_id: str) -> Optional[str]:
        if not is_valid_profile_key(student_id):
            return None
        if self._collection.count_documents({"_id": student_id}, limit=1):
            return student_id
        document = self._collection.find_one({"student_id": student_id}, {"_id": 1}, sort=[("_id", ASCENDING)])
        return document["_id"] if document else None

    def save(self, key: str, profile: Dict[str, Any]) -> None:
        # Vòng JSON giữ dữ liệu y hệt bản file (tuple→list, khóa số→chuỗi).
        normalized = json.loads(json.dumps(profile, ensure_ascii=False))
        self._collection.replace_one(
            {"_id": _require_valid_key(key)},
            {
                "student_id": str(normalized.get("info", {}).get("student_id", "")),
                "profile": normalized,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            upsert=True,
        )


    def rename_student(self, old_student_id: str, new_student_id: str) -> None:
        """Chuyển hồ sơ sang MSSV mới (khóa hồ sơ = MSSV thì đổi luôn khóa)."""
        key = self.find_key(old_student_id)
        if key is None:
            return
        document = self._collection.find_one({"_id": key})
        profile = document["profile"]
        profile.setdefault("info", {})["student_id"] = new_student_id
        now = datetime.now(timezone.utc).isoformat()
        if key == old_student_id:
            self._collection.insert_one(
                {"_id": _require_valid_key(new_student_id), "student_id": new_student_id, "profile": profile, "updated_at": now}
            )
            self._collection.delete_one({"_id": key})
        else:
            self._collection.update_one(
                {"_id": key},
                {"$set": {"student_id": new_student_id, "profile.info.student_id": new_student_id, "updated_at": now}},
            )


def create_profile_repository():
    return MongoProfileRepository(get_mongo_database())
