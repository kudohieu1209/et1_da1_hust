# AHUST — Trợ lý Tư vấn Học tập & Rà soát Tiến độ HUST

> **Đồ án 1:** Hệ thống Chatbot và Dashboard tư vấn học tập, chọn môn và rà soát tiến độ cho sinh viên HUST.  

---

## 📌 Giới thiệu đề tài

Hệ thống **AHUST** là một giải pháp ứng dụng trí tuệ nhân tạo lai nhằm giải quyết bài toán tư vấn học tập, lựa chọn môn học và rà soát tiến độ tốt nghiệp cho sinh viên Bách Khoa trên nền tảng lưu trữ thống nhất **MongoDB**:
1. **RAG Pipeline (MongoDB Vector Search + BM25+):** Kết hợp mô hình Gemini LLM với kho tri thức `rag_chunks` trong MongoDB (embedding cục bộ `all-MiniLM-L6-v2` 384 chiều + chỉ mục `$vectorSearch` + chấm điểm từ khóa BM25+ và tái tạo nguyên khoản điều luật) để giải đáp quy chế đào tạo có trích dẫn nguồn, số trang và điều khoản.
2. **Deterministic Rule Engine:** Truy xuất dữ liệu CTĐT có phiên bản (`academic_curricula`, `academic_courses`) từ MongoDB và áp dụng bộ quy tắc HUST để kiểm tra điều kiện học phần, rà soát tín chỉ (Degree Audit) và gợi ý chọn môn.
3. **Full-stack Interactive Dashboard:** Giao diện React tập trung vào chat tự nhiên, tiến độ học tập và tra cứu CTĐT toàn trường.

---

## 🏛️ Kiến trúc hệ thống (Sau refactor Data Layer)

### 1. Kiến trúc tổng thể

```mermaid
graph TD
    User([Sinh viên HUST]) <--> UI[Frontend: React 19 + Vite Dashboard]
    UI <--> API[FastAPI Gateway RESTful API]

    subgraph Backend_Core ["Backend (FastAPI)"]
        API <--> Auth[Auth & Session Middleware]
        API <--> Router[ChatbotService: Intent Classifier & Course Extractor]

        Router -->|Câu hỏi quy chế / CTĐT| RAG[RAGEngine + Gemini / Local Fallback]
        Router -->|Kiểm tra điều kiện học phần| Rule[RuleEngine]
        Router -->|Rà soát tốt nghiệp / Tín chỉ| Audit[StudentService]
        Router -->|Gợi ý môn kỳ tới| Rec[CourseRecommender]
        API -->|Mô phỏng ảnh hưởng trượt môn| Graph[CourseGraphEngine]

        RAG --> Embed[LocalMiniLMEmbedder: all-MiniLM-L6-v2 384d]
        RAG --> Gemini[Google Gemini 2.5 Flash]
        Rule & Audit & Rec & Graph --> DL[DataLoader + CurriculumRepository + ProgramCatalog]
    end

    subgraph MongoDB_Unified ["MongoDB Unified Data Layer"]
        Academic[(Academic Data: academic_curricula, academic_courses, academic_programs, academic_auxiliary_courses, academic_curriculum_references)]
        Users[(User Data: users, sessions, student_profiles, conversations, messages, counters, student_memory)]
        Vector[(Vector Data: rag_chunks + Atlas $vectorSearch Index)]
    end

    DL --> Academic
    Auth & Audit --> Users
    RAG --> Vector
```

### 2. Kiến trúc Data Layer

```mermaid
flowchart LR
    subgraph Source_Git ["Source Layer (Git-tracked, tái tạo & kiểm chứng)"]
        JSON[data/processed/curricula/*.json & data/raw/*.json]
        MD[data/documents/*_verified.md]
    end

    JSON -->|backend/migrate_mongodb.py --academic| AcademicCol[(MongoDB Academic Collections)]
    MD -->|VectorStoreManager.sync_documents| VectorCol[(MongoDB rag_chunks + $vectorSearch)]

    subgraph Runtime_App ["Runtime Application"]
        Services[CurriculumRepository / DataLoader / ProgramCatalog / CurriculumReferences]
        RAGStore[VectorStoreManager + BM25+]
        UserRepo[AuthStore / ProfileRepo / ConversationService / StudentMemory]
    end

    AcademicCol --> Services
    VectorCol --> RAGStore
    UserCol[(MongoDB User Collections)] <--> UserRepo
```

