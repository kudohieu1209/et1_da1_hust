"""CLI to backup, dry-run, migrate, verify, and rollback AHUST MongoDB data.

Usage examples:
  python backend/migrate_mongodb.py --backup
  python backend/migrate_mongodb.py --dry-run --all
  python backend/migrate_mongodb.py --backup --all --verify
  python backend/migrate_mongodb.py --rollback --from-backup data/backups/<dir>
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from app.core.config import MONGODB_DB, PROJECT_DIR as CONFIG_PROJECT_DIR  # noqa: E402
from app.services.academic_migration import (  # noqa: E402
    ACADEMIC_COLLECTIONS,
    backup_database,
    migrate_academic_data,
    rollback_academic_migration,
    verify_academic_migration,
)
from app.services.mongo_client import get_mongo_database  # noqa: E402


def _default_backup_dir() -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    return CONFIG_PROJECT_DIR / "data" / "backups" / f"pre_migration_{stamp}"


def main() -> int:
    parser = argparse.ArgumentParser(description="AHUST MongoDB Unified Data Layer migration CLI")
    parser.add_argument("--backup", nargs="?", const="AUTO", help="Export current MongoDB collections before mutating.")
    parser.add_argument("--dry-run", action="store_true", help="Inspect migration diff without writing to MongoDB.")
    parser.add_argument("--academic", action="store_true", help="Migrate Academic Data JSON files into MongoDB.")
    parser.add_argument("--rag", action="store_true", help="Sync RAG document chunks and Vector Search Index in MongoDB.")
    parser.add_argument("--all", action="store_true", help="Run both Academic Data and RAG Vector Store migration.")
    parser.add_argument("--force-rag", action="store_true", help="Recompute embeddings for all RAG chunks.")
    parser.add_argument("--verify", action="store_true", help="Run post-migration verification checks.")
    parser.add_argument("--rollback", action="store_true", help="Rollback academic (and optionally RAG) collections.")
    parser.add_argument("--include-rag", action="store_true", help="Include rag_chunks when running --rollback.")
    parser.add_argument("--from-backup", type=Path, default=None, help="Backup directory for --rollback.")
    args = parser.parse_args()

    run_academic = args.academic or args.all or (not args.rag and not args.rollback and not args.verify and not args.backup)
    run_rag = args.rag or args.all or (not args.academic and not args.rollback and not args.verify and not args.backup)
    if args.academic and not args.rag and not args.all:
        run_rag = False
    if args.rag and not args.academic and not args.all:
        run_academic = False

    database = get_mongo_database()
    report: dict = {"database": MONGODB_DB}

    if args.backup is not None:
        backup_dir = _default_backup_dir() if args.backup == "AUTO" else Path(args.backup)
        manifest = backup_database(database, backup_dir)
        report["backup"] = {"path": str(backup_dir), **manifest}

    if args.rollback:
        report["rollback"] = rollback_academic_migration(
            database,
            backup_dir=args.from_backup,
            include_rag=args.include_rag,
        )
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0

    if run_academic:
        report["academic_migration"] = migrate_academic_data(database, dry_run=args.dry_run)

    if run_rag:
        from app.rag.vector_store import VectorStoreManager

        manager = VectorStoreManager(database=database)
        if args.dry_run:
            report["rag_migration"] = manager.plan_sync()
        else:
            report["rag_migration"] = manager.sync_documents(force=args.force_rag, ensure_index=True)

    if args.verify:
        verification: dict = {}
        if run_academic or args.verify:
            verification["academic"] = verify_academic_migration(database)
        if run_rag or (args.verify and not args.academic):
            from app.rag.vector_store import VectorStoreManager

            manager = VectorStoreManager(database=database)
            manager.ensure_vector_search_index(wait_ready=True, timeout_seconds=90)
            verification["rag"] = manager.verify_vector_search()
        report["verification"] = verification
        print(json.dumps(report, ensure_ascii=False, indent=2))
        academic_ok = verification.get("academic", {}).get("ok", True)
        rag_ok = verification.get("rag", {}).get("ok", True)
        return 0 if (academic_ok and rag_ok) else 1

    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
