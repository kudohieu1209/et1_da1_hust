"""Persist a server-verified CTT snapshot only after all validation succeeds."""
import copy
import re
import secrets
import threading
from datetime import datetime, timezone

from app.auth.passwords import hash_password
from app.auth.store import UserExistsError
from app.services.curriculum_repository import curriculum_repository
from app.services.data_loader import data_loader
from app.services.school_portal import SchoolPortalError, SchoolSnapshot
from app.services.ctt_sections import minimize_classmate_section

_link_lock = threading.RLock()


def _purge_unverified_local_state(auth_service, student_id: str) -> None:
    """Remove unverified squatter state before transferring ownership to verified CTT."""
    auth_service.store.delete_sessions_for(student_id)
    database = getattr(getattr(auth_service.store, "_users", None), "database", None)
    if database is not None:
        conv_ids = [
            doc["_id"]
            for doc in database["conversations"].find({"student_id": student_id}, {"_id": 1})
        ]
        database["conversations"].delete_many({"student_id": student_id})
        if conv_ids:
            database["messages"].delete_many({"conversation_id": {"$in": conv_ids}})
        database["student_memory"].delete_one({"_id": student_id})


def _has_verified_ctt_link(profile: dict, student_id: str) -> bool:
    """True when this MSSV was previously proven through a server-verified CTT sync."""
    marker = profile.get("ctt_verified")
    if isinstance(marker, dict) and marker.get("student_id") == student_id:
        return True
    return bool(profile.get("school_sync"))


