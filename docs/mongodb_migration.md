# Kiến trúc Data Layer thống nhất trên MongoDB (AHUST)

Tài liệu này mô tả thiết kế, schema, indexes, luồng RAG mới và quy trình migration/rollback sau khi hợp nhất toàn bộ Data Layer của AHUST về **MongoDB**.

---

## 1. So sánh kiến trúc Trước và Sau Refactor

### Trước refactor (3 kho dữ liệu tách rời)

```mermaid
flowchart LR
    API[FastAPI Backend] --> JSON[(JSON Files: data/processed/curricula, data/raw/*.json)]
    API --> MongoUser[(MongoDB: users, sessions, student_profiles, conversations, messages)]
    API --> Chroma[(ChromaDB Local SQLite/HNSW: data/vector_db)]
```

**Hạn chế trước đây:**
- Dữ liệu học vụ đọc trực tiếp từ nhiều tệp JSON phân tán (`CurriculumRepository`, `ProgramCatalog`, `CurriculumReferences`, `DataLoader`).
- ChromaDB lưu file cục bộ không an toàn khi nhiều tiến trình cùng mở, khó đồng bộ khi triển khai trên cloud/nhiều worker.

### Sau refactor (MongoDB là kho dữ liệu vận hành duy nhất)

```mermaid
flowchart LR
    Source[Git Source Layer: data/processed, data/raw, data/documents] -->|migrate_mongodb.py| Mongo

    subgraph Mongo ["MongoDB Unified Database (hust_course_advisor)"]
        Acad[(Academic Data: academic_curricula, academic_courses, academic_auxiliary_courses, academic_programs, academic_curriculum_references, migration_metadata)]
        User[(User Data: users, sessions, student_profiles, conversations, messages, counters, student_memory)]
        Vec[(Vector Data: rag_chunks + Atlas Vector Search Index)]
    end

    API[FastAPI Backend] --> Acad
    API --> User
    API --> Vec
```

---

## 2. Cấu trúc MongoDB Collections & Indexes

### Nhóm 1: Academic Data (tách biệt hoàn toàn với User Data)

| Collection | `_id` | Nội dung | Indexes & Ràng buộc |
|---|---|---|---|
| `academic_curricula` | `{program_code}::{version}` | Thông tin CTĐT, `graduation_paths`, `groups`, `non_credit_group_ids`, `entry_years`, `approval`, `content_sha256` | `uniq_program_version` (`program_code`, `curriculum_version`, unique); `uniq_program_entry_year` (`program_code`, `entry_years`, unique); `idx_program_id_version` |
| `academic_courses` | `{program_code}::{version}::{code}` | Học phần theo từng phiên bản CTĐT, tín chỉ, `order` gốc, `registration_condition` (cây DNF AND/OR) | `uniq_curriculum_course` (`curriculum_id`, `code`, unique); `idx_curriculum_order` (`curriculum_id`, `order`); `idx_course_code` (`code`) |
| `academic_auxiliary_courses` | `{code}` | 446 học phần phụ từ CTT (`ctt_et_conditions.json`) dùng cho tra cứu môn ngoài khung | `uniq_aux_code` (`code`, unique) |
| `academic_programs` | `{admission_code}` | 68 ngành tuyển sinh đại học + nguồn phát hiện (`curriculum_source_record`) + candidates | `uniq_admission_code` (`admission_code`, unique); `idx_program_order` (`order`) |
| `academic_curriculum_references` | `{reference_id}` | 109 bản trích xuất CTĐT công khai và bản đã rà soát dùng cho chế độ tra cứu toàn trường | `idx_ref_program_code` (`program_code`) |
| `migration_metadata` | `academic_data_v1` | Checksum, số lượng từng collection, `catalog_source`, thời điểm migration | `_id` |

### Nhóm 2: User Data (được bảo vệ, không bị ghi đè bởi migration/rollback học vụ)

- `users` (`_id = student_id`): mật khẩu băm `scrypt`, `is_admin`, `is_demo`, `failed_attempts`, `locked_until`.
- `sessions` (`_id = sha256(token)`): index `(student_id)` và TTL index `expires_at` (`expireAfterSeconds=0`).
- `student_profiles` (`_id = profile_key`): index `(student_id)`.
- `conversations` (`_id = uuid4`), `messages` (`_id`, unique `id`), `counters` (`_id = "messages"`).
- `student_memory` (`_id = student_id`): tùy chọn định hướng cá nhân (mặc định tắt).

### Nhóm 3: Vector Data (`rag_chunks`)

- Collection `rag_chunks` (`_id = "{file_name}_chunk_{chunk_index}"`):
  - `text`: nội dung chunk đã kèm ngữ cảnh Điều/Mục/Khoản.
  - `embedding`: mảng 384 float (`all-MiniLM-L6-v2`, chuẩn hóa L2).
  - `embedding_model`, `embedding_dimensions`, `file_name`, `file_hash`, `document_type`, `education_level`, `chunk_index`, `metadata` (15 trường nguồn/trang/điều khoản/hiệu lực), `updated_at`.
