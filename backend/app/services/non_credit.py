"""Nhóm điều kiện không tính tín chỉ (GDTC, GDQP-AN, ngoại ngữ) của CTĐT đang dùng.

Dùng chung cho rà soát tiến độ và bộ gợi ý môn, để hai nơi cùng hiểu một
trạng thái "Đã hoàn thành" mà sinh viên khai từ CTT.
"""
from typing import Any, Dict, List, Set

from app.services.data_loader import data_loader

# Mã yêu cầu ổn định giữa các phiên bản CTĐT (số nhóm gốc khác nhau giữa 2022 và 2023).
PHYSICAL_EDUCATION = "220"
DEFENSE_EDUCATION = "230"
LANGUAGE = "240"


def non_credit_groups() -> List[Dict[str, Any]]:
    """Các nhóm không tính tín chỉ, kèm requirement_id."""
    groups = []
    non_credit_ids = set(data_loader.get_curriculum().get("non_credit_group_ids", []))
    for group in data_loader.get_groups():
        if group["id"] not in non_credit_ids:
            continue
        name = group["name"].lower()
        if "thể chất" in name:
            requirement_id = PHYSICAL_EDUCATION
        elif "quốc phòng" in name:
            requirement_id = DEFENSE_EDUCATION
        elif "tiếng anh" in name or "ngoại ngữ" in name:
            requirement_id = LANGUAGE
        else:
            continue
        groups.append({**group, "requirement_id": requirement_id})
    return groups


def declared_complete_course_codes(profile: Dict[str, Any]) -> Set[str]:
    """Mã môn thuộc các nhóm sinh viên đã khai "Đã hoàn thành".

    Bảng điểm copy từ CTT thường không có các môn 0 TC này, nên không được gợi ý
    học lại chúng khi sinh viên đã xác nhận hoàn thành cả nhóm.
    """
    declared = profile.get("non_credit_status") or {}
    return {
        code
        for group in non_credit_groups()
        if declared.get(group["requirement_id"]) == "completed"
        for code in group.get("course_codes", [])
    }
