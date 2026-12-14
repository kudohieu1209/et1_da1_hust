"""Expose every collected curriculum from MongoDB for reading without inventing audit rules."""
from __future__ import annotations

from typing import Any, Optional

from pymongo import ASCENDING
from pymongo.database import Database

from app.services.mongo_client import get_mongo_database

_INTERNAL_REF_KEYS = frozenset({"_id", "migrated_at"})


class CurriculumReferences:
    def __init__(self, database: Optional[Database] = None):
        self._database = database
        self.records: dict[str, list[dict[str, Any]]] = {}
        self.reload()

    def reload(self) -> None:
        database = self._database if self._database is not None else get_mongo_database()
        records: dict[str, list[dict[str, Any]]] = {}
        for doc in database["academic_curriculum_references"].find({}).sort("_id", ASCENDING):
            row = {k: v for k, v in doc.items() if k not in _INTERNAL_REF_KEYS}
            code = str(row.get("program_code") or "").upper()
            if not code:
                continue
            records.setdefault(code, []).append(row)
        self.records = records

    def for_program(self, code: str) -> list[dict[str, Any]]:
        return self.records.get(code.upper(), [])


curriculum_references = CurriculumReferences()
