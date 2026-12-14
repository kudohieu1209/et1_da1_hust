"""Tests for Academic Data migration, verification, backup, rollback, and MongoDB-only runtime."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import mongomock

from app.services.academic_migration import (
    ACADEMIC_COLLECTIONS,
    USER_COLLECTIONS,
    backup_database,
    build_academic_migration_plan,
    migrate_academic_data,
    rollback_academic_migration,
    verify_academic_migration,
)
from app.services.curriculum_reference import CurriculumReferences
from app.services.curriculum_repository import CurriculumNotFoundError, CurriculumRepository
from app.services.data_loader import DataLoader
from app.services.profile_repository import MongoProfileRepository
from app.services.program_catalog import ProgramCatalog
from testing_support import sample_profiles


class AcademicMigrationTests(unittest.TestCase):
    def setUp(self):
        self.database = mongomock.MongoClient()["academic_migration_test"]
        # Seed protected user data to prove migration and rollback never touch it.
        self.database["users"].insert_one({"_id": "20220001", "is_demo": True})
        self.database["student_profiles"].insert_one(
            {"_id": "20220001", "student_id": "20220001", "profile": sample_profiles()["20220001"]}
        )
        self.database["conversations"].insert_one({"_id": "conv-1", "student_id": "20220001"})
        self.database["messages"].insert_one({"_id": 1, "conversation_id": "conv-1", "content": "hi"})
        self.database["student_memory"].insert_one({"_id": "20220001", "enabled": False})

    def test_dry_run_writes_nothing_and_leaves_user_collections_intact(self):
        summary = migrate_academic_data(self.database, dry_run=True)
        self.assertTrue(summary["dry_run"])
        self.assertEqual(summary["collections"]["academic_curricula"]["inserted"], 18)
        self.assertEqual(self.database["academic_curricula"].count_documents({}), 0)
        self.assertEqual(self.database["users"].count_documents({}), 1)
        self.assertEqual(self.database["student_profiles"].count_documents({}), 1)

    def test_migration_is_idempotent_and_preserves_all_versions_and_cohorts(self):
        first = migrate_academic_data(self.database)
        self.assertEqual(first["collections"]["academic_curricula"]["inserted"], 18)
        self.assertEqual(first["collections"]["academic_courses"]["inserted"], 1379)
        self.assertEqual(first["collections"]["academic_auxiliary_courses"]["inserted"], 446)
        self.assertEqual(first["collections"]["academic_programs"]["inserted"], 68)
        self.assertEqual(first["collections"]["academic_curriculum_references"]["inserted"], 109)

        second = migrate_academic_data(self.database)
        for name in ACADEMIC_COLLECTIONS:
            self.assertEqual(second["collections"][name]["inserted"], 0)
            self.assertEqual(second["collections"][name]["updated"], 0)
            self.assertEqual(second["collections"][name]["deleted"], 0)

        verification = verify_academic_migration(self.database)
        self.assertTrue(verification["ok"], verification["errors"])
        self.assertEqual(verification["unique_cohort_keys"], 25)

        # Verify distinct versions remain separate (ET1 2022 vs 2023, BF-E19 2023 vs 2025).
        et1_2022 = self.database["academic_curricula"].find_one({"_id": "ET1::2022"})
        et1_2023 = self.database["academic_curricula"].find_one({"_id": "ET1::2023"})
        self.assertEqual(et1_2022["program"]["total_required_credits"], 126)
        self.assertEqual(et1_2023["program"]["total_required_credits"], 132)
        self.assertEqual(self.database["academic_courses"].count_documents({"curriculum_id": "ET1::2022"}), 117)
        self.assertEqual(self.database["academic_courses"].count_documents({"curriculum_id": "ET1::2023"}), 79)

        # User data remains untouched.
        self.assertEqual(self.database["users"].count_documents({}), 1)
        self.assertEqual(self.database["conversations"].count_documents({}), 1)
        self.assertEqual(self.database["messages"].count_documents({}), 1)

    def test_duplicate_cohort_in_source_curricula_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for idx, version in enumerate(("2022", "2023")):
                (root / f"bf1_{idx}.json").write_text(
                    json.dumps(
                        {
                            "program": {"program_id": "BF1", "program_code": "BF1", "curriculum_version": version},
                            "applies_to_cohorts": ["K68"],
                            "courses": [],
                        }
                    ),
                    encoding="utf-8",
                )
            with self.assertRaises(ValueError):
                build_academic_migration_plan(curricula_dir=root)

    def test_backup_and_rollback_restore_only_academic_collections(self):
        migrate_academic_data(self.database)
        with tempfile.TemporaryDirectory() as tmp:
            backup_dir = Path(tmp) / "backup"
            manifest = backup_database(self.database, backup_dir)
            self.assertEqual(manifest["collections"]["academic_curricula"], 18)
            self.assertEqual(manifest["collections"]["users"], 1)

            # Mutate academic collection and user collection after backup.
            self.database["academic_curricula"].delete_many({})
            self.database["users"].insert_one({"_id": "20229999", "is_demo": False})

            rollback_academic_migration(self.database, backup_dir=backup_dir)
            self.assertEqual(self.database["academic_curricula"].count_documents({}), 18)
            # Protected user collection was NOT rolled back or overwritten.
            self.assertEqual(self.database["users"].count_documents({}), 2)
            self.assertEqual(self.database["student_memory"].count_documents({}), 1)
            for col in USER_COLLECTIONS:
                self.assertIn(col, USER_COLLECTIONS)

    def test_unmigrated_database_raises_clear_curriculum_error(self):
        empty_db = mongomock.MongoClient()["empty_academic_db"]
        empty_repo = CurriculumRepository(database=empty_db)
        with mock.patch("app.services.data_loader.curriculum_repository", empty_repo):
            with self.assertRaises(CurriculumNotFoundError):
                DataLoader(profiles=MongoProfileRepository(empty_db), database=empty_db)

    def test_runtime_repositories_read_from_mongodb_without_json_files(self):
        migrate_academic_data(self.database)
        repo = CurriculumRepository(database=self.database)
        refs = CurriculumReferences(database=self.database)
        with mock.patch("app.services.program_catalog.curriculum_repository", repo):
            catalog = ProgramCatalog(database=self.database)
            catalog.references = refs
            with mock.patch("pathlib.Path.open", side_effect=AssertionError("Unexpected runtime file open")):
                self.assertEqual(len(repo.list_programs()), 18)
                self.assertEqual(repo.get("ET1", "2022")["program"]["total_required_credits"], 126)
                self.assertEqual(len(catalog.list()), 68)
                self.assertTrue(refs.for_program("IT1"))
                with mock.patch("app.services.data_loader.curriculum_repository", repo):
                    loader = DataLoader(profiles=MongoProfileRepository(self.database), database=self.database)
                    self.assertEqual(len(loader.aux_courses), 446)
                    self.assertIsNotNone(loader.get_course("ET1000"))


if __name__ == "__main__":
    unittest.main()
