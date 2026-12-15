"""Data-safety guards: startup never writes, missing sources never prune, rollback validates first."""

from __future__ import annotations

import asyncio
import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

import mongomock

import migrate_mongodb
from app.rag.document_loader import DocumentChunk
from app.rag.vector_store import UnsafeSyncError, VectorStoreManager
from app.services.academic_migration import (
    ACADEMIC_COLLECTIONS,
    InvalidBackupError,
    UnsafeMigrationError,
    backup_database,
    migrate_academic_data,
    rollback_academic_migration,
)


class _StubEmbedder:
    model_name = "all-MiniLM-L6-v2"
    dimensions = 384

    def embed_texts(self, texts):
        return [[1.0] + [0.0] * (self.dimensions - 1) for _ in texts]

    def embed_query(self, text):
        return [1.0] + [0.0] * (self.dimensions - 1)


def _chunk(file_name: str, index: int, text: str = "Nội dung", file_hash: str = "h1") -> DocumentChunk:
    return DocumentChunk(
        text,
        {
            "source": file_name,
            "file_name": file_name,
            "chunk_index": index,
            "file_hash": file_hash,
            "document_type": "academic_regulation",
        },
    )


def _empty_plan():
    return {name: [] for name in ACADEMIC_COLLECTIONS}


def _quiet(fn, *args, **kwargs):
    out = io.StringIO()
    with redirect_stdout(out), redirect_stderr(io.StringIO()):
        result = fn(*args, **kwargs)
    return result, out.getvalue()


class StartupTests(unittest.TestCase):
    def test_startup_only_reads_rag_status(self):
        from app.main import app, lifespan
        from app.rag.rag_engine import rag_engine

        with mock.patch.object(rag_engine.vector_store, "sync_documents", side_effect=AssertionError("startup must not sync")), \
                mock.patch.object(rag_engine.vector_store, "get_stats", return_value={"total_chunks": 0}) as stats:
            async def run():
                async with lifespan(app):
                    pass

            _quiet(asyncio.run, run())
        stats.assert_called_once()


class RagSyncGuardTests(unittest.TestCase):
    def setUp(self):
        self.database = mongomock.MongoClient()["rag_guard_test"]
        self.embedder = _StubEmbedder()
        self.manager = VectorStoreManager(database=self.database, embedder=self.embedder)
        self.load = "app.rag.vector_store.document_loader.load_all_chunks"
        with mock.patch(self.load, return_value=[_chunk("a.md", 0), _chunk("a.md", 1), _chunk("b.md", 0)]):
            _quiet(self.manager.sync_documents, ensure_index=False)
        self.assertEqual(self.manager.collection.count_documents({}), 3)

    def test_missing_file_is_refused_before_any_write(self):
        with mock.patch(self.load, return_value=[_chunk("a.md", 0, "Đã sửa", "h2"), _chunk("a.md", 1, "Đã sửa", "h2")]):
            with self.assertRaises(UnsafeSyncError) as ctx:
                self.manager.sync_documents(ensure_index=False)
        self.assertEqual(ctx.exception.missing_files, ["b.md"])
        self.assertEqual(self.manager.collection.count_documents({}), 3)
        # a.md was not updated either: refusal happens before writing.
        self.assertEqual(self.manager.collection.find_one({"_id": "a.md_chunk_0"})["file_hash"], "h1")

    def test_shrinking_a_present_file_prunes_without_flag(self):
        with mock.patch(self.load, return_value=[_chunk("a.md", 0, "Mới", "h2"), _chunk("b.md", 0)]):
            res, _ = _quiet(self.manager.sync_documents, ensure_index=False)
        self.assertEqual(res["deleted_chunks"], 1)
        self.assertIsNone(self.manager.collection.find_one({"_id": "a.md_chunk_1"}))

    def test_allow_prune_removes_missing_file(self):
        with mock.patch(self.load, return_value=[_chunk("a.md", 0), _chunk("a.md", 1)]):
            res, _ = _quiet(self.manager.sync_documents, ensure_index=False, allow_prune=True)
        self.assertEqual(res["deleted_chunks"], 1)
        self.assertEqual(self.manager.collection.count_documents({}), 2)

    def test_force_failure_keeps_existing_chunks(self):
        chunks = [_chunk("a.md", 0), _chunk("a.md", 1), _chunk("b.md", 0)]
        with mock.patch(self.load, return_value=chunks), \
                mock.patch.object(self.embedder, "embed_texts", side_effect=RuntimeError("embedding API down")):
            with self.assertRaises(RuntimeError):
                self.manager.sync_documents(force=True, ensure_index=False)
        self.assertEqual(self.manager.collection.count_documents({}), 3)

    def test_plan_sync_reports_missing_files(self):
        with mock.patch(self.load, return_value=[]):
            plan = self.manager.plan_sync()
        self.assertTrue(plan["requires_allow_prune"])
        self.assertEqual(plan["files_missing_from_source"], ["a.md", "b.md"])
        self.assertEqual(plan["chunks_of_missing_files"], 3)


