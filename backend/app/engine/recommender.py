from typing import Dict, List, Set, Any, Optional
from app.services.data_loader import data_loader
from app.engine.rule_engine import rule_engine
from app.core.hust_rules import assess_academic_warning, credit_limits_for_warning, format_credits
from app.services.non_credit import declared_complete_course_codes


LEGACY_TRACK_ALIASES = {
    "EMBEDDED_IOT": "MOD1",
    "TELECOM_NETWORK": "MOD2",
    "BIOMEDICAL": "MOD3",
    "IC_DESIGN": "MOD6",
}

def graduation_needs(passed_codes: Set[str]) -> Dict[str, Set[str]]:
    """Đối chiếu công thức tốt nghiệp với các môn đã qua.

    - ``mandatory``: môn của khối phải học hết (danh mục = số TC yêu cầu, ví dụ
      Thực tập, Đồ án tốt nghiệp), kể cả khi CTĐT không gắn cờ is_compulsory.
    - ``satisfied``: môn tự chọn của khối/Module đã đủ tín chỉ; học thêm không
      giúp tốt nghiệp nên không gợi ý.
    - ``degree``: mọi môn thuộc lộ trình tốt nghiệp đang xét; môn của lộ trình
      khác (ví dụ tích hợp Cử nhân – Thạc sĩ) không được gợi ý như môn tự chọn.
    """
    groups = {group["id"]: group for group in data_loader.get_groups()}
    credits = {course["code"]: float(course.get("credits", 0) or 0) for course in data_loader.get_all_courses()}

    def earned(group_id: str) -> float:
        return sum(credits.get(code, 0.0) for code in groups[group_id]["course_codes"] if code in passed_codes)

    mandatory: Set[str] = set()
    satisfied: Set[str] = set()
    degree: Set[str] = set()
    mandatory_blocks: Dict[str, Dict[str, Any]] = {}
    for component in data_loader.get_graduation_path().get("components", []):
        group_ids = [component["group_id"]] if component["type"] == "GROUP_CREDITS" else [
            option["group_id"] for option in component["options"]
        ]
        for group_id in group_ids:
            degree.update(groups[group_id]["course_codes"])
        if component["type"] == "GROUP_CREDITS":
            group = groups[component["group_id"]]
            required = float(component["required_credits"])
            if float(group["catalog_credits"]) <= required:
                mandatory.update(group["course_codes"])
                block = {"name": group["name"], "remaining": max(0.0, required - earned(group["id"]))}
                mandatory_blocks.update({code: block for code in group["course_codes"]})
            elif earned(group["id"]) >= required:
                satisfied.update(group["course_codes"])
        elif any(earned(option["group_id"]) >= float(option["required_credits"]) for option in component["options"]):
            for option in component["options"]:
                satisfied.update(groups[option["group_id"]]["course_codes"])
    return {
        "mandatory": mandatory,
        "satisfied": satisfied - mandatory,
        "degree": degree,
        "mandatory_blocks": mandatory_blocks,
    }


# Tên nhóm trong CTĐT của khối "chọn một thứ tiếng", ví dụ FL2.
SECOND_LANGUAGE_LABEL = "Ngoại ngữ 2"


def other_language_codes(
    passed_codes: Set[str], failed_codes: Set[str], chosen_group_id: Optional[str] = None
) -> Set[str]:
    """Môn của các thứ tiếng khác với thứ tiếng sinh viên đang theo ở khối Ngoại ngữ 2.

    Khối này chỉ công nhận trọn một thứ tiếng nên gợi ý xen kẽ là vô ích. Thứ tiếng
    đang theo là Module đã chọn; nếu chưa chọn thì là thứ tiếng đã qua nhiều TC nhất
    (bằng nhau thì xét môn trượt). Chưa học thứ tiếng nào thì không loại môn nào.
    """
    groups = {group["id"]: group for group in data_loader.get_groups()}
    credits = {course["code"]: float(course.get("credits", 0) or 0) for course in data_loader.get_all_courses()}
    excluded: Set[str] = set()
    for component in data_loader.get_graduation_path().get("components", []):
        if component["type"] != "ONE_OF_GROUPS":
            continue
        options = {option["group_id"]: set(groups[option["group_id"]]["course_codes"])
                   for option in component["options"]}
        if not all(SECOND_LANGUAGE_LABEL in groups[group_id]["name"] for group_id in options):
            continue
        if chosen_group_id in options:
            followed = {chosen_group_id}
        else:
            progress = {
                group_id: tuple(sum(credits.get(code, 0.0) for code in codes & learned)
                                for learned in (passed_codes, failed_codes))
                for group_id, codes in options.items()
            }
            best = max(progress.values())
            if not any(best):
                continue
            followed = {group_id for group_id, value in progress.items() if value == best}
        kept = set().union(*(options[group_id] for group_id in followed))
        excluded |= set().union(*options.values()) - kept
    return excluded


REQUIREMENT_KINDS = {"PREREQUISITE": "tiên quyết", "COREQUISITE": "song hành", "PRIOR": "học trước"}


