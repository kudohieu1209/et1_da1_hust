"""CLI to backup, dry-run, migrate, verify, and rollback AHUST MongoDB data.

Nothing runs without an explicit mode; running with no arguments only prints help.

Usage examples:
  python backend/migrate_mongodb.py --backup
  python backend/migrate_mongodb.py --dry-run --all
  python backend/migrate_mongodb.py --backup --all --verify
  python backend/migrate_mongodb.py --verify
  python backend/migrate_mongodb.py --rollback --from-backup data/backups/<dir>

Safety rules:
  - Documents/chunks missing from the local source are never deleted unless
    --allow-prune is given; the whole run is refused before any write instead.
  - --dry-run and --verify only read MongoDB (--verify never creates indexes).
  - --rollback requires --from-backup, validates the whole backup before touching
    MongoDB, and first saves the current state to data/backups/pre_rollback_<time>/.

Exit codes: 0 ok, 1 verification failed, 2 usage error, 3 refused/invalid backup.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, Sequence

BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from app.core.config import MONGODB_DB, PROJECT_DIR as CONFIG_PROJECT_DIR  # noqa: E402
from app.services.academic_migration import (  # noqa: E402
    ACADEMIC_COLLECTIONS,
    RAG_COLLECTIONS,
    InvalidBackupError,
    UnsafeMigrationError,
    backup_database,
    load_backup_for_rollback,
    migrate_academic_data,
    rollback_academic_migration,
    verify_academic_migration,
)

EXIT_OK, EXIT_VERIFY_FAILED, EXIT_USAGE, EXIT_REFUSED = 0, 1, 2, 3


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def _backup_root() -> Path:
    return CONFIG_PROJECT_DIR / "data" / "backups"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="AHUST MongoDB Unified Data Layer migration CLI",
        epilog="Không có tham số thì chỉ in hướng dẫn này, không ghi gì vào MongoDB.",
    )
    parser.add_argument("--backup", nargs="?", const="AUTO", help="Export current MongoDB collections to data/backups/ first.")
    parser.add_argument("--dry-run", action="store_true", help="Only show the migration diff; never writes to MongoDB.")
    parser.add_argument("--academic", action="store_true", help="Migrate Academic Data JSON files into MongoDB.")
    parser.add_argument("--rag", action="store_true", help="Sync RAG document chunks and Vector Search Index in MongoDB.")
    parser.add_argument("--all", action="store_true", help="Run both Academic Data and RAG migration.")
    parser.add_argument("--force-rag", action="store_true", help="Re-embed every RAG chunk (overwrites in place, never empties first).")
    parser.add_argument("--allow-prune", action="store_true", help="Allow deleting MongoDB data that is missing from the local source.")
    parser.add_argument("--verify", action="store_true", help="Read-only checks: academic checksums and live $vectorSearch.")
    parser.add_argument("--rollback", action="store_true", help="Restore academic (and optionally RAG) collections from --from-backup.")
    parser.add_argument("--include-rag", action="store_true", help="Include rag_chunks when running --rollback.")
    parser.add_argument("--from-backup", type=Path, default=None, help="Backup directory for --rollback.")
    return parser


def _validate(parser: argparse.ArgumentParser, args: argparse.Namespace) -> None:
    migrating = args.academic or args.rag or args.all
    if not (migrating or args.verify or args.backup is not None or args.rollback):
        parser.print_help()
        raise SystemExit(EXIT_USAGE)
    if args.rollback:
        conflicts = [
            flag for flag, on in (
                ("--dry-run", args.dry_run), ("--academic", args.academic), ("--rag", args.rag),
                ("--all", args.all), ("--force-rag", args.force_rag), ("--allow-prune", args.allow_prune),
                ("--verify", args.verify),
            ) if on
        ]
        if conflicts:
            parser.error(f"--rollback không dùng chung với {', '.join(conflicts)}.")
        if args.from_backup is None:
            parser.error("--rollback bắt buộc có --from-backup <thư-mục-backup>.")
    else:
        if args.from_backup is not None or args.include_rag:
            parser.error("--from-backup và --include-rag chỉ dùng với --rollback.")
    if args.dry_run and not migrating:
        parser.error("--dry-run cần kèm --academic, --rag hoặc --all.")
    if args.force_rag and not (args.rag or args.all):
        parser.error("--force-rag cần kèm --rag hoặc --all.")
    if args.allow_prune and not migrating:
        parser.error("--allow-prune cần kèm --academic, --rag hoặc --all.")


def _wait_for_index(manager, timeout_seconds: int = 90) -> dict:
    """Poll the Vector Search index status without creating or changing anything."""
    status = manager.get_vector_index_status()
    deadline = time.monotonic() + timeout_seconds
    while status.get("status") in {"building", "created"} and time.monotonic() < deadline:
        time.sleep(2)
        status = manager.get_vector_index_status()
    return status


def _print(report: dict) -> None:
    print(json.dumps(report, ensure_ascii=False, indent=2, default=str))


def main(argv: Optional[Sequence[str]] = None, database=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    _validate(parser, args)

    run_academic = args.academic or args.all
    run_rag = args.rag or args.all

    if database is None:
        from app.services.mongo_client import get_mongo_database

        database = get_mongo_database()
    report: dict = {"database": getattr(database, "name", MONGODB_DB)}

    def rag_manager():
        from app.rag.vector_store import VectorStoreManager

        return VectorStoreManager(database=database)

    if args.rollback:
        targets = ACADEMIC_COLLECTIONS + (RAG_COLLECTIONS if args.include_rag else ())
        try:
            # Validate the backup first so a bad path never triggers a safety backup or a write.
            load_backup_for_rollback(args.from_backup, targets, database_name=getattr(database, "name", None))
        except InvalidBackupError as exc:
            report["error"] = f"Backup không hợp lệ, chưa thay đổi gì: {exc}"
            _print(report)
            return EXIT_REFUSED
        safety_dir = _backup_root() / f"pre_rollback_{_stamp()}"
        report["safety_backup"] = {"path": str(safety_dir), **backup_database(database, safety_dir, targets)}
        report["rollback"] = rollback_academic_migration(
            database, backup_dir=args.from_backup, include_rag=args.include_rag
        )
        _print(report)
        return EXIT_OK

    if args.backup is not None:
        backup_dir = _backup_root() / f"pre_migration_{_stamp()}" if args.backup == "AUTO" else Path(args.backup)
        report["backup"] = {"path": str(backup_dir), **backup_database(database, backup_dir)}

    if run_academic or run_rag:
        # Preflight: refuse the whole run before ANY write if either part would prune.
        rag_plan = rag_manager().plan_sync() if run_rag else None
        academic_plan = migrate_academic_data(database, dry_run=True) if run_academic else None
        if args.dry_run:
            if academic_plan is not None:
                report["academic_migration"] = academic_plan
            if rag_plan is not None:
                report["rag_migration"] = rag_plan
        else:
            needs_prune = []
            if academic_plan is not None and academic_plan["requires_allow_prune"]:
                needs_prune.append({
                    "academic": {
                        name: info["deleted"]
                        for name, info in academic_plan["collections"].items() if info["deleted"]
                    }
                })
            if rag_plan is not None and rag_plan["requires_allow_prune"]:
                needs_prune.append({"rag_files_missing_from_source": rag_plan["files_missing_from_source"]})
            if needs_prune and not args.allow_prune:
                report["error"] = (
                    "Từ chối migration, chưa ghi gì vào MongoDB: nguồn local thiếu dữ liệu đang có trong MongoDB. "
                    "Kiểm tra data/processed, data/raw, data/documents; nếu thật sự muốn xóa, thêm --allow-prune."
                )
                report["would_delete"] = needs_prune
                _print(report)
                return EXIT_REFUSED
            from app.rag.vector_store import UnsafeSyncError

            try:
                if run_academic:
                    report["academic_migration"] = migrate_academic_data(database, allow_prune=args.allow_prune)
                if run_rag:
                    report["rag_migration"] = rag_manager().sync_documents(
                        force=args.force_rag, ensure_index=True, allow_prune=args.allow_prune
                    )
            except (UnsafeMigrationError, UnsafeSyncError) as exc:
                report["error"] = str(exc)
                _print(report)
                return EXIT_REFUSED

    if args.verify:
        verify_academic = run_academic or not run_rag
        verify_rag = run_rag or not run_academic
        verification: dict = {}
        if verify_academic:
            verification["academic"] = verify_academic_migration(database)
        if verify_rag:
            manager = rag_manager()
            index_status = _wait_for_index(manager) if (run_rag and not args.dry_run) else None
            verification["rag"] = manager.verify_vector_search()
            if index_status is not None:
                verification["rag"]["index_status_after_wait"] = index_status
        report["verification"] = verification
        _print(report)
        academic_ok = verification.get("academic", {}).get("ok", True)
        rag_ok = verification.get("rag", {}).get("ok", True)
        return EXIT_OK if (academic_ok and rag_ok) else EXIT_VERIFY_FAILED

    _print(report)
    return EXIT_OK


if __name__ == "__main__":
    raise SystemExit(main())
