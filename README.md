# AHUST — Trợ lý Tư vấn Học tập & Rà soát Tiến độ HUST

> **Đồ án 1:** Hệ thống Chatbot và Dashboard tư vấn học tập, chọn môn và rà soát tiến độ cho sinh viên HUST.  

---

## 📌 Giới thiệu đề tài

Hệ thống **AHUST** là một giải pháp ứng dụng trí tuệ nhân tạo lai nhằm giải quyết bài toán tư vấn học tập, lựa chọn môn học và rà soát tiến độ tốt nghiệp cho sinh viên Bách Khoa:
1. **RAG Pipeline:** Kết hợp mô hình Gemini LLM với cơ sở dữ liệu vector ChromaDB để giải đáp quy chế đào tạo liên quan tới đăng ký học phần, chuẩn ngoại ngữ và thông tin CTĐT chính xác có kèm trích dẫn nguồn.
2. **Deterministic Rule Engine:** Sử dụng dữ liệu CTĐT và bộ quy tắc HUST để kiểm tra điều kiện học phần, rà soát tín chỉ (Degree Audit) theo từng hồ sơ sinh viên và hỗ trợ chọn môn.
3. **Full-stack Interactive Dashboard:** Giao diện React tập trung vào chat tự nhiên, tiến độ học tập và gợi ý chọn môn theo các Module của chương trình đào tạo đang được hỗ trợ.

---

## 🏛️ Kiến trúc hệ thống

```mermaid
graph TD
    User([Sinh viên HUST]) <--> UI[Frontend: React 19 + CSS Dashboard]
    UI <--> API[FastAPI Gateway RESTful API]
    
    subgraph Backend_Core ["Hệ thống Xử lý Trung tâm (Backend)"]
        API <--> Router[Intent Classifier & Course Entity Extractor]
        
        Router -->|Câu hỏi quy chế / CTĐT| RAG[RAG Pipeline]
        Router -->|Kiểm tra điều kiện học phần| Rule[HUST Rule Engine]
        Router -->|Rà soát tốt nghiệp / Tín chỉ| Rule
        Router -->|Gợi ý môn kỳ tới theo chuyên ngành| Rec[Course Recommender]
        
        RAG <--> Chroma[(ChromaDB Vector Store)]
        RAG <--> Gemini[Google Gemini LLM / Flash]
        
        Rule <--> CurriculumDB[(Dữ liệu CTĐT & điều kiện)]
        Rule <--> StudentData[("Hồ sơ sinh viên: Điểm, CPA, Cảnh cáo")]
        Rec <--> CurriculumDB
        API <--> ChatDB[("MongoDB: users, sessions, profiles, conversations, memory")]
    end
```

## ✨ Chức năng chính

- **Tài khoản riêng cho từng sinh viên:** đăng ký và đăng nhập bằng MSSV + mật khẩu, mỗi người chỉ thấy hồ sơ, bảng điểm và hội thoại của mình.
- **Nhập bảng điểm từ CTT:** dán bảng điểm vào hệ thống; học phần ngoài danh mục phải xác nhận số tín chỉ trước khi lưu. Có thể khai báo thêm mức cảnh báo học tập và trạng thái Ngoại ngữ/GDTC/GDQP.
- **Rà soát tiến độ và điều kiện học phần:** tính theo đúng phiên bản CTĐT của khóa (ET1–2022: 126 TC, ET1–2023: 132 TC).
- **Hỏi đáp quy chế có trích dẫn nguồn** từ 6 tài liệu đã kiểm chứng (2 bản CTĐT ET1–2022/2023 và 4 văn bản chính thức): Quy chế đào tạo (QĐ 5445/QĐ-ĐHBK), kế hoạch năm học 2026–2027 và chuẩn ngoại ngữ K70/K71.
- **Hội thoại nhiều lượt:** hiểu “môn đó cần gì?”, “nếu trượt thì sao?” dựa trên các tin nhắn trước; lịch sử có thể ghim, lưu trữ, xóa.
- **Ghi nhớ học tập** (mặc định tắt): sinh viên tự đặt định hướng, số tín chỉ mong muốn và mục tiêu CPA để chatbot gợi ý môn phù hợp.

