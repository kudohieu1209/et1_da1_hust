import math
import re
from itertools import chain
from typing import Any, Dict, List, Optional

from app.core.hust_rules import (
    GRADE_TO_SCALE4,
    HONORS_RETAKE_RATIO,
    MIN_GRADUATION_CPA,
    assess_academic_warning,
    best_attempts,
    compute_grade_stats,
    cpa_from_attempts,
    credit_limits_for_warning,
    get_academic_classification,
    is_excluded_from_cpa,
    non_cpa_course_codes,
    normalize_semester,
    parse_grade_from_line,
    read_semester_heading,
)
from app.services.data_loader import data_loader
from app.services.ctt_service import ctt_parser
from app.engine.improve_engine import course_improvement_engine


_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")


def _sanitize_imported_text(value: Any, fallback: str, max_length: int = 160) -> str:
    cleaned = _CONTROL_CHARS_RE.sub(" ", str(value or ""))
    cleaned = " ".join(cleaned.split())
    if not cleaned:
        return fallback
    return cleaned[:max_length]


class StudentService:
    def get_profile(self) -> Dict[str, Any]:
        return data_loader.get_student_profile()

    @staticmethod
    def _non_credit_groups() -> List[Dict[str, Any]]:
        # Source group numbers differ between the 2022 CTT and 2023 public snapshots.
        groups = []
        non_credit_ids = set(data_loader.get_curriculum().get("non_credit_group_ids", []))
        for group in data_loader.get_groups():
            if group["id"] not in non_credit_ids:
                continue
            name = group["name"].lower()
            if "thể chất" in name:
                requirement_id = "220"
            elif "quốc phòng" in name:
                requirement_id = "230"
            elif "tiếng anh" in name or "ngoại ngữ" in name:
                requirement_id = "240"
            else:
                continue
            groups.append({**group, "requirement_id": requirement_id})
        return groups

    @staticmethod
    def _credits_for_codes(codes, course_map) -> float:
        return sum(float(course_map[code].get("credits", 0)) for code in set(codes) if code in course_map)

    def _audit_graduation_components(self, passed_codes: set[str]) -> List[Dict[str, Any]]:
        groups = {group["id"]: group for group in data_loader.get_groups()}
        course_map = {course["code"]: course for course in data_loader.get_all_courses()}
        results = []

        def group_progress(group_id: str, required: float) -> Dict[str, Any]:
            group = groups[group_id]
            completed_codes = sorted(set(group["course_codes"]) & passed_codes)
            raw_credits = self._credits_for_codes(completed_codes, course_map)
            earned = min(float(required), raw_credits)
            return {
                "group_id": group_id,
                "name": group["name"],
                "required_credits": required,
                "earned_credits": earned,
                "remaining_credits": max(0.0, float(required) - earned),
                "is_complete": earned >= float(required),
                "completed_course_codes": completed_codes,
                "course_codes": list(group["course_codes"]),
            }

        for component in data_loader.get_graduation_path().get("components", []):
            if component["type"] == "GROUP_CREDITS":
                results.append({"type": "GROUP_CREDITS", **group_progress(
                    component["group_id"], component["required_credits"]
                )})
                continue

            if component["type"] == "ONE_OF_GROUPS":
                options = [
                    group_progress(option["group_id"], option["required_credits"])
                    for option in component["options"]
                ]
                best = max(options, key=lambda item: (item["earned_credits"], -item["remaining_credits"]))
                results.append({
                    "type": "ONE_OF_GROUPS",
                    "name": "Một trong các mô-đun tự chọn",
                    "required_credits": component["required_credits"],
                    "earned_credits": best["earned_credits"],
                    "remaining_credits": best["remaining_credits"],
                    "is_complete": any(option["is_complete"] for option in options),
                    "best_option_group_id": best["group_id"],
                    "options": options,
                })
        return results

    def _degree_course_codes(self) -> set:
        try:
            path = data_loader.get_graduation_path()
            groups = {group["id"]: group for group in data_loader.get_groups()}
        except LookupError:
            return set()
        path_group_ids = set()
        for component in path.get("components", []):
            if component["type"] == "GROUP_CREDITS":
                path_group_ids.add(component["group_id"])
            else:
                path_group_ids.update(option["group_id"] for option in component.get("options", []))
        return {
            code
            for group_id in path_group_ids
            if group_id in groups
            for code in groups[group_id]["course_codes"]
        }

    def _unlearned_courses(self, passed_codes: set) -> tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        try:
            path = data_loader.get_graduation_path()
            groups = {group["id"]: group for group in data_loader.get_groups()}
        except LookupError:
            return [], []

        path_group_ids = set()
        mandatory_group_ids = set()
        for component in path.get("components", []):
            if component["type"] == "GROUP_CREDITS":
                group_id = component["group_id"]
                path_group_ids.add(group_id)
                if group_id in groups and float(groups[group_id]["catalog_credits"]) <= float(component["required_credits"]):
                    mandatory_group_ids.add(group_id)
            else:
                path_group_ids.update(option["group_id"] for option in component.get("options", []))

        degree_course_codes = {
            code
            for group_id in path_group_ids
            if group_id in groups
            for code in groups[group_id]["course_codes"]
        }

        unlearned_compulsory = []
        unlearned_elective = []
        for course in data_loader.get_all_courses():
            if course["code"] in passed_codes or course["code"] not in degree_course_codes:
                continue
            item = {
                "code": course["code"],
                "name": course["name"],
                "credits": course.get("credits", 0.0),
                "suggested_semester": course.get("suggested_semester"),
                "category": course.get("category", ""),
            }
            is_mandatory = bool(set(course.get("group_ids", [])) & mandatory_group_ids)
            if course.get("is_compulsory") or is_mandatory:
                unlearned_compulsory.append(item)
            elif float(course.get("credits", 0)) > 0:
                unlearned_elective.append(item)
        sort_key = lambda item: (item.get("suggested_semester") or 99, item["code"])
        unlearned_compulsory.sort(key=sort_key)
        unlearned_elective.sort(key=sort_key)
        return unlearned_compulsory, unlearned_elective

    @staticmethod
    def _graduation_rank_projection(
        classification: Dict[str, Any], retake_credits: float, required_credits: float
    ) -> Dict[str, Any]:
        """Hạng tốt nghiệp dự kiến theo CPA hiện tại (Điều 15 QĐ 5445).

        Điều 15.2a chỉ giảm một mức *hạng tốt nghiệp* (từ giỏi trở lên) khi khối
        lượng học lại vượt 5%; xếp loại học lực trong khóa (Điều 12.6) không đổi.
        Điều 15.2b (kỷ luật) cần dữ liệu hệ thống không có nên chưa xét.
        """
        threshold = round(required_credits * HONORS_RETAKE_RATIO, 2)
        rank = classification["rank"]
        result: Dict[str, Any] = {
            "rank": rank,
            "downgraded_from": None,
            "retake_credits": round(retake_credits, 2),
            "threshold_credits": threshold,
            "desc": "Dự kiến theo CPA hiện tại; chưa xét kỷ luật (Điều 15.2b).",
        }
        if retake_credits > threshold and rank in {"Xuất sắc", "Giỏi"}:
            downgraded = "Giỏi" if rank == "Xuất sắc" else "Khá"
            result.update({
                "rank": downgraded,
                "downgraded_from": rank,
                "desc": (
                    f"Giảm từ {rank} xuống {downgraded} do học lại {retake_credits:g} TC "
                    f"> 5% = {threshold:g} TC (Điều 15.2a); chưa xét kỷ luật (Điều 15.2b)."
                ),
            })
        return result

    @staticmethod
    def _program_credit_projection(
        required_credits: float,
        total_accumulated_credits: float,
        cpa_credits: float,
        best_by_code: Dict[str, Any],
        degree_course_codes: set,
    ) -> Dict[str, float]:
        remaining_credits = max(0.0, required_credits - total_accumulated_credits)
        failed_degree_credits = sum(
            v["credits"]
            for code, v in best_by_code.items()
            if v["scale4"] == 0 and code in degree_course_codes
        )
        final_cpa_credits = cpa_credits - failed_degree_credits + remaining_credits
        return {
            "remaining_credits": remaining_credits,
            "failed_degree_credits": failed_degree_credits,
            "final_cpa_credits": final_cpa_credits,
        }

    def audit_degree(self) -> Dict[str, Any]:
        """Audit the active student against their exact curriculum version."""
        profile = data_loader.get_student_profile()
        info = profile.get("info", {})
        transcript = profile.get("transcript", [])
        passed_courses = profile.get("passed_courses", [])
        failed_courses = profile.get("failed_courses", [])
        passed_codes = {course["code"] for course in passed_courses}

        curriculum = data_loader.get_curriculum()
        excluded_cpa = non_cpa_course_codes(curriculum)
        best_by_code = best_attempts(transcript, excluded_codes=excluded_cpa)
        cpa, total_grade_points, cpa_credits = cpa_from_attempts(best_by_code)

        path = data_loader.get_graduation_path()
        program = data_loader.get_program()
        required_credits = float(path["total_required_credits"])

        warning = assess_academic_warning(profile)
        warning_level = warning["level"]
        limit_info = credit_limits_for_warning(warning, program_code=program.get("program_code"))

        group_audit = self._audit_graduation_components(passed_codes)

        degree_course_codes = self._degree_course_codes()
        total_accumulated_credits = sum(component["earned_credits"] for component in group_audit)
        unlearned_compulsory, unlearned_elective = self._unlearned_courses(passed_codes)

        completion_rate = min(100.0, round(total_accumulated_credits / required_credits * 100, 1))
        classification = get_academic_classification(cpa)
        failed_by_code: Dict[str, float] = {}
        for item in chain(failed_courses, (row for row in transcript if row.get("letter_grade") == "F")):
            code = str(item.get("code") or "").strip().upper()
            credits = float(item.get("credits") or 0.0)
            if code and not is_excluded_from_cpa(code, credits, excluded_cpa):
                failed_by_code[code] = max(failed_by_code.get(code, 0.0), credits)
        graduation_rank = self._graduation_rank_projection(
            classification, sum(failed_by_code.values()), required_credits
        )
        projection = self._program_credit_projection(
            required_credits, total_accumulated_credits, cpa_credits, best_by_code, degree_course_codes
        )
        remaining_credits = projection["remaining_credits"]
        final_cpa_credits = projection["final_cpa_credits"]
        points_needed_for_kha = 2.50 * final_cpa_credits - total_grade_points
        needed = max(0.0, points_needed_for_kha / remaining_credits) if remaining_credits else None
        if cpa_credits and total_grade_points / cpa_credits >= 2.50:
            target_status = "already_achieved"
        elif not remaining_credits:
            target_status = "requires_grade_improvement"
        else:
            target_status = "achievable" if needed <= 4.0 else "requires_grade_improvement"

        pending_reqs = []
        for component in group_audit:
            if not component["is_complete"]:
                pending_reqs.append(
                    f"{component['name']}: còn thiếu {component['remaining_credits']:.1f} tín chỉ"
                )
        if cpa < MIN_GRADUATION_CPA:
            pending_reqs.append(f"CPA cần đạt tối thiểu {MIN_GRADUATION_CPA:.1f} (hiện tại: {cpa})")

        declared_requirements = profile.get("non_credit_status", {})
        from app.services.non_credit_coursework import assess_non_credit_coursework
        coursework = assess_non_credit_coursework(profile, data_loader.get_curriculum())
        non_credit_groups = [
            {
                "group_id": group["id"],
                "requirement_id": group["requirement_id"],
                "name": group["name"],
                "course_codes": group["course_codes"],
                "status": declared_requirements.get(group["requirement_id"], "unverified") if declared_requirements.get(group["requirement_id"], "unverified") != 'unverified' else coursework.get(group['requirement_id'], {}).get('status', 'unverified'),
                "source": profile.get("non_credit_sources", {}).get(group["requirement_id"], {}).get("source", "declared"),
                "note": "Đồng bộ từ trạng thái trên CTT." if profile.get("non_credit_sources", {}).get(group["requirement_id"], {}).get("source") == "ctt" else "Theo khai báo của sinh viên; cần đối chiếu hồ sơ nhà trường.",
            }
            for group in self._non_credit_groups()
        ]
        for item in non_credit_groups:
            progress = coursework.get(item['requirement_id'])
            if progress:
                item['coursework'] = progress
                if declared_requirements.get(item['requirement_id'], 'unverified') == 'unverified':
                    item.update(source='coursework', note=progress['note'])
        academic_requirements_met = not pending_reqs
        for requirement in non_credit_groups:
            if requirement["status"] != "completed":
                label = "Chưa đạt" if requirement["status"] == "incomplete" else "Chưa xác minh"
                pending_reqs.append(f"{label}: {requirement['name']}")
        graduation_status = "completed" if not pending_reqs else (
            "incomplete" if not academic_requirements_met or any(
                item["status"] == "incomplete" for item in non_credit_groups
            ) else "unverified"
        )

        public_info = {k: v for k, v in info.items() if k != "avatar_url"}
        return {
            "student_info": public_info,
            "curriculum": {
                **program,
                "graduation_path_id": path["id"],
                "graduation_formula": path["raw_expression"],
                "source_file": curriculum.get("_dataset_file"),
            },
            "cpa": cpa,
            "academic_classification": classification,
            "graduation_rank_projection": graduation_rank,
            "grade_stats": compute_grade_stats(transcript, excluded_codes=excluded_cpa),
            "target_kha_advice": {
                "status": target_status,
                "gpa_needed_remaining": math.ceil(needed * 100 - 1e-9) / 100 if needed is not None else None,
                "remaining_credits": remaining_credits,
                "is_achievable": target_status in {"achievable", "already_achieved"},
            },
            "warning_level": warning_level,
            "warning_status": warning["status"],
            "warning_description": "Chưa xác định mức cảnh báo" if warning_level is None else limit_info["desc"],
            "warning_basis": warning["basis"],
            "debt_credits": warning["debt_credits"],
            "credit_limit": limit_info,
            "total_credits_accumulated": total_accumulated_credits,
            "total_credits_required": required_credits,
            "completion_percentage": completion_rate,
            # Đếm môn, không đếm lượt học; F đã học lại đạt thì không còn nợ.
            "passed_count": len(passed_codes),
            "failed_count": len({course["code"] for course in failed_courses} - passed_codes),
            "unlearned_compulsory_courses": unlearned_compulsory,
            "unlearned_elective_courses": unlearned_elective,
            "graduation_group_audit": group_audit,
            "non_credit_requirements": non_credit_groups,
            "graduation_ready": not pending_reqs,
            "graduation_status": graduation_status,
            "pending_requirements": pending_reqs,
        }

    def import_transcript(self, data: Dict[str, Any], student_id: str) -> Dict[str, Any]:
        """Thay bảng điểm của sinh viên đang đăng nhập bằng bảng điểm copy từ CTT.

        Danh tính (MSSV, tên, lớp, CTĐT) lấy từ tài khoản, không lấy từ dữ
        liệu client gửi lên, nên không thể ghi đè hồ sơ của người khác.
        """
        import re
        import unicodedata

        key = data_loader.find_profile_key(student_id)
        existing = data_loader.profiles.get(key) if key else None
        if existing is None:
            raise FileNotFoundError(f"Tài khoản {student_id} chưa có hồ sơ học tập.")
        raw_text = data.get("raw_text", "")
        transcript = []
        unresolved = []
        overrides = data.get("course_credit_overrides", {})
        non_credit_status = data.get("non_credit_status", {})
        valid_requirement_ids = {
            group["requirement_id"] for group in self._non_credit_groups()
        }
        if set(non_credit_status) - valid_requirement_ids or any(
            status not in {"completed", "incomplete", "unverified"} for status in non_credit_status.values()
        ):
            raise ValueError("Trạng thái chuẩn đầu ra hoặc nhóm yêu cầu không hợp lệ.")

        source_items = []
        skipped = []
        parsed_semesters = []
        if raw_text:
            if "<table" in raw_text.lower() or "<tr" in raw_text.lower():
                parsed_res = ctt_parser.parse_transcript_html(raw_text)
                source_items = parsed_res.get("transcript", [])
                parsed_semesters = parsed_res.get("semesters", [])
            else:
                heading_semester = None
                for line in unicodedata.normalize("NFC", raw_text).splitlines():
                    code_match = re.search(r"\b([A-Z]{2,3}\d{4}[A-Z]?)\b", line.upper())
                    if not code_match:
                        is_heading, semester = read_semester_heading(line)
                        if is_heading:
                            heading_semester = semester
                    else:
                        prefix = line[:code_match.start()]
                        sem_matches = re.findall(r"(?<![A-Z0-9])(20\d{2}(?:[.\-]?[123]))(?![A-Z0-9.])", prefix.upper())
                        source_items.append({
                            "code": code_match.group(1),
                            "letter_grade": parse_grade_from_line(line[code_match.end():]),
                            "semester": normalize_semester(sem_matches[-1]) if sem_matches else heading_semester,
                            "_line": line.strip(),
                        })
        else:
            source_items = data.get("courses", [])

        for item in source_items:
            code = (item.get("code") or "").upper()
            if not code:
                continue
            letter = (item.get("letter_grade") or "").strip().upper()
            if letter not in GRADE_TO_SCALE4:
                # Dòng chưa có điểm (đang học, R, I...) không được tự gán điểm.
                skipped.append(item.get("_line") or code)
                continue
            course = data_loader.get_course(code)
            credits = course.get("credits") if course else overrides.get(code, item.get("credits"))
            if credits is None:
                unresolved.append({"code": code, "letter_grade": letter, "line": item.get("_line", code)})
                continue
            credits = float(credits)
            if not math.isfinite(credits) or credits < 0:
                raise ValueError(f"Số tín chỉ của {code} phải là số hữu hạn không âm.")
            transcript.append({
                "code": code,
                "name": (course.get("name") if course else None) or _sanitize_imported_text(item.get("name"), f"Học phần {code}"),
                "credits": credits,
                "letter_grade": letter,
                "numeric_grade": GRADE_TO_SCALE4.get(letter, 0.0),
                "is_passed": letter != "F",
                "semester": item.get("semester"),
                "midterm_grade": item.get("midterm_grade"),
                "final_grade": item.get("final_grade"),
                "class_code": _sanitize_imported_text(item.get("class_code"), "", 40) or None,
            })

        skipped_preview = skipped[:50]
        if unresolved:
            return {
                "status": "needs_confirmation",
                "message": "Chưa lưu bảng điểm. Hãy xác nhận số tín chỉ từ CTT cho các học phần ngoài danh mục.",
                "unresolved_courses": unresolved,
                "skipped_lines": skipped_preview,
            }

        if not transcript:
            raise ValueError(
                "Không đọc được học phần nào có điểm chữ hợp lệ (A+, A, B+, B, C+, C, D+, D, F)."
            )

        info = dict(existing.get("info", {}))
        if "warning_level" in data:
            if data["warning_level"] != info.get("warning_level"):
                info.pop("warning_source", None)
            # Mức cảnh báo học tập hiển thị trên CTT (0-3), nếu sinh viên nhập.
            if data["warning_level"] is None:
                info.pop("warning_level", None)
            else:
                info["warning_level"] = data["warning_level"]
        requirement_sources = dict(existing.get("non_credit_sources", {}))
        for requirement_id, status in non_credit_status.items():
            if status != existing.get("non_credit_status", {}).get(requirement_id):
                requirement_sources.pop(requirement_id, None)
        custom_profile = {
            **existing,
            "info": info,
            "non_credit_status": {**existing.get("non_credit_status", {}), **non_credit_status},
            "non_credit_sources": requirement_sources,
            "total_courses_completed": sum(item["is_passed"] for item in transcript),
            "passed_courses": [item for item in transcript if item["is_passed"]],
            "failed_courses": [item for item in transcript if not item["is_passed"]],
            "transcript": transcript,
            "transcript_source": "manual",
            "semesters": parsed_semesters,
        }
        custom_profile.pop("school_sync", None)
        data_loader.save_profile_for(student_id, custom_profile)
        return {
            "status": "success",
            "message": f"Đã nạp thành công bảng điểm gồm {len(transcript)} môn học!"
            + (f" Bỏ qua {len(skipped)} dòng chưa có điểm chữ." if skipped else ""),
            "skipped_lines": skipped_preview,
            "profile": custom_profile,
            "audit": self.audit_degree(),
        }

    def get_course_improvements(self, student_id: Optional[str] = None) -> Dict[str, Any]:
        """Phân tích các môn cần cải thiện để nâng CPA theo quy chế HUST."""
        profile = self.get_profile()
        sid = student_id or profile.get("info", {}).get("student_id")

        current_term_codes: List[str] = []
        current_term_names: Dict[str, str] = {}
        if sid:
            from app.services.extra_student_services import extra_student_services
            scoped_profile = profile if profile.get("info", {}).get("student_id") == sid else None
            for section_name in ("timetable", "temporary_timetable"):
                try:
                    section = extra_student_services._section(sid, section_name, profile=scoped_profile)
                    for rec in section.get("records", []):
                        if code := rec.get("course_code"):
                            current_term_codes.append(code)
                            if name := rec.get("course_name"):
                                current_term_names[code] = name
                except (ValueError, Exception):
                    pass

        course_catalog = {course["code"]: course for course in data_loader.get_all_courses()}
        excluded_cpa = non_cpa_course_codes(data_loader.get_curriculum())
        passed_codes = {course["code"] for course in profile.get("passed_courses", [])}
        unlearned_compulsory, unlearned_elective = self._unlearned_courses(passed_codes)

        transcript = profile.get("transcript", [])
        best_by_code = best_attempts(transcript, excluded_codes=excluded_cpa)
        _, _, cpa_credits = cpa_from_attempts(best_by_code)

        try:
            path = data_loader.get_graduation_path()
            required_credits = float(path["total_required_credits"])
            group_audit = self._audit_graduation_components(passed_codes)
            total_accumulated_credits = sum(component["earned_credits"] for component in group_audit)
            degree_course_codes = self._degree_course_codes()
            projection = self._program_credit_projection(
                required_credits, total_accumulated_credits, cpa_credits, best_by_code, degree_course_codes
            )
            final_cpa_credits = projection["final_cpa_credits"]
            remaining_credits = projection["remaining_credits"]
        except LookupError:
            required_credits = None
            final_cpa_credits = None
            remaining_credits = None

        return course_improvement_engine.analyze_improvements(
            profile,
            required_credits,
            current_term_codes=current_term_codes,
            current_term_names=current_term_names,
            course_catalog=course_catalog,
            unlearned_compulsory=unlearned_compulsory,
            unlearned_elective=unlearned_elective,
            final_cpa_credits=final_cpa_credits,
            remaining_credits=remaining_credits,
            excluded_cpa_codes=excluded_cpa,
        )

    def update_profile(self, payload: Dict[str, Any], student_id: str) -> Dict[str, Any]:
        profile = data_loader.update_profile_info_for(student_id, payload)
        return {
            "status": "success",
            "message": "Cập nhật thông tin hồ sơ thành công!",
            "profile": profile,
            "audit": self.audit_degree(),
        }


student_service = StudentService()
