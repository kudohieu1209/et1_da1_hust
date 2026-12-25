# cài đặt hệ thống (đường dẫn dữ liệu, địa chỉ MongoDB, tên model Gemini và MiniLM) 

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
PROJECT_DIR = BASE_DIR.parent

# Tải biến môi trường từ file .env ở backend hoặc project root
load_dotenv(BASE_DIR / ".env")
load_dotenv(PROJECT_DIR / ".env")

DATA_DIR = PROJECT_DIR / "data" / "processed"
CURRICULA_DIR = DATA_DIR / "curricula"
DOCUMENTS_DIR = PROJECT_DIR / "data" / "documents"
# MongoDB là kho dữ liệu thống nhất cho Academic Data, User Data và RAG Vector Search.
MONGODB_URI = os.getenv("MONGODB_URI", "").strip()
MONGODB_DB = os.getenv("MONGODB_DB", "hust_course_advisor").strip() or "hust_course_advisor"
MONGODB_VECTOR_INDEX = os.getenv("MONGODB_VECTOR_INDEX", "rag_chunks_vector_index").strip() or "rag_chunks_vector_index"

EMBEDDING_MODEL_NAME = "all-MiniLM-L6-v2"
EMBEDDING_DIMENSIONS = 384
EMBEDDING_MODEL_DIR = os.getenv("EMBEDDING_MODEL_DIR", "").strip()

# Cookie phiên đăng nhập (HttpOnly, SameSite=Lax). Đặt COOKIE_SECURE=true khi
# chạy sau HTTPS để cookie không bao giờ đi qua HTTP thường.
SESSION_COOKIE_NAME = "hust_session"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").strip().lower() in {"1", "true", "yes"}

# Các đường dẫn dữ liệu nguồn (chỉ dùng cho migration, kiểm chứng và đồng bộ vào MongoDB)
RAW_CONDITIONS_FILE = PROJECT_DIR / "data" / "raw" / "ctt_et_conditions.json"
PROGRAM_CATALOG_FILE = PROJECT_DIR / "data" / "raw" / "hust_undergraduate_programs.json"
PROGRAM_SOURCES_FILE = PROJECT_DIR / "data" / "raw" / "hust_program_curriculum_sources.json"
PROGRAM_CANDIDATES_FILE = PROJECT_DIR / "data" / "raw" / "hust_curriculum_candidates.json"
CURRICULUM_REFERENCES_DIR = PROJECT_DIR / "data" / "raw" / "official_curricula"
REVIEWED_CURRICULA_DIR = PROJECT_DIR / "data" / "raw" / "reviewed_curricula"

API_HOST = os.getenv("API_HOST", "0.0.0.0")
API_PORT = int(os.getenv("API_PORT", 8000))

# Cấu hình Gemini LLM
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GEMINI_FALLBACK_MODEL = os.getenv("GEMINI_FALLBACK_MODEL", "")
# Giới hạn thời gian mỗi lần gọi Gemini để request chat không treo vô hạn.
GEMINI_TIMEOUT_SECONDS = float(os.getenv("GEMINI_TIMEOUT_SECONDS", "45"))
# Danh sách origin của frontend, phân tách bằng dấu phẩy. Không dùng "*" vì
# CORSMiddleware bật allow_credentials.
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://localhost:5173,http://localhost:5174,http://127.0.0.1:3000,http://127.0.0.1:5173,http://127.0.0.1:5174",
    ).split(",")
    if origin.strip()
]
