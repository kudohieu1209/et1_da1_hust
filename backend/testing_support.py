"""Synthetic profiles and isolated MongoDB fixtures for tests/evaluation only.

Never reads personal transcripts or connects to a real database.
"""
import gc
import json
import logging
import shutil
import sys
from pathlib import Path

logger = logging.getLogger(__name__)


def cleanup_vector_db_dir(path: Path) -> None:
    """Đóng Chroma rồi xóa thư mục chỉ mục tạm; Windows không xóa được file còn mở."""
    try:
        target = path.resolve()
        vs_mod = sys.modules.get("app.rag.vector_store")
        if vs_mod is not None:
            manager = getattr(vs_mod, "vector_store", None)
            if manager is not None and getattr(manager, "persist_dir", None):
                if Path(manager.persist_dir).resolve() == target:
                    client = getattr(manager, "client", None)
                    if client is not None and hasattr(client, "close"):
                        client.close()
                    manager.client = None
                    manager.collection = None
        shared = sys.modules.get("chromadb.api.client")
        if shared is not None and hasattr(shared, "SharedSystemClient"):
            cls = shared.SharedSystemClient
            for identifier in list(cls._identifier_to_system):
                try:
                    same = Path(identifier).resolve() == target
                except OSError:
                    same = identifier in (str(target), str(path))
                if same:
                    system = cls._identifier_to_system.pop(identifier, None)
                    cls._identifier_to_refcount.pop(identifier, None)
                    if system is not None:
                        system.stop()
    except Exception as exc:
        logger.warning("Không đóng được ChromaDB tạm %s: %r", path.name, exc)
    gc.collect()
    shutil.rmtree(path, ignore_errors=True)
    try:
        path.parent.rmdir()
    except OSError:
        pass  # Thư mục cha còn chỉ mục của tiến trình khác.


def sample_profiles():
    directory = Path(__file__).resolve().parent.parent / "data" / "processed" / "curricula"
    profiles = {}
    for key, student_id, version, name, warning in (
        ("20220001", "20220001", "2022", "Sinh viên demo K67", 0),
        ("20231890", "20231890", "2023", "Sinh viên demo K68", 0),
        ("20223123", "20223123", "2022", "Sinh viên demo học lực giỏi", 0),
        ("20224567", "20224567", "2022", "Sinh viên demo cảnh báo", 2),
        ("custom", "20228888", "2022", "Sinh viên demo nhập tay", 0),
    ):
        data = json.loads((directory / f"et1_{version}.json").read_text(encoding="utf-8"))
        transcript = [{"code": course["code"], "name": course["name"], "credits": course["credits"],
                       "letter_grade": "B", "numeric_grade": 3.0, "is_passed": True}
                      for course in data["courses"] if 0 < (course.get("suggested_semester") or 99) <= 6]
        profiles[key] = {
            "info": {"student_id": student_id, "student_name": name, "program_code": "ET1",
                     "curriculum_version": version, "class_name": "Điện tử - K67" if version == "2022" else "Điện tử - K68",
                     "warning_level": warning},
            "transcript": transcript, "passed_courses": transcript, "failed_courses": [],
            "total_courses_completed": len(transcript), "fixture_kind": "synthetic_not_a_real_transcript",
        }
    return profiles


def isolated_database(seed=False):
    import mongomock
    database = mongomock.MongoClient()["advisor_test"]
    if seed:
        for key, profile in sample_profiles().items():
            database["student_profiles"].insert_one({"_id": key, "student_id": profile["info"]["student_id"], "profile": profile})
    return database