### 3. Luồng RAG Pipeline

```mermaid
flowchart TD
    Q[Câu hỏi sinh viên] --> Norm[Chuẩn hóa phạm vi học vụ & từ khóa]
    Norm --> EmbedQ[LocalMiniLMEmbedder: vector 384 chiều]
    Norm --> BM25[BM25+ trên corpus rag_chunks]
    EmbedQ -->|Aggregation $vectorSearch cosine| VS[Semantic Ranks]
    BM25 --> Fuse[Hybrid Fusion: BM25_norm + 0.10/rank * TypeBoost * HeadingBoost]
    VS --> Fuse
    Fuse --> Expand[Tái tạo nguyên khoản điều khoản <= 4000 ký tự + page..page_end]
    Expand --> Gen{GEMINI_API_KEY?}
    Gen -->|Có| LLM[Gemini 2.5 Flash + tag NGUON]
    Gen -->|Không / Lỗi| Local[Trích xuất cục bộ có dẫn nguồn & số trang]
```

---

## ✨ Chức năng chính

- **Tài khoản riêng cho từng sinh viên:** đăng ký và đăng nhập bằng MSSV + mật khẩu (`scrypt` + cookie phiên `HttpOnly`), mỗi người chỉ thấy hồ sơ, bảng điểm và hội thoại của mình.
- **Nhập bảng điểm từ CTT:** dán bảng điểm vào hệ thống; học phần ngoài danh mục phải xác nhận số tín chỉ trước khi lưu. Có thể khai báo thêm mức cảnh báo học tập và trạng thái Ngoại ngữ/GDTC/GDQP.
- **Rà soát tiến độ và điều kiện học phần:** tính theo đúng phiên bản CTĐT của khóa lưu trong MongoDB (ET1–2022: 126 TC, ET1–2023: 132 TC).
- **Hỏi đáp quy chế có trích dẫn nguồn** từ 6 tài liệu đã kiểm chứng (2 bản CTĐT ET1–2022/2023 và 4 văn bản chính thức): Quy chế đào tạo (QĐ 5445/QĐ-ĐHBK), kế hoạch năm học 2026–2027 và chuẩn ngoại ngữ K70/K71.
- **Hội thoại nhiều lượt:** hiểu “môn đó cần gì?”, “nếu trượt thì sao?” dựa trên các tin nhắn trước; lịch sử có thể ghim, lưu trữ, xóa.
- **Ghi nhớ học tập** (mặc định tắt): sinh viên tự đặt định hướng, số tín chỉ mong muốn và mục tiêu CPA để chatbot gợi ý môn phù hợp.

## 📚 Dữ liệu & Migration

- **Tra cứu toàn bộ 68 ngành đại học**: xem các tài liệu đã thu thập, học phần, tín chỉ, phiên bản và nguồn chính thức tại mục **CTĐT toàn trường** (`academic_programs`, `academic_curriculum_references`).
- **18 phiên bản CTĐT dùng cho rà soát tiến độ** (`academic_curricula`, `academic_courses`): ET1–2022/2023, BF1–2022, BF-E19–2023/2025, BF2–2025, ED2–2024, EE1–2023, EE2–2023, ET2–2023, EV1–2025, EV2–2022/2025, FL2–2022, FL3–2025, ME1–2025, MS1–2023 và TE-EP–2023.
- File JSON/Markdown/PDF trong `data/` được giữ lại để kiểm chứng, quản lý phiên bản trên Git và chạy migration sang MongoDB. Khi vận hành, ứng dụng đọc dữ liệu học vụ và vector RAG trực tiếp từ MongoDB.
- Xem chi tiết kiến trúc collections, indexes, sao lưu và rollback tại [`docs/mongodb_migration.md`](docs/mongodb_migration.md) và [`data/README.md`](data/README.md).