## 📚 Dữ liệu

- **Tra cứu toàn bộ 68 ngành đại học**: xem các tài liệu đã thu thập, học phần, tín chỉ, phiên bản và nguồn chính thức tại mục **CTĐT toàn trường**. Những tài liệu chỉ có phần điều chỉnh hoặc chưa xác định khóa vẫn được đưa vào tra cứu với phạm vi ghi rõ.
- **18 phiên bản CTĐT dùng cho rà soát tiến độ**: ET1–2022/2023, BF1–2022, BF-E19–2023/2025, BF2–2025, ED2–2024, EE1–2023, EE2–2023, ET2–2023, EV1–2025, EV2–2022/2025, FL2–2022, FL3–2025, ME1–2025, MS1–2023 và TE-EP–2023. Khóa áp dụng được kiểm tra theo từng hồ sơ.
- ET1 đã được đối chiếu thủ công; 10 bản qua kiểm tra tự động và 6 bản được giải quyết theo bằng chứng nguồn, gồm công thức tín chỉ, các tổ hợp Module và mã môn mới. Tín chỉ lấy từ CTĐT đúng phiên bản; môn chưa có điều kiện trong snapshot CTT không được kết luận đủ điều kiện đăng ký. Xem [phạm vi dữ liệu hiện tại](data/reports/curriculum_candidates_review.md) và [bằng chứng xử lý](data/reviewed/curriculum_resolutions.json).
- Dữ liệu tổng hợp từ nhiều nguồn nên có thể còn sai sót; khi cần quyết định chính thức, sinh viên nên đối chiếu với văn bản gốc của trường.
- Repo không chứa bảng điểm hay thông tin cá nhân thật. Cách thu thập, chuẩn hóa và sinh lại dữ liệu: xem [`data/README.md`](data/README.md).

---

## 🚀 Cấu trúc thư mục

```text
.
├── backend/                   # FastAPI Backend Service
│   ├── app/
│   │   ├── api/               # Các RESTful API Routers (chat, conversations, courses, programs, student, rag, auth)
│   │   ├── core/              # Quy chế HUST (hust_rules.py), Cấu hình (config.py)
│   │   ├── engine/            # Rule Engine, Recommender (Graph là phần mở rộng)
│   │   ├── rag/               # RAG Engine, Document Loader, Chroma Vector Store, Gemini Service
│   │   └── services/          # Chatbot, Conversation, Data Loader, Student Service
│   ├── tests/                 # Kiểm thử backend
│   ├── requirements.txt       # Các thư viện Python phụ thuộc
│   └── run.py                 # Script khởi động Backend server
├── data/                      # Cơ sở dữ liệu và kho tri thức
│   ├── documents/             # Văn bản quy chế, quy định và CTĐT đã kiểm chứng (Markdown)
│   ├── processed/             # CTĐT JSON có phiên bản (không chứa hồ sơ cá nhân)
│   ├── raw/                   # Bản chụp nguồn gốc (PDF, HTML, JSON)
│   ├── reports/               # Báo cáo phạm vi dữ liệu và kiểm tra xung đột CTĐT
│   ├── reviewed/              # Bằng chứng đối chiếu thủ công các phiên bản CTĐT
│   ├── schemas/               # JSON Schema kiểm chuẩn dữ liệu CTĐT
│   ├── scripts/               # Scripts crawl, chuẩn hóa và kiểm tra dữ liệu
│   └── tests/                 # Kiểm thử pipeline dữ liệu
├── frontend/                  # Ứng dụng Web React (Vite)
│   └── src/
│       ├── components/        # ChatTab, AuditTab, RecommendTab, ProgramsTab, Modals, auth/, account/
│       └── App.jsx            # Giao diện chính điều hướng Tabs
└── scripts/                   # Cài đặt và chạy toàn bộ kiểm thử
```

---

