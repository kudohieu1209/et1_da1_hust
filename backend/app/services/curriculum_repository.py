"""Read-only repository for versioned curriculum datasets backed by MongoDB.

At runtime, curricula and courses are loaded from MongoDB collections
(``academic_curricula`` and ``academic_courses``). An explicit ``curricula_dir``
argument is supported only for isolated directory-based unit tests.
Lookup keys are (program_code, entry year of the cohort): K67 entered in 2022,
K68 in 2023, ... A dataset that lists ``applies_to_cohorts`` serves exactly
those cohorts; otherwise its curriculum_version is taken as the entry year.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from pymongo import ASCENDING
from pymongo.database import Database

from app.services.mongo_client import get_mongo_database


class CurriculumNotFoundError(LookupError):
    """Raised when a student profile has no matching, verified curriculum."""


_INTERNAL_COURSE_KEYS = frozenset(
    {"_id", "curriculum_id", "program_code", "curriculum_version", "order", "migrated_at"}
)


class CurriculumRepository:
    def __init__(
        self,
        curricula_dir: Optional[Path] = None,
        *,
        database: Optional[Database] = None,
    ):
        self.curricula_dir = Path(curricula_dir) if curricula_dir is not None else None
        self._database = database
        self._curricula: Dict[Tuple[str, str], Dict[str, Any]] = {}
        self._program_id_aliases: Dict[str, str] = {}
        self.reload()

    def reload(self) -> None:
        if self.curricula_dir is not None:
            self._reload_from_directory(self.curricula_dir)
            return
        self._reload_from_mongo()

    def _reload_from_directory(self, curricula_dir: Path) -> None:
        curricula: Dict[Tuple[str, str], Dict[str, Any]] = {}
        aliases: Dict[str, str] = {}
        for path in sorted(curricula_dir.glob("*.json")):
            with path.open("r", encoding="utf-8") as stream:
                data = json.load(stream)
            program = data.get("program", {})
            code = str(program.get("program_code", "")).upper()
            version = str(program.get("curriculum_version", ""))
            if not code or not version or not isinstance(data.get("courses"), list):
                raise ValueError(f"Curriculum không hợp lệ: {path}")
            data["_dataset_file"] = str(path)
            self._register_dataset(curricula, aliases, data, code, version, str(path))
        self._curricula = curricula
        self._program_id_aliases = aliases

    def _reload_from_mongo(self) -> None:
        database = self._database if self._database is not None else get_mongo_database()
        curricula_docs = list(database["academic_curricula"].find({}).sort("_id", ASCENDING))
        course_docs = list(
            database["academic_courses"]
            .find({})
            .sort([("curriculum_id", ASCENDING), ("order", ASCENDING)])
        )

        courses_by_curriculum: Dict[str, list[Dict[str, Any]]] = {}
        for doc in course_docs:
            cid = str(doc.get("curriculum_id", ""))
            course = {k: v for k, v in doc.items() if k not in _INTERNAL_COURSE_KEYS}
            courses_by_curriculum.setdefault(cid, []).append(course)

        curricula: Dict[Tuple[str, str], Dict[str, Any]] = {}
        aliases: Dict[str, str] = {}
        for doc in curricula_docs:
            cid = str(doc["_id"])
            program = dict(doc.get("program") or {})
            code = str(program.get("program_code", "")).upper()
            version = str(program.get("curriculum_version", ""))
            courses = courses_by_curriculum.get(cid, [])
            if not code or not version:
                raise ValueError(f"Curriculum trong MongoDB không hợp lệ: {cid}")

            dataset: Dict[str, Any] = {
                "schema_version": doc.get("schema_version", "1.0.0"),
                "program": program,
                "sources": list(doc.get("sources") or []),
                "graduation_paths": list(doc.get("graduation_paths") or []),
                "groups": list(doc.get("groups") or []),
                "courses": courses,
                "non_credit_group_ids": list(doc.get("non_credit_group_ids") or []),
                "_dataset_file": doc.get("source_file") or f"mongodb:academic_curricula/{cid}",
            }
            if doc.get("applies_to_cohorts"):
                dataset["applies_to_cohorts"] = list(doc["applies_to_cohorts"])
            if doc.get("build_warnings"):
                dataset["build_warnings"] = list(doc["build_warnings"])
            self._register_dataset(curricula, aliases, dataset, code, version, f"mongodb:{cid}")

        self._curricula = curricula
        self._program_id_aliases = aliases

    def _register_dataset(
        self,
        curricula: Dict[Tuple[str, str], Dict[str, Any]],
        aliases: Dict[str, str],
        data: Dict[str, Any],
        code: str,
        version: str,
        source_label: str,
    ) -> None:
        program = data.get("program", {})
        for year in self._entry_years(data, version, source_label):
            key = (code, year)
            if key in curricula:
                raise ValueError(f"Trùng curriculum {code} cho năm nhập học {year}: {source_label}")
            curricula[key] = data
        aliases[str(program.get("program_id", "")).upper()] = code
        aliases[code] = code

    @property
    def available_keys(self) -> list[Tuple[str, str]]:
        return sorted(self._curricula)

    def list_programs(self) -> list[Dict[str, Any]]:
        unique = {id(data): data for data in self._curricula.values()}
        return [dict(data["program"]) for data in unique.values()]

    def get(self, program: str, version: str) -> Dict[str, Any]:
        code = self._program_id_aliases.get(str(program).upper(), str(program).upper())
        try:
            return self._curricula[(code, str(version))]
        except KeyError as exc:
            available = ", ".join(f"{c}-{v}" for c, v in self.available_keys) or "chưa có"
            raise CurriculumNotFoundError(
                f"Chưa có dữ liệu CTĐT đã kiểm chứng cho {code}-{version}. "
                f"Hiện hỗ trợ: {available}."
            ) from exc

    def resolve_profile(self, profile: Dict[str, Any]) -> Dict[str, Any]:
        info = profile.get("info", {})
        program = str(info.get("program_code") or info.get("program_id") or "").upper()
        stored_version = str(info.get("curriculum_version") or "")
        entry_year = self._infer_version(info)
        if not program:
            raise CurriculumNotFoundError("Hồ sơ sinh viên thiếu program_code/program_id.")
        if not (entry_year or stored_version):
            raise CurriculumNotFoundError(
                "Không xác định được phiên bản CTĐT từ hồ sơ sinh viên."
            )
        curriculum = self.get(program, entry_year or stored_version)
        actual_version = str(curriculum["program"]["curriculum_version"])
        if entry_year and stored_version and stored_version != actual_version:
            # A cohort must not silently use a different curriculum snapshot
            # just because an old profile contains a stale explicit version.
            raise CurriculumNotFoundError(
                f"Hồ sơ {info.get('student_id', '')} thuộc khóa {entry_year} "
                f"nhưng đang trỏ tới CTĐT {stored_version}."
            )
        return curriculum

    def supports_profile(self, profile: Dict[str, Any]) -> bool:
        try:
            self.resolve_profile(profile)
            return True
        except CurriculumNotFoundError:
            return False

    @staticmethod
    def _entry_years(data: Dict[str, Any], version: str, source_label: str) -> list[str]:
        years = []
        for cohort in data.get("applies_to_cohorts") or []:
            match = re.fullmatch(r"K(\d{2})", str(cohort).strip().upper())
            if not match:
                raise ValueError(f"Khóa áp dụng không hợp lệ {cohort!r}: {source_label}")
            years.append(str(1955 + int(match.group(1))))
        return sorted(set(years)) or [version]

    @staticmethod
    def _infer_version(info: Dict[str, Any]) -> Optional[str]:
        class_name = str(info.get("class_name", ""))
        cohort_match = re.search(r"\bK(\d{2})\b", class_name, re.IGNORECASE)
        if cohort_match:
            # K67 entered in 2022, K68 in 2023, ...
            return str(1955 + int(cohort_match.group(1)))

        program_name = str(info.get("program_name", ""))
        year_match = re.search(r"\b(20\d{2})\b", program_name)
        if year_match:
            return year_match.group(1)
        return None


curriculum_repository = CurriculumRepository()