---

## 🚀 Cấu trúc thư mục

```text
.
├── backend/                   # FastAPI Backend Service
│   ├── app/
│   │   ├── api/               # Các RESTful API Routers (auth, chat, conversations, courses, programs, rag, student)
│   │   ├── auth/              # scrypt passwords, sessions, sliding-window rate limiter, dependencies
│   │   ├── core/              # Quy chế HUST (hust_rules.py), Cấu hình (config.py)
│   │   ├── engine/            # RuleEngine, CourseRecommender, CourseGraphEngine
│   │   ├── models/            # Pydantic schemas
│   │   ├── rag/               # RAGEngine, DocumentLoader, LocalMiniLMEmbedder (ONNX), BM25+, MongoDB VectorStore, GeminiService
│   │   └── services/          # AcademicMigration, ChatbotService, CurriculumRepository, DataLoader, ProgramCatalog, StudentService, ...
│   ├── tests/                 # Kiểm thử backend & kiểm thử tích hợp MongoDB Vector Search
│   ├── migrate_mongodb.py     # CLI sao lưu, kiểm tra thử, migration & rollback MongoDB
│   ├── requirements.txt       # Python dependencies (không còn chromadb)
│   └── run.py                 # Script khởi động Backend server
├── data/                      # Dữ liệu nguồn phục vụ kiểm chứng & migration
│   ├── documents/             # Văn bản quy chế, quy định và CTĐT đã kiểm chứng (Markdown)
│   ├── processed/             # CTĐT JSON có phiên bản (nguồn migration vào MongoDB)
│   ├── raw/                   # Bản chụp nguồn gốc (PDF, HTML, JSON)
│   ├── reports/               # Báo cáo phạm vi dữ liệu và kiểm tra xung đột CTĐT
│   ├── reviewed/              # Bằng chứng đối chiếu thủ công các phiên bản CTĐT
│   ├── schemas/               # JSON Schema kiểm chuẩn dữ liệu CTĐT
│   ├── scripts/               # Scripts crawl, chuẩn hóa và kiểm tra dữ liệu
│   └── tests/                 # Kiểm thử pipeline dữ liệu
├── docs/
│   └── mongodb_migration.md   # Kiến trúc Data Layer, schema collections, Vector Index & runbook migration
├── frontend/                  # Ứng dụng Web React (Vite)
│   └── src/
│       ├── components/        # ChatTab, AuditTab, ProgramsTab, Modals, auth/, account/
│       └── App.jsx            # Giao diện chính điều hướng Tabs
└── scripts/                   # Cài đặt và chạy toàn bộ kiểm thử
```

---

## 🛠️ Hướng dẫn cài đặt và chạy thử

**Yêu cầu:** Python 3.12 trở lên, Node.js 22.12 trở lên và **MongoDB Atlas** (M0/M10+) hoặc **MongoDB Atlas Local** hỗ trợ `$vectorSearch`. Gemini API key là tùy chọn: không có key, hệ thống vẫn trả lời bằng chế độ trích xuất cục bộ có dẫn nguồn.

### 1. Cài đặt

Windows PowerShell, tại thư mục gốc sau khi clone:

```powershell
python -m venv backend/.venv-win
& backend/.venv-win/Scripts/python.exe -m pip install -r backend/requirements.txt -r backend/requirements-dev.txt
npm --prefix frontend ci
Copy-Item backend/.env.example backend/.env
```

Linux/macOS hoặc Git Bash:

```bash
./scripts/setup.sh
cp backend/.env.example backend/.env
```

### 2. Cấu hình MongoDB & Nạp dữ liệu lần đầu (Migration)

1. Tạo cluster miễn phí **MongoDB Atlas M0** (hoặc MongoDB Atlas Local), tạo database user riêng cho ứng dụng và chỉ thêm IP máy của bạn vào *Network Access*.
2. Điền `MONGODB_URI`, `MONGODB_DB` (mặc định `hust_course_advisor`), `MONGODB_VECTOR_INDEX` (mặc định `rag_chunks_vector_index`) vào `backend/.env`. Nếu có Gemini API key, điền thêm `GEMINI_API_KEY`.
3. Chạy migration để nạp Academic Data và RAG Vector Index vào MongoDB (có sao lưu tự động và xác minh):

