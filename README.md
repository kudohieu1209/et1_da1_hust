# HUST Course Advisor & Degree Audit Engine

> **Đồ án 1:** Hệ thống Chatbot và Dashboard tư vấn học tập, chọn môn và rà soát tiến độ cho sinh viên HUST.  

---

## 📌 Giới thiệu đề tài

Hệ thống **HUST Course Advisor** là một giải pháp ứng dụng trí tuệ nhân tạo lai nhằm giải quyết bài toán tư vấn học tập, lựa chọn môn học và rà soát tiến độ tốt nghiệp cho sinh viên Bách Khoa:
1. **RAG Pipeline:** Kết hợp mô hình Gemini LLM với cơ sở dữ liệu vector ChromaDB để giải đáp quy chế đào tạo, chuẩn đầu ra và đề cương môn học chính xác có kèm trích dẫn nguồn.
2. **Deterministic Rule Engine:** Sử dụng dữ liệu CTĐT và bộ quy tắc HUST để kiểm tra điều kiện học phần, rà soát tín chỉ (Degree Audit) theo từng hồ sơ sinh viên và hỗ trợ chọn môn.
3. **Full-stack Interactive Dashboard:** Giao diện React tập trung vào chat tự nhiên, tiến độ học tập và gợi ý chọn môn theo các mô-đun của chương trình đào tạo đang được hỗ trợ.

---

## 🏛️ Kiến trúc hệ thống