def condition_summary(eligibility: Dict[str, Any]) -> str:
    """Nhánh điều kiện đã thoả, gọn: "Đã đủ: ET4033, ET4340 (tiên quyết); ET3290 (học trước)"."""
    branch = eligibility.get("satisfied_branch") or []
    if not branch:
        return "Không có điều kiện đăng ký"
    by_kind: Dict[str, List[str]] = {}
    for item in branch:
        by_kind.setdefault(REQUIREMENT_KINDS.get(item.get("type"), "học trước"), []).append(item["code"])
    return "Đã đủ: " + "; ".join(f"{', '.join(codes)} ({kind})" for kind, codes in by_kind.items())


class CourseRecommender:
    def __init__(self):
        pass

    def recommend(
        self,
        student_profile: Optional[Dict[str, Any]] = None,
        target_track: Optional[str] = None,
        max_credits: Optional[int] = 20,
        is_summer: bool = False
    ) -> Dict[str, Any]:
        """
        Thuật toán đề xuất môn học thông minh theo thứ tự ưu tiên:
        1. Ưu tiên 1: Môn nợ / Môn trượt (nếu có)
        2. Ưu tiên 2: Môn bắt buộc chưa học của kỳ hiện tại / kỳ kế tiếp
        3. Ưu tiên 3: Môn tự chọn định hướng chuyên ngành (theo track mà SV chọn)
        4. Giới hạn số tín chỉ tối đa theo mức cảnh cáo học tập
        """
        if student_profile is None:
            student_profile = data_loader.get_student_profile()

        passed_codes = set(c["code"] for c in student_profile.get("passed_courses", []))
        failed_codes = set(c["code"] for c in student_profile.get("failed_courses", []))

        # Hạn mức tín chỉ theo mức cảnh báo học tập (Điều 19 QĐ 5445)
        warning = assess_academic_warning(student_profile)
        limit_info = credit_limits_for_warning(warning)
        allowed_max = limit_info["summer_max"] if is_summer else limit_info["max"]
        target_max_credits = min(max_credits or 20, allowed_max)

        all_courses = data_loader.get_all_courses()
        # GDTC/GDQP/ngoại ngữ đã khai hoàn thành thì không gợi ý môn của nhóm đó,
        # dù bảng điểm CTT không liệt kê các môn 0 TC này.
        declared_done = declared_complete_course_codes(student_profile)
        unlearned_courses = [
            c for c in all_courses if c["code"] not in passed_codes and c["code"] not in declared_done
        ]
        needs = graduation_needs(passed_codes)

        recommended_items = []
        current_credits = 0.0
        selected_codes = set()

        # Track info
        normalized_track = LEGACY_TRACK_ALIASES.get(target_track, target_track)
        tracks = {track["id"]: track for track in data_loader.get_module_tracks()}
        track_info = tracks.get(normalized_track) if normalized_track else None
        if target_track and not track_info:
            raise ValueError(
                f"Module {target_track} không tồn tại trong CTĐT đang chọn. "
                f"Giá trị hợp lệ: {', '.join(tracks)}"
            )
        track_core_set = set(track_info["core_courses"]) if track_info else set()
        other_languages = other_language_codes(
            passed_codes, failed_codes, track_info["group_id"] if track_info else None
        )

        # Nhóm 1: Môn nợ (Failed courses)
        for code in sorted(failed_codes):
            if code not in passed_codes and code not in selected_codes:
                c = data_loader.get_course(code)
                if not c:
                    continue
                c_credits = c.get("credits", 0.0)
                if current_credits + c_credits <= target_max_credits:
                    elig = rule_engine.check_eligibility(code, student_profile)
                    if elig["is_eligible"]:
                        recommended_items.append({
                            "code": code,
                            "name": c["name"],
                            "credits": c_credits,
                            "suggested_semester": c.get("suggested_semester"),
                            "is_compulsory": c.get("is_compulsory", False),
                            "category": c.get("category", ""),
                            "priority_reason": "Học lại môn bị điểm F để gỡ nợ và cải thiện CPA",
                            "prerequisite_summary": "Đủ điều kiện đăng ký lại"
                        })
                        current_credits += c_credits
                        selected_codes.add(code)

        # Nhóm 2: Môn bắt buộc chưa học (Sắp xếp theo kỳ gợi ý từ thấp đến cao)
        compulsory_unlearned = [
            c for c in unlearned_courses
            if (c.get("is_compulsory") or c["code"] in needs["mandatory"]) and c["code"] not in selected_codes
        ]
        compulsory_unlearned.sort(key=lambda x: (x.get("suggested_semester") or 99, x["code"]))

        for c in compulsory_unlearned:
            code = c["code"]
            c_credits = c.get("credits", 0.0)
            if current_credits + c_credits <= target_max_credits:
                # Kiểm tra điều kiện (tính cả các môn đã chọn cùng kỳ này)
                elig = rule_engine.check_eligibility(
                    code, 
                    student_profile, 
                    concurrent_codes=list(selected_codes)
                )
                if elig["is_eligible"] and elig["status"] != "ALREADY_PASSED":
                    block = needs["mandatory_blocks"].get(code)
                    if block and not c.get("is_compulsory"):
                        reason = f"Khối {block['name']} bắt buộc, còn thiếu {format_credits(block['remaining'])} TC"
                    elif c.get("suggested_semester"):
                        reason = f"Môn bắt buộc của CTĐT (kỳ gợi ý {c['suggested_semester']})"
                    else:
                        reason = "Môn bắt buộc của CTĐT"
                    recommended_items.append({
                        "code": code,
                        "name": c["name"],
                        "credits": c_credits,
                        "suggested_semester": c.get("suggested_semester"),
                        "is_compulsory": True,
                        "category": c.get("category", "Bắt buộc"),
                        "priority_reason": reason,
                        # Chỉ nhánh đã thoả; công thức gốc có thể dài hàng trăm nhánh.
                        "prerequisite_summary": condition_summary(elig)
                    })
                    current_credits += c_credits
                    selected_codes.add(code)

        # Nhóm 3: Môn tự chọn theo định hướng chuyên ngành (Track)
        if track_info and not set(track_info["core_courses"]) <= needs["satisfied"] | passed_codes:
            completed_track_credits = sum(
                float(data_loader.get_course(code).get("credits", 0))
                for code in passed_codes & track_core_set
                if data_loader.get_course(code)
            )
            selected_track_credits = 0.0
            track_courses = [
                c for c in unlearned_courses 
                if c["code"] in track_core_set and c["code"] not in selected_codes
            ]
            for c in track_courses:
                code = c["code"]
                c_credits = c.get("credits", 0.0)
                if current_credits + c_credits <= target_max_credits:
                    elig = rule_engine.check_eligibility(
                        code, 
                        student_profile, 
                        concurrent_codes=list(selected_codes)
                    )
                    if elig["is_eligible"] and elig["status"] != "ALREADY_PASSED":
                        recommended_items.append({
                            "code": code,
                            "name": c["name"],
                            "credits": c_credits,
                            "suggested_semester": c.get("suggested_semester"),
                            "is_compulsory": False,
                            "category": f"Tự chọn - {track_info['name']}",
                            "priority_reason": f"Tự chọn theo định hướng {track_info['name']}",
                            "prerequisite_summary": condition_summary(elig)
                        })
                        current_credits += c_credits
                        selected_track_credits += c_credits
                        selected_codes.add(code)
                        if completed_track_credits + selected_track_credits >= float(track_info["required_credits"]):
                            break

        # Nhóm 4: Môn tự chọn chung / môn khác nếu còn chỉ tiêu tín chỉ
        if current_credits < target_max_credits:
            other_electives = [
                c for c in unlearned_courses
                if not c.get("is_compulsory")
                and c["code"] not in selected_codes
                and c["code"] not in needs["mandatory"]
                and c["code"] not in needs["satisfied"]
                and c["code"] in needs["degree"]
                and c["code"] not in other_languages
                and not c["code"].startswith("PE")
            ]
            other_electives.sort(key=lambda x: (x.get("suggested_semester") or 99, x["code"]))
            for c in other_electives:
                code = c["code"]
                c_credits = c.get("credits", 0.0)
                if current_credits + c_credits <= target_max_credits:
                    elig = rule_engine.check_eligibility(
                        code, 
                        student_profile, 
                        concurrent_codes=list(selected_codes)
                    )
                    if elig["is_eligible"] and elig["status"] != "ALREADY_PASSED":
                        recommended_items.append({
                            "code": code,
                            "name": c["name"],
                            "credits": c_credits,
                            "suggested_semester": c.get("suggested_semester"),
                            "is_compulsory": False,
                            "category": c.get("category", "Tự chọn"),
                            "priority_reason": "Tự chọn để đủ tín chỉ của khối còn thiếu",
                            "prerequisite_summary": condition_summary(elig)
                        })
                        current_credits += c_credits
                        selected_codes.add(code)

        module_complete = bool(tracks) and any(
            set(track["core_courses"]) <= needs["satisfied"] | passed_codes for track in tracks.values()
        )
        notes = []
        if limit_info["is_provisional"]:
            notes.append("Chưa xác định mức cảnh báo; tạm giới hạn kế hoạch ở 14 TC/kỳ chính. Hãy đối chiếu CTT trước khi đăng ký.")
        if track_info:
            notes.append(f"Ưu tiên theo định hướng: {track_info['name']}.")
        elif tracks and not module_complete:
            # Chỉ nhắc chọn Module khi khối Module tự chọn chưa đủ tín chỉ.
            notes.append(f"Bạn có thể chọn một trong {len(tracks)} Module chính thức để lọc môn tự chọn.")
        advice_note = " ".join(notes)

        return {
            "target_track": normalized_track,
            "track_name": track_info["name"] if track_info else None,
            "total_credits_suggested": current_credits,
            "max_allowed_credits": target_max_credits,
            # Giới hạn đăng ký theo quy chế (mức cảnh báo), khác hạn mức lập kế hoạch.
            "regulation_max_credits": allowed_max,
            "module_complete": module_complete,
            "recommended_courses": recommended_items,
            "advice_note": advice_note
        }

# Singleton instance
course_recommender = CourseRecommender()