class AcademicGuardTests(unittest.TestCase):
    def setUp(self):
        self.database = mongomock.MongoClient()["academic_guard_test"]
        self.database["academic_courses"].insert_many([
            {"_id": "c1:ET1000", "curriculum_id": "c1", "code": "ET1000"},
            {"_id": "c1:ET2000", "curriculum_id": "c1", "code": "ET2000"},
        ])

    def test_empty_source_is_refused_and_nothing_written(self):
        plan = _empty_plan()
        plan["academic_programs"] = [{"_id": "NEW", "admission_code": "NEW"}]
        with self.assertRaises(UnsafeMigrationError) as ctx:
            migrate_academic_data(self.database, plan=plan)
        self.assertEqual(ctx.exception.deletions, {"academic_courses": 2})
        self.assertEqual(self.database["academic_courses"].count_documents({}), 2)
        self.assertEqual(self.database["academic_programs"].count_documents({}), 0)

    def test_dry_run_reports_without_raising(self):
        summary = migrate_academic_data(self.database, dry_run=True, plan=_empty_plan())
        self.assertTrue(summary["requires_allow_prune"])
        self.assertEqual(summary["collections"]["academic_courses"]["deleted"], 2)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 2)

    def test_allow_prune_deletes(self):
        migrate_academic_data(self.database, allow_prune=True, plan=_empty_plan())
        self.assertEqual(self.database["academic_courses"].count_documents({}), 0)


class RollbackGuardTests(unittest.TestCase):
    def setUp(self):
        self.database = mongomock.MongoClient()["rollback_guard_test"]
        self.database["academic_courses"].insert_many([{"_id": "ET1000"}, {"_id": "ET2000"}])
        self.database["users"].insert_one({"_id": "20220001"})
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.backup = Path(self.tmp.name) / "backup"
        backup_database(self.database, self.backup)
        self.database["academic_courses"].insert_one({"_id": "ET3000"})

    def test_requires_backup_dir(self):
        with self.assertRaises(InvalidBackupError):
            rollback_academic_migration(self.database, None)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 3)

    def test_corrupt_backup_changes_nothing(self):
        (self.backup / "academic_courses.json").write_text("[{broken", encoding="utf-8")
        with self.assertRaises(InvalidBackupError):
            rollback_academic_migration(self.database, self.backup)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 3)

    def test_count_mismatch_changes_nothing(self):
        (self.backup / "academic_courses.json").write_text("[]", encoding="utf-8")
        with self.assertRaises(InvalidBackupError):
            rollback_academic_migration(self.database, self.backup)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 3)

    def test_missing_manifest_changes_nothing(self):
        (self.backup / "manifest.json").unlink()
        with self.assertRaises(InvalidBackupError):
            rollback_academic_migration(self.database, self.backup)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 3)

    def test_valid_backup_restores(self):
        result = rollback_academic_migration(self.database, self.backup)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 2)
        self.assertEqual(result["rolled_back"]["academic_courses"]["count"], 2)
        self.assertEqual(self.database["users"].count_documents({}), 1)