```bash
# Linux/macOS
backend/.venv/bin/python backend/migrate_mongodb.py --backup --all --verify

# Windows PowerShell
& backend/.venv-win/Scripts/python.exe backend/migrate_mongodb.py --backup --all --verify
```

> **Lưu ý Atlas M0:** Nếu cluster M0 cũ không cho phép driver tạo Search Index tự động, tạo index `rag_chunks_vector_index` trên collection `rag_chunks` qua **Atlas UI → Search Indexes → JSON Editor** theo định nghĩa trong [`docs/mongodb_migration.md`](docs/mongodb_migration.md).

Thiếu `MONGODB_URI`, không kết nối được hoặc MongoDB chưa có dữ liệu CTĐT thì backend sẽ dừng khởi động và báo hướng dẫn cụ thể.

### 3. Khởi động Backend (FastAPI)

```powershell
cd backend
& ./.venv-win/Scripts/python.exe run.py   # Windows
```

```bash
cd backend
./.venv/bin/python run.py                 # Linux/macOS
```

* Backend chạy tại `http://localhost:8000`, tài liệu API (Swagger) tại `http://localhost:8000/docs`.

### 4. Khởi động Frontend (React + Vite)

```bash
cd frontend
npm run dev
```

* Giao diện web chạy tại `http://localhost:5173`. Vite tự chuyển tiếp `/api` tới backend cổng 8000, không cần cấu hình thêm.

### 5. Chạy kiểm thử

Kiểm thử ngoại tuyến (dùng `mongomock` đã nạp dữ liệu học vụ giả lập, không kết nối Atlas thật hay gọi Gemini):

```bash
./scripts/test_all.sh      # PowerShell: & ./scripts/test_all.ps1
```

Kiểm thử tích hợp thật với MongoDB Atlas Vector Search (`$vectorSearch` thực tế trên `MONGODB_URI` trong `backend/.env`):

```bash
RUN_LIVE_MONGO_TESTS=1 backend/.venv/bin/python -m unittest backend/tests/test_mongodb_vector_integration.py -v
```

---

## 🎯 Một số tình huống sử dụng

| Tình huống | Ví dụ câu hỏi của sinh viên | Cách hệ thống xử lý |
|---|---|---|
| Hỏi bằng tên viết tắt | “Kỳ tới em muốn học vxl và dts thì cần những môn gì trước?” | Nhận ra `ET3300` (Kỹ thuật vi xử lý) và `ET3220` (Điện tử số), tra điều kiện học trước trong `academic_courses`. |
| Kiểm tra điều kiện học phần | “Điều kiện học môn Hệ điều hành là gì?” | Rule Engine liệt kê các phương án điều kiện và đối chiếu với bảng điểm của sinh viên. |
| Tra cứu quy chế | “Đang bị cảnh báo học tập mức 1 được đăng ký tối đa bao nhiêu tín chỉ?” | Truy xuất điều khoản từ MongoDB `rag_chunks` (`$vectorSearch` + BM25+) và trả lời kèm nguồn, số trang. |
| Gợi ý môn kỳ tới | “Gợi ý môn học kỳ tới cho em” | Recommender lấy các môn còn thiếu theo CTĐT trong MongoDB và chỉ đề xuất môn đã đủ điều kiện đăng ký. |
| Rà soát tiến độ tốt nghiệp | Mở tab Tiến độ | Tính theo đúng phiên bản CTĐT của khóa (ET1–2022: 126 TC, ET1–2023: 132 TC); Ngoại ngữ, GDTC, GDQP theo dõi riêng. |
| Hội thoại nhiều lượt | “Môn đó cần gì?”, “Nếu trượt thì sao?” | Hiểu ngữ cảnh từ các tin nhắn trước; lịch sử được lưu theo tài khoản trong MongoDB. |