- Standard B-tree indexes: `idx_rag_file_name`, `idx_rag_doc_type`, `idx_rag_file_chunk` (`file_name`, `chunk_index`).
- Vector Search Index (`rag_chunks_vector_index`):

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 384,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "document_type"
    },
    {
      "type": "filter",
      "path": "education_level"
    },
    {
      "type": "filter",
      "path": "file_name"
    }
  ]
}
```

> **Lưu ý tạo Index trên Atlas M0:** `VectorStoreManager.ensure_vector_search_index()` tự động gọi `create_search_index(SearchIndexModel(..., type="vectorSearch"))`. Nếu cụm Atlas M0 cũ từ chối tạo qua driver, quản trị viên tạo index tên `rag_chunks_vector_index` trên collection `rag_chunks` bằng đoạn JSON trên trong **Atlas UI → Search Indexes → JSON Editor**.

---

## 3. Luồng xử lý RAG mới (Không phụ thuộc ChromaDB)

```mermaid
sequenceDiagram
    participant U as Sinh viên / ChatbotService
    participant R as RAGEngine
    participant V as VectorStoreManager
    participant E as LocalMiniLMEmbedder (ONNX)
    participant M as MongoDB (rag_chunks + $vectorSearch)
    participant G as GeminiService

    U->>R: query(question, k=4)
    R->>V: similarity_search(question, k=4)
    V->>V: Chuẩn hóa truy vấn & xác định education_level + preferred_document_types
    V->>M: Tải projection {_id, text, metadata} (có cache trong bộ nhớ)
    V->>V: Tính điểm từ khóa BM25+ (unigram + bigram tiếng Việt)
    V->>E: embed_query(search_query) -> vector 384 chiều
    V->>M: aggregate([$vectorSearch, $project vectorSearchScore])
    V->>V: Hybrid Fusion + Boost loại văn bản/tiêu đề + Tái tạo nguyên khoản (<= 4000 chars)
    V-->>R: Top k chunks kèm page..page_end & source_url
    R->>G: generate_response(question, chunks, history)
    G-->>R: Câu trả lời có trích dẫn (hoặc trích xuất cục bộ nếu không có Gemini key)
```

---

## 4. Quy trình Sao lưu, Migration, Kiểm tra & Rollback

1. **Sao lưu trước khi migration:**
   ```bash
   backend/.venv/bin/python backend/migrate_mongodb.py --backup
   ```
   Tệp sao lưu được lưu vào `data/backups/pre_migration_<timestamp>/` (đã nằm trong `.gitignore`).

2. **Kiểm tra thử (Dry-run, không ghi DB):**
   ```bash
   backend/.venv/bin/python backend/migrate_mongodb.py --dry-run --all
   ```

3. **Chạy migration idempotent & xác minh:**
   ```bash
   backend/.venv/bin/python backend/migrate_mongodb.py --backup --all --verify
   ```

4. **Rollback dữ liệu học vụ (an toàn, không bao giờ xóa/ghi đè User Data):**
   ```bash
   backend/.venv/bin/python backend/migrate_mongodb.py --rollback --from-backup data/backups/<thư-mục-backup>
   ```

### Các chốt an toàn

- Chạy không tham số chỉ in hướng dẫn, không ghi gì.
- Backend khởi động chỉ đọc trạng thái `rag_chunks`, không đồng bộ hay xóa.
  Đồng bộ tài liệu bằng `--rag` hoặc `POST /api/rag/sync` (admin).
- Dữ liệu có trong MongoDB nhưng không còn trong nguồn local (`data/processed`, `data/raw`,
  `data/documents`) chỉ bị xóa khi có `--allow-prune` (API: `allow_prune=true`).
  Thiếu cờ này, cả lần chạy bị từ chối trước khi ghi (mã thoát 3). Xem trước bằng `--dry-run`.
  Riêng RAG: chunk thừa của một file vẫn còn trong nguồn (file ngắn đi) được dọn bình thường.
- `--force-rag` tính lại embedding và ghi đè tại chỗ, không xóa trước; lỗi giữa chừng không làm mất dữ liệu cũ.
- `--dry-run` và `--verify` chỉ đọc; `--verify` không tạo Vector Search index.
- `--rollback` bắt buộc có `--from-backup`, không dùng chung với `--dry-run` hay cờ migration.
  Toàn bộ backup được kiểm tra theo `manifest.json` (đủ file, đúng số document, đúng database)
  trước khi đụng MongoDB, và trạng thái hiện tại được lưu vào `data/backups/pre_rollback_<thời-gian>/` trước khi thay.
- Mã thoát: 0 thành công, 1 kiểm tra thất bại, 2 sai tham số, 3 bị từ chối hoặc backup không hợp lệ.

---

## 5. Lưu ý môi trường Local vs MongoDB Atlas

- **MongoDB Atlas M0/M10+:** Hỗ trợ đầy đủ `$vectorSearch` và chạy được kiểm thử tích hợp thật (`RUN_LIVE_MONGO_TESTS=1`).
- **MongoDB Community local (`mongod` thường):** Không có tiến trình `mongot` nên `$vectorSearch` không khả dụng. Hệ thống sẽ báo rõ `vector_search_status: "unsupported"` trong `/api/rag/status` và `verify_vector_search()`. Nếu chạy local muốn có `$vectorSearch`, sử dụng **MongoDB Atlas Local** (`atlas deployments setup --type local`).