class CliGuardTests(unittest.TestCase):
    def setUp(self):
        self.database = mongomock.MongoClient()["cli_guard_test"]
        self.database["academic_courses"].insert_one({"_id": "ET1000"})
        self.database["rag_chunks"].insert_one({"_id": "a.md_chunk_0", "file_name": "a.md", "text": "x"})
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        patcher = mock.patch.object(migrate_mongodb, "_backup_root", return_value=Path(self.tmp.name) / "backups")
        patcher.start()
        self.addCleanup(patcher.stop)

    def _run(self, *argv):
        try:
            code, out = _quiet(migrate_mongodb.main, list(argv), database=self.database)
        except SystemExit as exc:
            return exc.code, ""
        return code, out

    def _assert_untouched(self):
        self.assertEqual(self.database["academic_courses"].count_documents({}), 1)
        self.assertEqual(self.database["rag_chunks"].count_documents({}), 1)

    def test_no_arguments_only_prints_help(self):
        code, _ = self._run()
        self.assertEqual(code, migrate_mongodb.EXIT_USAGE)
        self._assert_untouched()

    def test_invalid_combinations_are_rejected(self):
        for argv in (
            ["--dry-run", "--rollback", "--from-backup", self.tmp.name],
            ["--rollback"],
            ["--rollback", "--all", "--from-backup", self.tmp.name],
            ["--dry-run"],
            ["--force-rag"],
        ):
            with self.subTest(argv=argv):
                code, _ = self._run(*argv)
                self.assertEqual(code, migrate_mongodb.EXIT_USAGE)
        self._assert_untouched()

    def test_verify_is_read_only(self):
        with mock.patch.object(VectorStoreManager, "ensure_vector_search_index", side_effect=AssertionError("verify must not create index")), \
                mock.patch.object(VectorStoreManager, "sync_documents", side_effect=AssertionError("verify must not sync")), \
                mock.patch.object(VectorStoreManager, "verify_vector_search", return_value={"ok": True}):
            code, _ = self._run("--verify")
        self.assertEqual(code, migrate_mongodb.EXIT_VERIFY_FAILED)  # academic data differs from source
        self._assert_untouched()

    def test_missing_sources_refuse_whole_run(self):
        with mock.patch("app.services.academic_migration.build_academic_migration_plan", return_value=_empty_plan()), \
                mock.patch("app.rag.vector_store.document_loader.load_all_chunks", return_value=[]):
            code, out = self._run("--all")
        self.assertEqual(code, migrate_mongodb.EXIT_REFUSED)
        self.assertIn("--allow-prune", json.loads(out)["error"])
        self._assert_untouched()

    def test_rollback_with_bad_backup_changes_nothing(self):
        code, _ = self._run("--rollback", "--from-backup", str(Path(self.tmp.name) / "nope"))
        self.assertEqual(code, migrate_mongodb.EXIT_REFUSED)
        self.assertFalse((Path(self.tmp.name) / "backups").exists())
        self._assert_untouched()

    def test_rollback_saves_safety_backup_first(self):
        backup = Path(self.tmp.name) / "good"
        backup_database(self.database, backup)
        self.database["academic_courses"].insert_one({"_id": "ET2000"})
        code, out = self._run("--rollback", "--from-backup", str(backup))
        self.assertEqual(code, migrate_mongodb.EXIT_OK)
        self.assertEqual(self.database["academic_courses"].count_documents({}), 1)
        safety = Path(json.loads(out)["safety_backup"]["path"])
        self.assertEqual(json.loads((safety / "manifest.json").read_text())["collections"]["academic_courses"], 2)


if __name__ == "__main__":
    unittest.main()