def complete_school_login(auth_service, snapshot: SchoolSnapshot, program_code: str,
                          expected_student_id: str | None = None,
                          previous_token: str | None = None) -> tuple[str, dict]:
    student_id = snapshot.info.get("student_id", "")
    if not re.fullmatch(r"[0-9]{8}", student_id) or not snapshot.info.get("student_name"):
        raise SchoolPortalError("Chưa xác minh được danh tính sinh viên từ CTT.")
    if expected_student_id and expected_student_id != student_id:
        raise SchoolPortalError("MSSV CTT khác tài khoản đang đăng nhập. Chưa thay đổi hồ sơ.")
    if not snapshot.transcript:
        raise SchoolPortalError("Không có bảng điểm hợp lệ để đồng bộ.")
    with _link_lock:
        user = auth_service.get_user(student_id)
        if user and (user.get("is_admin") or user.get("is_demo")):
            raise SchoolPortalError("MSSV này đang được dành cho tài khoản quản trị hoặc demo. Chưa liên kết CTT.")
        key = auth_service.profiles.find_key(student_id)
        existing = auth_service.profiles.get(key) if key else None
        if existing and existing.get("info", {}).get("student_id") != student_id:
            raise SchoolPortalError("MSSV của hồ sơ hiện có không khớp. Chưa thay đổi dữ liệu.")

        # Chống Pre-Account Takeover: nếu chưa đăng nhập Advisor (expected_student_id=None)
        # mà MSSV đã tồn tại dưới dạng tài khoản local tự đăng ký, thu hồi mật khẩu & phiên
        # của bên đăng ký trước để họ không thể dùng mật khẩu cũ đọc dữ liệu CTT thật.
        # Chủ tài khoản đã từng liên kết CTT khi đang đăng nhập Advisor (hoặc hồ sơ
        # đã đồng bộ CTT trước khi có dấu này) đã chứng minh quyền sở hữu MSSV.
        owner_verified = bool(existing and _has_verified_ctt_link(existing, student_id))
        unverified_local_claim = bool(
            user is not None
            and user.get("auth_provider", "local") != "ctt"
            and expected_student_id is None
            and not owner_verified
        )
        if unverified_local_claim:
            # Hồ sơ do bên đăng ký trước tạo chưa từng được CTT xác minh: bỏ.
            existing = None

        profile = copy.deepcopy(existing) if existing else {"info": {}, "non_credit_status": {}}
        info = profile.setdefault("info", {})
        info.update({
            k: v for k, v in snapshot.info.items()
            if k in {"student_id", "student_name", "class_name", "email", "faculty", "education_level"}
        })
        for contact_key in ("phone", "date_of_birth", "personal_email"):
            if snapshot.info.get(contact_key) and not info.get(contact_key):
                info[contact_key] = snapshot.info[contact_key]
        # Entry year comes from the school's class or verified student ID, never a made-up class.
        if not info.get("curriculum_version") and not re.search(r"\bK\d{2}\b", info.get("class_name", ""), re.I):
            info["curriculum_version"] = student_id[:4]
        # Chỉ tự nhận diện CTĐT khi sinh viên chưa chọn thủ công hoặc chưa có CTĐT trong hồ sơ.
        if not info.get("program_manual") and not info.get("program_code"):
            detected_program = curriculum_repository.infer_program_code(info.get("class_name", ""))
            entry_year = curriculum_repository._infer_version(info) or info.get("curriculum_version") or student_id[:4]
            if detected_program and (detected_program, str(entry_year)) in curriculum_repository._curricula:
                info["program_code"] = detected_program
            else:
                info["program_code"] = program_code
        else:
            info.setdefault("program_code", program_code)
        curriculum = curriculum_repository.resolve_profile(profile)
        program = curriculum["program"]
        info.update({"program_code": program["program_code"], "program_id": program.get("program_id", program["program_code"]),
                     "program_name": program.get("name", ""), "curriculum_version": str(program["curriculum_version"])})
        profile.update({
            "transcript": copy.deepcopy(snapshot.transcript),
            "passed_courses": [copy.deepcopy(c) for c in snapshot.transcript if c["is_passed"]],
            "failed_courses": [copy.deepcopy(c) for c in snapshot.transcript if not c["is_passed"]],
            "total_courses_completed": sum(c["is_passed"] for c in snapshot.transcript),
            "semesters": copy.deepcopy(snapshot.semesters),
            "school_sync": {"source": "ctt-sis.hust.edu.vn", "synced_at": datetime.now(timezone.utc).isoformat(),
                            "course_count": len(snapshot.transcript)},
            # Dấu xác minh riêng: không bị xóa khi sinh viên nhập tay bảng điểm
            # (thao tác đó bỏ school_sync), và người dùng không tự sửa được.
            "ctt_verified": {"student_id": student_id, "verified_at": datetime.now(timezone.utc).isoformat()},
        })
        saved_services = profile.setdefault("school_services", {})
        for kind, incoming in snapshot.services.items():
            previous = saved_services.get(kind)
            if incoming.get("status") in {"error", "unavailable"} and previous and previous.get("status") in {"synced", "empty", "partial", "stale"}:
                saved_services[kind] = {**previous, "status": "stale", "last_attempt_at": incoming.get("synced_at"),
                                        "message": incoming.get("message") or "Chưa cập nhật được; đang hiển thị lần đồng bộ trước."}
            else:
                saved_services[kind] = copy.deepcopy(incoming)
        # Prune old or retained stale roster data even when this sync did not
        # return classmates. Successful syncs replace the section above in full.
        if 'classmates' in saved_services:
            saved_services['classmates'] = minimize_classmate_section(saved_services['classmates'])
        warning = snapshot.services.get("warning", {})
        if warning.get("status") == "synced" and warning.get("warning_level") is not None:
            info["warning_level"] = warning["warning_level"]
            info["warning_source"] = "ctt"
        certificates = snapshot.services.get("certificates", {})
        for key, status in certificates.get("requirements", {}).items():
            if key in {"220", "230", "240"} and status in {"completed", "incomplete"}:
                profile.setdefault("non_credit_status", {})[key] = status
                profile.setdefault("non_credit_sources", {})[key] = {"source": "ctt", "synced_at": certificates.get("synced_at")}
        profile["school_sync"]["sections"] = {kind: section.get("status") for kind, section in saved_services.items()}
        created_user = False
        if user is None:
            try:
                # No school password is requested or stored, including as a reusable local password.
                auth_service.store.create_user({"student_id": student_id, "password_hash": hash_password(secrets.token_urlsafe(48)),
                                                "auth_provider": "ctt", "created_at": auth_service.clock()})
                created_user = True
            except UserExistsError:
                raise SchoolPortalError("Tài khoản vừa được tạo ở một phiên khác. Vui lòng kết nối lại.") from None
        try:
            data_loader.save_profile_for(student_id, profile)
        except Exception:
            if created_user:
                auth_service.store.delete_user(student_id)
            raise
        if unverified_local_claim:
            auth_service.store.convert_to_ctt(student_id, hash_password(secrets.token_urlsafe(48)))
            _purge_unverified_local_state(auth_service, student_id)
        auth_service.store.record_successful_login(student_id, auth_service.clock())
        return auth_service._start_session(student_id, previous_token=previous_token), profile["school_sync"]
