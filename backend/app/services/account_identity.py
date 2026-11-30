"""Sửa thông tin định danh sinh viên nhập nhầm lúc đăng ký: lớp, CTĐT và MSSV.

MSSV là khóa của tài khoản, hồ sơ, hội thoại và ghi nhớ tư vấn, nên đổi MSSV
chuyển dữ liệu ở cả bốn nơi rồi thu hồi mọi phiên đăng nhập. Mỗi bước có bước
hoàn tác: nếu một bước lỗi, các bước đã chạy được đảo ngược theo thứ tự ngược.
"""
import re
from typing import Any, Callable, Dict, List, Tuple

from app.auth.passwords import validate_password
from app.auth.service import STUDENT_ID_PATTERN, PROGRAM_CODE_PATTERN, MAX_CLASS_LENGTH, RegistrationError
from app.auth.store import UserExistsError
from app.services.curriculum_repository import curriculum_repository
from app.services.data_loader import data_loader

COHORT_PATTERN = re.compile(r"\bK\d{2}\b", re.IGNORECASE)


def update_academic_info(student_id: str, class_name: str, program_code: str) -> Dict[str, Any]:
    """Đổi lớp và mã ngành. Phiên bản CTĐT suy ra từ khóa trong tên lớp (K67 → 2022).

    Raises:
        RegistrationError: lớp thiếu khóa, quá dài hoặc mã ngành sai định dạng.
        CurriculumNotFoundError: chưa có CTĐT đã kiểm chứng cho ngành/khóa này.
    """
    class_label = " ".join(str(class_name or "").split())
    program = str(program_code or "").strip().upper()
    if not class_label:
        raise RegistrationError("Vui lòng nhập lớp.")
    if len(class_label) > MAX_CLASS_LENGTH:
        raise RegistrationError(f"Lớp tối đa {MAX_CLASS_LENGTH} ký tự.")
    if not COHORT_PATTERN.search(class_label):
        raise RegistrationError("Tên lớp cần có khóa, ví dụ: Điện tử 03 - K68.")
    if not PROGRAM_CODE_PATTERN.fullmatch(program):
        raise RegistrationError("Mã chương trình đào tạo không hợp lệ.")

    key = data_loader.find_profile_key(student_id)
    current = data_loader.profiles.get(key) if key else None
    if current is None:
        raise FileNotFoundError(f"Tài khoản {student_id} chưa có hồ sơ học tập.")
    info = {**current.get("info", {}), "class_name": class_label, "program_code": program}
    # Bỏ phiên bản/tên cũ để CTĐT được suy lại từ khóa mới, không bị "kẹt" ở bản cũ.
    for stale in ("curriculum_version", "program_id", "program_name"):
        info.pop(stale, None)
    candidate = {**current, "info": info}
    curriculum = curriculum_repository.resolve_profile(candidate)  # ném lỗi trước khi ghi
    program_info = curriculum["program"]
    info.update(
        program_id=program_info.get("program_id", program),
        program_name=program_info.get("name", ""),
        curriculum_version=str(program_info["curriculum_version"]),
    )
    return data_loader.save_profile_for(student_id, candidate)


def change_student_id(auth_service, conversations, memory, current_id: str, new_id: str, password: str) -> str:
    """Chuyển tài khoản sang MSSV mới. Trả về MSSV mới; mọi phiên cũ bị thu hồi.

    Raises:
        InvalidCredentialsError / TooManyAttemptsError: sai mật khẩu hoặc thử quá nhiều.
        RegistrationError: MSSV mới sai định dạng, trùng MSSV cũ hoặc là tài khoản demo.
        UserExistsError: MSSV mới đã có tài khoản hoặc hồ sơ.
        PasswordPolicyError: mật khẩu hiện tại chứa MSSV mới (đổi mật khẩu trước).
    """
    store, profiles = auth_service.store, auth_service.profiles
    new_id = str(new_id or "").strip()
    auth_service.verify_current_password(current_id, password)
    if not STUDENT_ID_PATTERN.fullmatch(new_id):
        raise RegistrationError("MSSV gồm đúng 8 chữ số.")
    if new_id == current_id:
        raise RegistrationError("MSSV mới trùng với MSSV hiện tại.")
    user = store.get_user(current_id)
    if user is None:
        raise RegistrationError("Không tìm thấy tài khoản.")
    if user.get("is_demo"):
        raise RegistrationError("Tài khoản demo dùng chung nên không đổi được MSSV.")
    if store.get_user(new_id) is not None or profiles.find_key(new_id) is not None:
        raise UserExistsError(new_id)
    validate_password(password, new_id)

    steps: List[Tuple[Callable[[], Any], Callable[[], Any]]] = [
        (lambda: store.copy_user(current_id, new_id), lambda: store.delete_user(new_id)),
        (lambda: profiles.rename_student(current_id, new_id), lambda: profiles.rename_student(new_id, current_id)),
        (lambda: conversations.reassign_owner(current_id, new_id), lambda: conversations.reassign_owner(new_id, current_id)),
        (lambda: memory.rename(current_id, new_id), lambda: memory.rename(new_id, current_id)),
    ]
    done: List[Callable[[], Any]] = []
    try:
        for forward, backward in steps:
            forward()
            done.append(backward)
    except Exception:
        for backward in reversed(done):
            try:
                backward()
            except Exception:  # pragma: no cover - hoàn tác cố gắng hết mức
                pass
        raise
    store.delete_user(current_id)
    store.delete_sessions_for(current_id)
    return new_id