## 🛠️ Hướng dẫn cài đặt và chạy thử

**Yêu cầu:** Python 3.12 trở lên, Node.js 22.12 trở lên (cả hai nằm trong PATH) và MongoDB (local hoặc Atlas). Gemini API key là tùy chọn: không có key, hệ thống vẫn trả lời bằng chế độ trích xuất cục bộ có dẫn nguồn.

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

### 2. Cấu hình MongoDB

1. Tạo cluster miễn phí **MongoDB Atlas M0** (hoặc dùng MongoDB local), tạo database user riêng cho ứng dụng và chỉ thêm IP máy của bạn vào *Network Access*.
2. Điền `MONGODB_URI` (Connect → Drivers → Python) và `MONGODB_DB` vào `backend/.env`. Nếu có Gemini API key, điền thêm `GEMINI_API_KEY`.

Thiếu URI hoặc không kết nối được thì backend dừng khởi động và báo lỗi.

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

### 5. Chạy kiểm thử (tùy chọn)

```bash
./scripts/test_all.sh      # PowerShell: & ./scripts/test_all.ps1
```

Lệnh trên chạy kiểm thử backend, pipeline dữ liệu, toàn bộ test JavaScript (liên kết hội thoại và lựa chọn mascot), lint và build frontend. Kiểm thử dùng MongoDB giả lập trong bộ nhớ và hồ sơ tổng hợp, không cần MongoDB thật hay Gemini API key. Các kiểm thử này không nghiệm thu chất lượng trả lời của Gemini thật.

---

## 🎯 Một số tình huống sử dụng

| Tình huống | Ví dụ câu hỏi của sinh viên | Cách hệ thống xử lý |
|---|---|---|
| Hỏi bằng tên viết tắt | “Kỳ tới em muốn học vxl và dts thì cần những môn gì trước?” | Nhận ra `ET3300` (Kỹ thuật vi xử lý) và `ET3220` (Điện tử số), tra điều kiện học trước trong CTĐT. |
| Kiểm tra điều kiện học phần | “Điều kiện học môn Hệ điều hành là gì?” | Rule Engine liệt kê các phương án điều kiện và đối chiếu với bảng điểm của sinh viên. |
| Tra cứu quy chế | “Đang bị cảnh báo học tập mức 1 được đăng ký tối đa bao nhiêu tín chỉ?” | Truy xuất điều khoản trong Quy chế đào tạo và trả lời kèm nguồn, số trang. |
| Gợi ý môn kỳ tới | “Gợi ý môn học kỳ tới cho em” | Recommender lấy các môn còn thiếu theo CTĐT và định hướng, chỉ đề xuất môn đã đủ điều kiện đăng ký theo Rule Engine. |
| Rà soát tiến độ tốt nghiệp | Mở tab Tiến độ | Tính theo đúng phiên bản CTĐT của khóa (ET1–2022: 126 TC, ET1–2023: 132 TC); Ngoại ngữ, GDTC, GDQP theo dõi riêng. |
| Hội thoại nhiều lượt | “Môn đó cần gì?”, “Nếu trượt thì sao?” | Hiểu ngữ cảnh từ các tin nhắn trước; lịch sử được lưu theo tài khoản và có thể ghim, lưu trữ, xóa. |

## Kết quả đạt được

- Đăng nhập bằng MSSV, mỗi sinh viên chỉ xem được hồ sơ và hội thoại của mình.
- Nhập bảng điểm, có bước xác nhận khi dữ liệu thiếu.
- Kiểm tra điều kiện học phần và rà soát tiến độ theo phiên bản CTĐT.
- Gợi ý môn kỳ tới chỉ gồm các môn đủ điều kiện đăng ký.
- Hỏi đáp quy chế đào tạo, kế hoạch năm học và chuẩn ngoại ngữ có trích dẫn nguồn từ 6 tài liệu đã kiểm chứng (4 văn bản chính thức của trường và 2 bản CTĐT ET1).
- Lưu lịch sử hội thoại và ghi nhớ học tập do sinh viên tự quản lý.
