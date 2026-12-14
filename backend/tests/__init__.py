"""Cô lập kiểm thử khỏi dữ liệu của backend dev đang chạy.

Chạy trước mọi module test (cả ``discover -t`` lẫn ``python -m unittest
tests.test_x``), trước khi ``app.core.config`` được import:

- Mặc định không bao giờ ghi vào MongoDB Atlas thật; phía Mongo dùng mongomock.
- Chỉ khi đặt ``RUN_LIVE_MONGO_TESTS=1`` thì bộ test tích hợp thật mới kết nối
  tới MongoDB Atlas đã cấu hình.
"""
import os
import warnings
from unittest import mock

# Không gọi LLM thật khi kiểm thử: tất định và không tốn quota Gemini.
os.environ["GEMINI_API_KEY"] = ""
os.environ["GOOGLE_API_KEY"] = ""

warnings.filterwarnings(
    "ignore",
    message=r"datetime\.datetime\.utcnow\(\) is deprecated.*",
    category=DeprecationWarning,
    module=r"mongomock\.helpers",
)

if os.getenv("RUN_LIVE_MONGO_TESTS") != "1":
    os.environ["MONGODB_URI"] = ""
    # Every application repository uses the same isolated MongoDB fixture.
    from testing_support import isolated_database

    TEST_DATABASE = isolated_database(seed=True, seed_academic=True)
    _database_patch = mock.patch("app.services.mongo_client.get_mongo_database", return_value=TEST_DATABASE)
    _database_patch.start()