```mermaid
graph TD
    User([Sinh viên HUST]) <--> UI[Frontend: React 19 + CSS Dashboard]
    UI <--> API[FastAPI Gateway RESTful API]
    
    subgraph Backend_Core ["Hệ thống Xử lý Trung tâm (Backend)"]
        API <--> Router[Intent Classifier & Course Entity Extractor]
        
        Router -->|Câu hỏi quy chế / Đề cương| RAG[RAG Pipeline]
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
- **Đồng bộ từ CTT:** đọc bảng điểm, thời khóa biểu, lịch thi, học phí và danh sách lớp khi CTT cung cấp. Bộ kết nối chỉ chạy trên PC cá nhân và mặc định tắt (xem [CTT_LOGIN](docs/CTT_LOGIN.md)).
- **Tiến độ:** CPA cùng tín chỉ đã đạt/tổng số trong một biểu đồ phân bố điểm, kèm GPA và CPA qua các kỳ. CPA theo kỳ chỉ hiện khi mọi lần học tính CPA đều rõ học kỳ.
- **Cải thiện điểm (tab CPA):** danh sách môn nên học lại, lập kế hoạch đạt CPA mục tiêu.
- **Thời khóa biểu và lịch thi:** xem lịch theo tháng và theo ngày, nhập lịch thi từ PDF.
- **Tiện ích:** học phí và bạn cùng lớp từ dữ liệu CTT đã đồng bộ.
- **Ứng dụng Android:** đóng gói bản web bằng Capacitor (xem [hướng dẫn Android](docs/android.md)).
- **Rà soát tiến độ và điều kiện học phần:** tính theo đúng phiên bản CTĐT của khóa (ET1–2022: 126 TC, ET1–2023: 132 TC).
- **Hỏi đáp quy chế có trích dẫn nguồn** từ 14 văn bản chính thức: Quy chế đào tạo (QĐ 5445/QĐ-ĐHBK), Sổ tay sinh viên 2026, học phí 2025–2026 và 2026–2027, kế hoạch năm học, quy chế công tác sinh viên, đánh giá rèn luyện, chuẩn ngoại ngữ K70/K71, miễn giảm học phí, học bổng Trần Đại Nghĩa và học bổng trao đổi.
- **Hội thoại nhiều lượt:** hiểu “môn đó cần gì?”, “nếu trượt thì sao?” dựa trên các tin nhắn trước; lịch sử có thể ghim, lưu trữ, xóa.
- **Ghi nhớ học tập** (mặc định tắt): sinh viên tự đặt định hướng, số tín chỉ mong muốn và mục tiêu CPA để chatbot gợi ý môn phù hợp.

## 📚 Dữ liệu

- **Tra cứu toàn bộ 68 ngành đại học**: xem các tài liệu đã thu thập, học phần, tín chỉ, phiên bản và nguồn chính thức tại mục **CTĐT toàn trường**. Những tài liệu chỉ có phần điều chỉnh hoặc chưa xác định khóa vẫn được đưa vào tra cứu với phạm vi ghi rõ.
- **18 phiên bản CTĐT dùng cho rà soát tiến độ**: ET1–2022/2023, BF1–2022, BF-E19–2023/2025, BF2–2025, ED2–2024, EE1–2023, EE2–2023, ET2–2023, EV1–2025, EV2–2022/2025, FL2–2022, FL3–2025, ME1–2025, MS1–2023 và TE-EP–2023. Khóa áp dụng được kiểm tra theo từng hồ sơ.
- ET1 đã được đối chiếu thủ công; 10 bản qua kiểm tra tự động và 6 bản được giải quyết theo bằng chứng nguồn, gồm công thức tín chỉ, các tổ hợp mô-đun và mã môn mới. Tín chỉ lấy từ CTĐT đúng phiên bản; môn chưa có điều kiện trong snapshot CTT không được kết luận đủ điều kiện đăng ký. Xem [phạm vi dữ liệu hiện tại](data/reports/curriculum_candidates_review.md) và [bằng chứng xử lý](data/reviewed/curriculum_resolutions.json).
- Dữ liệu tổng hợp từ nhiều nguồn nên có thể còn sai sót; khi cần quyết định chính thức, sinh viên nên đối chiếu với văn bản gốc của trường.
- Repo không chứa bảng điểm hay thông tin cá nhân thật. Cách thu thập, chuẩn hóa và sinh lại dữ liệu: xem [`data/README.md`](data/README.md).

---

## 🚀 Cấu trúc thư mục

```text
.
├── backend/                   # FastAPI Backend Service
│   ├── app/
│   │   ├── api/               # Các RESTful API Routers (chat, conversations, courses, student, rag, auth)
│   │   ├── core/              # Quy chế HUST (hust_rules.py), Cấu hình (config.py)
│   │   ├── engine/            # Rule Engine, Recommender (Graph là phần mở rộng)
│   │   ├── rag/               # RAG Engine, Document Loader, Chroma Vector Store, Gemini Service
│   │   └── services/          # Chatbot, Conversation, Data Loader, Student Service
│   ├── tests/                 # Kiểm thử backend
│   ├── requirements.txt       # Các thư viện Python phụ thuộc
│   └── run.py                 # Script khởi động Backend server
├── data/                      # Cơ sở dữ liệu và kho tri thức
│   ├── documents/             # Văn bản quy chế, CTĐT, đề cương chi tiết (Markdown)
│   ├── processed/             # CTĐT JSON có phiên bản (không chứa hồ sơ cá nhân)
│   ├── raw/                   # Bản chụp nguồn gốc (PDF, HTML, JSON)
│   └── scripts/               # Scripts crawl, chuẩn hóa và kiểm tra dữ liệu
├── eval/                      # Bộ câu hỏi hồi quy, ngưỡng, script đánh giá và báo cáo
├── frontend/                  # Ứng dụng Web React (Vite)
│   └── src/
│       ├── components/        # ChatTab, AuditTab, ImproveTab, ScheduleTab, StudentServicesTab, ProgramsTab, Modals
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
& backend/.venv-win/Scripts/python.exe -m playwright install chromium
npm --prefix frontend ci
Copy-Item backend/.env.example backend/.env
```

Linux/macOS hoặc Git Bash:

```bash
./scripts/setup.sh
cp backend/.env.example backend/.env
```

> **Lưu ý dual-boot Windows/Linux:** Nếu dùng chung thư mục dự án giữa Windows và Linux, Python đã tách `.venv-win` và `.venv`, còn `frontend/node_modules` dùng chung nên cần chạy lại `npm --prefix frontend ci` sau khi chuyển hệ điều hành để cài đúng native binding cho `oxlint` và `vite` (`rolldown`).

### 2. Cấu hình MongoDB

1. Tạo cluster miễn phí **MongoDB Atlas M0** (hoặc dùng MongoDB local), tạo database user riêng cho ứng dụng và chỉ thêm IP máy của bạn vào *Network Access*.
2. Điền `MONGODB_URI` (Connect → Drivers → Python) và `MONGODB_DB` vào `backend/.env`. Nếu có Gemini API key, điền thêm `GEMINI_API_KEY`.

Thiếu URI hoặc không kết nối được thì backend dừng khởi động và báo lỗi.

### 3. Khởi động Backend (FastAPI)

**Đăng nhập bằng tài khoản trường (mặc định tắt):** đặt `CTT_BROWSER_LOGIN_ENABLED=true` trong `backend/.env`, chỉ trên PC cá nhân. Khi bật, bản chạy trên PC mở trình duyệt riêng để bạn đăng nhập trực tiếp tại CTT (gồm CAPTCHA hoặc Office 365). HUST Advisor xác minh MSSV rồi đồng bộ hồ sơ và bảng điểm; không nhận mật khẩu trường. Xem [cách dùng, phạm vi hỗ trợ và kiểm thử](docs/CTT_LOGIN.md). Tài khoản Advisor dùng mật khẩu riêng và vẫn hỗ trợ nhập bảng điểm thủ công.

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
* Mặc định Vite chỉ lắng nghe loopback. Nếu cần truy cập từ LAN, chạy `npm run dev -- --host` và chỉ dùng mạng tin cậy: khi `COOKIE_SECURE=false`, cookie và dữ liệu phiên gửi qua HTTP có thể bị nghe lén. Không mở cấu hình phát triển này ra Internet.

### 5. Chạy kiểm thử (tùy chọn)

```bash
./scripts/test_all.sh      # PowerShell: & ./scripts/test_all.ps1
```

Lệnh trên chạy kiểm thử backend, pipeline dữ liệu, kiểm thử bộ đánh giá, bộ câu hỏi hồi quy (dừng nếu chỉ số tụt dưới `eval/thresholds.json`), toàn bộ test JavaScript (liên kết hội thoại và lựa chọn mascot), lint và build frontend. Kiểm thử dùng MongoDB giả lập trong bộ nhớ và hồ sơ tổng hợp, không cần MongoDB thật hay Gemini API key. Các kiểm thử này không nghiệm thu chất lượng trả lời của Gemini thật.

### 6. Đánh giá định lượng

`eval/golden_questions.jsonl` gồm **108 câu hỏi hồi quy** (quy chế, học phí, học bổng, CTĐT, kiểm tra điều kiện, gợi ý môn, rà soát tiến độ, chào hỏi, mô phỏng trượt môn), mỗi câu có ý định kỳ vọng, bằng chứng truy xuất và cụm từ ý chính; `eval/validation_questions.jsonl` gồm 20 câu diễn đạt khác. Mặc định tắt LLM để kết quả tất định.

```bash
backend/.venv/bin/python eval/run_eval.py --label final              # ghi eval/reports/final.{md,json}
backend/.venv/bin/python eval/run_eval.py --check                    # thoát mã 1 nếu thụt lùi
backend/.venv/bin/python eval/run_eval.py --no-vector --label ablation_bm25_only   # ablation: chỉ BM25
backend/.venv/bin/python eval/compare_reports.py eval/reports/baseline.json eval/reports/final.json
```

| Bộ câu hỏi | Phân loại ý định | Recall@4 (có bằng chứng trong top-4) | MRR@4 | Câu trả lời chứa ý chính |
|---|---:|---:|---:|---:|
| Hồi quy (108 câu) | 100% | 100% | 84,3% | 100% |
| Diễn đạt khác (20 câu) | 100% | 100% | 80,6% | 100% |

Chi tiết: [bộ hồi quy](eval/reports/final.md), [bộ diễn đạt khác](eval/reports/validation_final.md). `eval/reports/baseline.md` là kết quả trước khi cải tiến truy xuất (96 câu). Mỗi báo cáo ghi commit, SHA-256 của bộ câu hỏi và của mã nguồn cùng corpus. Hai bộ câu hỏi do tác giả biên soạn từ chính các văn bản trong kho, nên đây là kiểm thử hồi quy, không phải tập kiểm định độc lập; “chứa ý chính” là khớp cụm từ, không phải chấm chất lượng LLM.

---

## ☁️ Triển khai

Repo có sẵn `Dockerfile` và `render.yaml` cho Render Free (512 MB RAM). Bản triển khai chỉ dùng BM25 (`RAG_VECTOR_SEARCH=off`), không nạp ChromaDB, và không bật đăng nhập CTT qua trình duyệt. Các bước làm và kiểm tra: [DEPLOY.md](DEPLOY.md).

---

## 🎯 Một số tình huống sử dụng

| Tình huống | Ví dụ câu hỏi của sinh viên | Cách hệ thống xử lý |
|---|---|---|
| Hỏi bằng tên viết tắt | “Kỳ tới em muốn học vxl và dts thì cần những môn gì trước?” | Nhận ra `ET3300` (Kỹ thuật vi xử lý) và `ET3220` (Điện tử số), tra điều kiện học trước trong CTĐT. |
| Kiểm tra điều kiện học phần | “Điều kiện học môn Hệ điều hành là gì?” | Rule Engine liệt kê các phương án điều kiện và đối chiếu với bảng điểm của sinh viên. |
| Tra cứu quy chế | “Đang bị cảnh báo học tập mức 1 được đăng ký tối đa bao nhiêu tín chỉ?” | Truy xuất điều khoản trong Quy chế đào tạo và trả lời kèm nguồn, số trang. |
| Học phí, học bổng | “Học phí ngành ET1 năm 2026–2027 là bao nhiêu?”, “Học bổng Trần Đại Nghĩa xét thế nào?” | Chọn đúng văn bản và năm học áp dụng, trích dẫn quyết định tương ứng. |
| Rà soát tiến độ tốt nghiệp | Mở tab Tiến độ | Tính theo đúng phiên bản CTĐT của khóa (ET1–2022: 126 TC, ET1–2023: 132 TC); Ngoại ngữ, GDTC, GDQP theo dõi riêng. |
| Hội thoại nhiều lượt | “Môn đó cần gì?”, “Nếu trượt thì sao?” | Hiểu ngữ cảnh từ các tin nhắn trước; lịch sử được lưu theo tài khoản và có thể ghim, lưu trữ, xóa. |

## Kết quả đạt được

- Đăng nhập bằng MSSV, mỗi sinh viên chỉ xem được hồ sơ và hội thoại của mình.
- Nhập bảng điểm, có bước xác nhận khi dữ liệu thiếu.
- Kiểm tra điều kiện học phần và rà soát tiến độ theo phiên bản CTĐT.
- Hỏi đáp quy chế, học phí, học bổng, rèn luyện, ngoại ngữ có trích dẫn nguồn từ 14 văn bản chính thức của trường.
- Lưu lịch sử hội thoại và ghi nhớ học tập do sinh viên tự quản lý.
- Đồng bộ dữ liệu CTT trên PC cá nhân, theo dõi điểm qua các kỳ, lập kế hoạch cải thiện CPA, xem lịch học và lịch thi.
- Đóng gói ứng dụng Android và chuẩn bị cấu hình triển khai Render.
