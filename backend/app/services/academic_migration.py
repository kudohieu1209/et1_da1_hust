"""Idempotent migration, verification, backup, and rollback for AHUST Academic Data.

Source JSON/Markdown files in ``data/`` remain the Git-tracked, auditable
source of truth for provenance, while MongoDB is the unified runtime store.
This module strictly manages Academic Data collections and refuses to modify
or delete User Data collections.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence

from bson import json_util
from pymongo import ASCENDING, ReplaceOne
from pymongo.database import Database

from app.core.config import (
    CURRICULA_DIR,
    CURRICULUM_REFERENCES_DIR,
    DATA_DIR,
    PROGRAM_CANDIDATES_FILE,
    PROGRAM_CATALOG_FILE,
    PROGRAM_SOURCES_FILE,
    PROJECT_DIR,
    RAW_CONDITIONS_FILE,
    REVIEWED_CURRICULA_DIR,
)

ACADEMIC_MIGRATION_SCHEMA_VERSION = "ahust-academic-mongo.v1"

ACADEMIC_COLLECTIONS: tuple[str, ...] = (
    "academic_curricula",
    "academic_courses",
    "academic_auxiliary_courses",
    "academic_programs",
    "academic_curriculum_references",
    "migration_metadata",
)

USER_COLLECTIONS: tuple[str, ...] = (
    "users",
    "sessions",
    "student_profiles",
    "conversations",
    "messages",
    "counters",
    "student_memory",
)

RAG_COLLECTIONS: tuple[str, ...] = ("rag_chunks",)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _canonical_hash(payload: Any) -> str:
    encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _strip_migration_timestamp(doc: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if doc is None:
        return None
    cleaned = dict(doc)
    cleaned.pop("migrated_at", None)
    return cleaned


def _entry_years(data: Dict[str, Any], version: str, source_label: str) -> List[str]:
    years: List[str] = []
    for cohort in data.get("applies_to_cohorts") or []:
        match = re.fullmatch(r"K(\d{2})", str(cohort).strip().upper())
        if not match:
            raise ValueError(f"Khóa áp dụng không hợp lệ {cohort!r}: {source_label}")
        years.append(str(1955 + int(match.group(1))))
    return sorted(set(years)) or [version]


def _load_approvals(data_dir: Path) -> Dict[str, Dict[str, Any]]:
    approval_path = data_dir / "curriculum_approvals.json"
    if not approval_path.exists():
        return {}
    payload = json.loads(approval_path.read_text(encoding="utf-8"))
    by_id: Dict[str, Dict[str, Any]] = {}
    for entry in payload.get("approvals", []):
        if isinstance(entry, dict) and entry.get("candidate_id"):
            by_id[str(entry["candidate_id"])] = dict(entry)
    return by_id


def build_academic_migration_plan(
    *,
    curricula_dir: Path = CURRICULA_DIR,
    data_dir: Path = DATA_DIR,
    raw_conditions_file: Path = RAW_CONDITIONS_FILE,
    program_catalog_file: Path = PROGRAM_CATALOG_FILE,
    program_sources_file: Path = PROGRAM_SOURCES_FILE,
    program_candidates_file: Path = PROGRAM_CANDIDATES_FILE,
    references_dir: Path = CURRICULUM_REFERENCES_DIR,
    reviewed_dir: Path = REVIEWED_CURRICULA_DIR,
) -> Dict[str, Any]:
    """Read source JSON files and construct deterministic MongoDB documents."""
    curricula_dir = Path(curricula_dir)
    data_dir = Path(data_dir)
    raw_conditions_file = Path(raw_conditions_file)
    program_catalog_file = Path(program_catalog_file)
    program_sources_file = Path(program_sources_file)
    program_candidates_file = Path(program_candidates_file)
    references_dir = Path(references_dir)
    reviewed_dir = Path(reviewed_dir)

    approvals_by_id = _load_approvals(data_dir)
    migrated_at = _utc_now_iso()

    curricula_docs: List[Dict[str, Any]] = []
    courses_docs: List[Dict[str, Any]] = []
    seen_cohort_keys: set[tuple[str, str]] = set()
    seen_curriculum_ids: set[str] = set()

    for path in sorted(curricula_dir.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        program = data.get("program", {})
        code = str(program.get("program_code", "")).strip().upper()
        version = str(program.get("curriculum_version", "")).strip()
        courses = data.get("courses")
        if not code or not version or not isinstance(courses, list):
            raise ValueError(f"Curriculum không hợp lệ: {path}")

        entry_years = _entry_years(data, version, str(path))
        for year in entry_years:
            key = (code, year)
            if key in seen_cohort_keys:
                raise ValueError(f"Trùng curriculum {code} cho năm nhập học {year}: {path}")
            seen_cohort_keys.add(key)

        curriculum_id = f"{code}::{version}"
        if curriculum_id in seen_curriculum_ids:
            raise ValueError(f"Trùng curriculum_id {curriculum_id}: {path}")
        seen_curriculum_ids.add(curriculum_id)

        approval = approvals_by_id.get(f"{code}-{version}")
        rel_file = path.name
        try:
            rel_file = str(path.resolve().relative_to(PROJECT_DIR.resolve())).replace("\\", "/")
        except ValueError:
            rel_file = path.name

        curriculum_doc: Dict[str, Any] = {
            "_id": curriculum_id,
            "schema_version": data.get("schema_version", "1.0.0"),
            "program_code": code,
            "program_id": str(program.get("program_id", "")).strip().upper(),
            "curriculum_version": version,
            "entry_years": entry_years,
            "applies_to_cohorts": list(data.get("applies_to_cohorts") or []),
            "program": dict(program),
            "sources": list(data.get("sources") or []),
            "graduation_paths": list(data.get("graduation_paths") or []),
            "groups": list(data.get("groups") or []),
            "non_credit_group_ids": list(data.get("non_credit_group_ids") or []),
            "build_warnings": list(data.get("build_warnings") or []),
            "approval": approval,
            "course_count": len(courses),
            "source_file": rel_file,
            "content_sha256": _canonical_hash(data),
            "migrated_at": migrated_at,
        }
        curricula_docs.append(curriculum_doc)

        for order, course in enumerate(courses):
            course_code = str(course.get("code", "")).strip().upper()
            if not course_code:
                raise ValueError(f"Học phần thiếu mã trong {path} ở vị trí {order}")
            courses_docs.append(
                {
                    "_id": f"{curriculum_id}::{course_code}",
                    "curriculum_id": curriculum_id,
                    "program_code": code,
                    "curriculum_version": version,
                    "order": order,
                    "code": course_code,
                    **course,
                    "migrated_at": migrated_at,
                }
            )

    aux_docs: List[Dict[str, Any]] = []
    if raw_conditions_file.exists():
        raw_items = json.loads(raw_conditions_file.read_text(encoding="utf-8"))
        for item in raw_items:
            if not isinstance(item, dict) or not item.get("code"):
                continue
            code = str(item["code"]).strip().upper()
            aux_docs.append(
                {
                    "_id": code,
                    "code": code,
                    "name": item.get("name", ""),
                    "credits": float(item.get("credits", 0) or 0),
                    "condition": item.get("condition", ""),
                    "source_file": "data/raw/ctt_et_conditions.json",
                    "migrated_at": migrated_at,
                }
            )

    program_docs: List[Dict[str, Any]] = []
    catalog_source: Dict[str, Any] = {}
    sources_discovered_at: Optional[str] = None
    if program_catalog_file.exists():
        catalog_payload = json.loads(program_catalog_file.read_text(encoding="utf-8"))
        programs = catalog_payload.get("programs", [])
        if not isinstance(programs, list):
            raise ValueError(f"Danh mục chương trình không hợp lệ: {program_catalog_file}")
        catalog_source = dict(catalog_payload.get("source", {}))

        source_map: Dict[str, Dict[str, Any]] = {}
        if program_sources_file.exists():
            source_payload = json.loads(program_sources_file.read_text(encoding="utf-8"))
            sources_discovered_at = source_payload.get("discovered_at")
            for item in source_payload.get("records", []):
                if isinstance(item, dict) and item.get("admission_code"):
                    source_map[str(item["admission_code"]).upper()] = item

        candidate_map: Dict[str, List[Dict[str, Any]]] = {}
        if program_candidates_file.exists():
            candidate_payload = json.loads(program_candidates_file.read_text(encoding="utf-8"))
            for item in candidate_payload.get("records", []):
                if isinstance(item, dict) and item.get("admission_code"):
                    candidate_map.setdefault(str(item["admission_code"]).upper(), []).append(item)

        for order, program in enumerate(programs):
            if not isinstance(program, dict) or not program.get("admission_code"):
                continue
            admission_code = str(program["admission_code"]).strip().upper()
            program_docs.append(
                {
                    "_id": admission_code,
                    **program,
                    "admission_code": admission_code,
                    "order": order,
                    "curriculum_source_record": source_map.get(admission_code),
                    "curriculum_candidates": candidate_map.get(admission_code, []),
                    "migrated_at": migrated_at,
                }
            )

    activations = {
        str(a.get("source_candidate_id") or a["candidate_id"]): str(a["candidate_id"]).rsplit("-", 1)[-1]
        for a in approvals_by_id.values()
        if a.get("status") == "approved"
    }
    ref_map: Dict[str, Dict[str, Any]] = {}
    for directory in (references_dir, reviewed_dir):
        if not directory.exists():
            continue
        for path in sorted(directory.glob("*.json")):
            raw = json.loads(path.read_text(encoding="utf-8"))
            code = str(raw.get("admission_code") or "").strip().upper()
            if not code:
                continue
            notes = [
                str(n)
                for n in raw.get("notes", [])
                if not re.search(r"[A-Za-z]:\\|appdata", str(n), re.I)
            ]
            groups = [
                {
                    "name": group.get("name") or "Học phần trong nguồn",
                    "required_credits": group.get("required_credits"),
                    "counts_toward_degree": group.get("counts_toward_degree"),
                    "kind": group.get("kind"),
                    "courses": group.get("courses", []),
                }
                for group in raw.get("groups", [])
            ]
            ref_map[path.stem] = {
                "_id": path.stem,
                "id": path.stem,
                "program_code": code,
                "name": raw.get("name", code),
                "curriculum_version": raw.get("curriculum_version"),
                "normalized_version": activations.get(path.stem),
                "applies_to_cohorts": raw.get("applies_to_cohorts") or [],
                "total_credits": raw.get("total_credits"),
                "source_url": raw.get("source_url"),
                "source_title": raw.get("source_title"),
                "retrieved_at": raw.get("retrieved_at"),
                "graduation_rule": raw.get("graduation_rule"),
                "groups": groups,
                "notes": notes,
                "source_review": raw.get("source_review"),
                "course_count": len({c.get("code") for g in groups for c in g["courses"] if c.get("code")}),
                "migrated_at": migrated_at,
            }
    ref_docs = [ref_map[key] for key in sorted(ref_map)]

    metadata_doc: Dict[str, Any] = {
        "_id": "academic_data_v1",
        "schema_version": ACADEMIC_MIGRATION_SCHEMA_VERSION,
        "migrated_at": migrated_at,
        "catalog_source": catalog_source,
        "curriculum_sources_discovered_at": sources_discovered_at,
        "counts": {
            "academic_curricula": len(curricula_docs),
            "academic_courses": len(courses_docs),
            "academic_auxiliary_courses": len(aux_docs),
            "academic_programs": len(program_docs),
            "academic_curriculum_references": len(ref_docs),
        },
        "checksums": {
            "academic_curricula": _canonical_hash([_strip_migration_timestamp(d) for d in curricula_docs]),
            "academic_courses": _canonical_hash([_strip_migration_timestamp(d) for d in courses_docs]),
            "academic_auxiliary_courses": _canonical_hash([_strip_migration_timestamp(d) for d in aux_docs]),
            "academic_programs": _canonical_hash([_strip_migration_timestamp(d) for d in program_docs]),
            "academic_curriculum_references": _canonical_hash([_strip_migration_timestamp(d) for d in ref_docs]),
        },
    }

    return {
        "academic_curricula": curricula_docs,
        "academic_courses": courses_docs,
        "academic_auxiliary_courses": aux_docs,
        "academic_programs": program_docs,
        "academic_curriculum_references": ref_docs,
        "migration_metadata": [metadata_doc],
    }


def ensure_academic_indexes(database: Database) -> None:
    """Create deterministic indexes and uniqueness constraints on Academic Data collections."""
    curricula = database["academic_curricula"]
    curricula.create_index(
        [("program_code", ASCENDING), ("curriculum_version", ASCENDING)],
        unique=True,
        name="uniq_program_version",
    )
    curricula.create_index(
        [("program_code", ASCENDING), ("entry_years", ASCENDING)],
        unique=True,
        name="uniq_program_entry_year",
    )
    curricula.create_index(
        [("program_id", ASCENDING), ("curriculum_version", ASCENDING)],
        name="idx_program_id_version",
    )

    courses = database["academic_courses"]
    courses.create_index(
        [("curriculum_id", ASCENDING), ("code", ASCENDING)],
        unique=True,
        name="uniq_curriculum_course",
    )
    courses.create_index(
        [("curriculum_id", ASCENDING), ("order", ASCENDING)],
        name="idx_curriculum_order",
    )
    courses.create_index([("code", ASCENDING)], name="idx_course_code")

    database["academic_auxiliary_courses"].create_index([("code", ASCENDING)], unique=True, name="uniq_aux_code")

    programs = database["academic_programs"]
    programs.create_index([("admission_code", ASCENDING)], unique=True, name="uniq_admission_code")
    programs.create_index([("order", ASCENDING)], name="idx_program_order")

    database["academic_curriculum_references"].create_index([("program_code", ASCENDING)], name="idx_ref_program_code")


class UnsafeMigrationError(RuntimeError):
    """Migration would delete MongoDB documents that are missing from the local source."""

    def __init__(self, deletions: Dict[str, int]):
        self.deletions = deletions
        detail = ", ".join(f"{name}: {count}" for name, count in deletions.items())
        super().__init__(
            f"Từ chối migration: sẽ xóa tài liệu MongoDB không còn trong nguồn local ({detail}). "
            "Kiểm tra data/processed và data/raw, xem trước bằng --dry-run; nếu thật sự muốn xóa, "
            "chạy lại với --allow-prune. Chưa có gì bị ghi."
        )


def _collection_diff(collection, desired_docs: List[Dict[str, Any]]) -> Dict[str, Any]:
    existing_docs = {doc["_id"]: doc for doc in collection.find({})}
    desired_ids = {doc["_id"] for doc in desired_docs}
    to_insert: List[Dict[str, Any]] = []
    to_update: List[Dict[str, Any]] = []
    unchanged = 0
    for doc in desired_docs:
        current = existing_docs.get(doc["_id"])
        if current is None:
            to_insert.append(doc)
        elif _strip_migration_timestamp(current) != _strip_migration_timestamp(doc):
            to_update.append(doc)
        else:
            unchanged += 1
    return {
        "insert_docs": to_insert,
        "update_docs": to_update,
        "unchanged": unchanged,
        "delete_ids": sorted(set(existing_docs) - desired_ids),
    }


def _bulk_upsert(collection, docs: List[Dict[str, Any]]) -> None:
    if not docs:
        return
    try:
        ops = [ReplaceOne({"_id": doc["_id"]}, doc, upsert=True) for doc in docs]
        collection.bulk_write(ops, ordered=False)
    except TypeError:
        # mongomock 4.3 BulkOperationBuilder.add_replace lacks pymongo 4.19's `sort` kwarg.
        for doc in docs:
            collection.replace_one({"_id": doc["_id"]}, doc, upsert=True)


def migrate_academic_data(
    database: Database,
    *,
    dry_run: bool = False,
    allow_prune: bool = False,
    plan: Optional[Dict[str, Any]] = None,
    **plan_kwargs: Any,
) -> Dict[str, Any]:
    """Migrate Academic Data JSON files into MongoDB idempotently.

    All diffs are computed before anything is written. Documents that exist in
    MongoDB but not in the local source are only deleted with ``allow_prune=True``;
    otherwise :class:`UnsafeMigrationError` is raised and nothing is written, so an
    empty or incomplete ``data/`` folder can never wipe MongoDB.
    """
    target_plan = plan if plan is not None else build_academic_migration_plan(**plan_kwargs)

    diffs: Dict[str, Dict[str, Any]] = {}
    for name in ACADEMIC_COLLECTIONS:
        if name in USER_COLLECTIONS:
            raise RuntimeError(f"Refusing to mutate user collection: {name}")
        diffs[name] = _collection_diff(database[name], target_plan[name])

    deletions = {name: len(diff["delete_ids"]) for name, diff in diffs.items() if diff["delete_ids"]}
    if deletions and not allow_prune and not dry_run:
        raise UnsafeMigrationError(deletions)

    if not dry_run:
        ensure_academic_indexes(database)

    summary: Dict[str, Any] = {
        "dry_run": dry_run,
        "schema_version": ACADEMIC_MIGRATION_SCHEMA_VERSION,
        "requires_allow_prune": bool(deletions),
        "collections": {},
    }

    for name in ACADEMIC_COLLECTIONS:
        desired = target_plan[name]
        diff = diffs[name]
        collection = database[name]
        if not dry_run:
            _bulk_upsert(collection, diff["insert_docs"] + diff["update_docs"])
            if diff["delete_ids"]:
                collection.delete_many({"_id": {"$in": diff["delete_ids"]}})

        summary["collections"][name] = {
            "desired": len(desired),
            "inserted": len(diff["insert_docs"]),
            "updated": len(diff["update_docs"]),
            "unchanged": diff["unchanged"],
            "deleted": len(diff["delete_ids"]),
            "current_after": (
                len(desired) if not dry_run else collection.count_documents({})
            ),
        }

    return summary


def verify_academic_migration(
    database: Database,
    *,
    plan: Optional[Dict[str, Any]] = None,
    **plan_kwargs: Any,
) -> Dict[str, Any]:
    """Verify MongoDB Academic Data collections match source JSON checksums and counts."""
    expected = plan if plan is not None else build_academic_migration_plan(**plan_kwargs)
    errors: List[str] = []
    details: Dict[str, Any] = {}

    for name in ACADEMIC_COLLECTIONS:
        expected_docs = sorted(expected[name], key=lambda item: str(item["_id"]))
        actual_docs = sorted(database[name].find({}), key=lambda item: str(item["_id"]))
        expected_hash = _canonical_hash([_strip_migration_timestamp(d) for d in expected_docs])
        actual_hash = _canonical_hash([_strip_migration_timestamp(d) for d in actual_docs])
        matched = len(expected_docs) == len(actual_docs) and expected_hash == actual_hash
        if not matched:
            errors.append(
                f"{name}: expected {len(expected_docs)} docs ({expected_hash[:12]}), "
                f"found {len(actual_docs)} docs ({actual_hash[:12]})"
            )
        details[name] = {
            "expected_count": len(expected_docs),
            "actual_count": len(actual_docs),
            "checksum_match": expected_hash == actual_hash,
        }

    # Verify cohort uniqueness across all academic_curricula documents.
    seen_cohorts: set[tuple[str, str]] = set()
    for doc in database["academic_curricula"].find({}):
        code = str(doc.get("program_code", "")).upper()
        for year in doc.get("entry_years") or []:
            key = (code, str(year))
            if key in seen_cohorts:
                errors.append(f"Duplicate cohort mapping in MongoDB: {key}")
            seen_cohorts.add(key)

    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "collections": details,
        "unique_cohort_keys": len(seen_cohorts),
    }


def backup_database(
    database: Database,
    output_dir: Path,
    collections: Optional[Iterable[str]] = None,
) -> Dict[str, Any]:
    """Export MongoDB collections to extended-JSON files for safe pre-migration backup."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    target_names = list(collections) if collections is not None else sorted(database.list_collection_names())

    counts: Dict[str, int] = {}
    for name in target_names:
        docs = list(database[name].find({}))
        counts[name] = len(docs)
        (output_dir / f"{name}.json").write_text(
            json_util.dumps(docs, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    manifest = {
        "created_at": _utc_now_iso(),
        "database": database.name,
        "collections": counts,
    }
    (output_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return manifest


class InvalidBackupError(ValueError):
    """Backup directory is missing, incomplete, or inconsistent with its manifest."""


def load_backup_for_rollback(
    backup_dir: Path,
    targets: Sequence[str],
    *,
    database_name: Optional[str] = None,
) -> Dict[str, List[Dict[str, Any]]]:
    """Read and validate every target collection from a backup without touching MongoDB.

    The manifest written by :func:`backup_database` is authoritative: a collection
    listed there must have a file whose document count matches; a collection absent
    from the manifest did not exist when the backup was taken and restores as empty.
    """
    backup_dir = Path(backup_dir)
    manifest_file = backup_dir / "manifest.json"
    if not manifest_file.is_file():
        raise InvalidBackupError(f"Không tìm thấy {manifest_file}. Đây không phải thư mục backup hợp lệ.")
    try:
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        counts = manifest["collections"]
    except (ValueError, KeyError, TypeError) as exc:
        raise InvalidBackupError(f"manifest.json hỏng: {exc}") from exc
    if database_name and manifest.get("database") and manifest["database"] != database_name:
        raise InvalidBackupError(
            f"Backup thuộc database '{manifest['database']}', không phải '{database_name}'."
        )

    loaded: Dict[str, List[Dict[str, Any]]] = {}
    for name in targets:
        if name not in counts:
            loaded[name] = []
            continue
        backup_file = backup_dir / f"{name}.json"
        if not backup_file.is_file():
            raise InvalidBackupError(f"Thiếu {backup_file} dù manifest ghi {counts[name]} documents.")
        try:
            docs = json_util.loads(backup_file.read_text(encoding="utf-8"))
        except Exception as exc:
            raise InvalidBackupError(f"Không đọc được {backup_file}: {exc}") from exc
        if not isinstance(docs, list) or len(docs) != int(counts[name]):
            found = len(docs) if isinstance(docs, list) else type(docs).__name__
            raise InvalidBackupError(f"{backup_file}: manifest ghi {counts[name]} documents, đọc được {found}.")
        loaded[name] = docs
    return loaded


def rollback_academic_migration(
    database: Database,
    backup_dir: Path,
    *,
    include_rag: bool = False,
) -> Dict[str, Any]:
    """Rollback ONLY academic (and optionally RAG) collections; never touches user collections.

    The whole backup is read and validated first; MongoDB is modified only after
    every target collection loaded successfully.
    """
    if backup_dir is None:
        raise InvalidBackupError("Rollback bắt buộc phải chỉ định thư mục backup.")
    targets: Sequence[str] = ACADEMIC_COLLECTIONS + (RAG_COLLECTIONS if include_rag else ())
    for name in targets:
        if name in USER_COLLECTIONS:
            raise RuntimeError(f"Refusing to rollback protected user collection: {name}")

    loaded = load_backup_for_rollback(backup_dir, targets, database_name=getattr(database, "name", None))

    restored: Dict[str, Any] = {}
    for name in targets:
        collection = database[name]
        docs = loaded[name]
        collection.delete_many({})
        if docs:
            collection.insert_many(docs)
        restored[name] = {"action": "restored_from_backup", "count": len(docs)}

    return {"rolled_back": restored, "protected_user_collections": list(USER_COLLECTIONS)}
