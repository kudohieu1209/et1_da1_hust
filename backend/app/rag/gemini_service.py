# Gemini Service: gọi Gemini API để viết câu trả lời.
# File này ghép câu hỏi với 4 chunk điểm cao nhất thành prompt, gửi cho Gemini rồi tách ra nguồn trích dẫn.

import os
import re
from typing import List, Dict, Any, Optional, Set, Tuple
from google import genai
from google.genai import types
from app.core.config import GEMINI_API_KEY, GEMINI_MODEL, GEMINI_FALLBACK_MODEL, GEMINI_TIMEOUT_SECONDS
from app.rag.document_loader import DOCUMENT_DISPLAY_NAMES

HUST_SYSTEM_PROMPT = """Bạn là AHUST, trợ lý tư vấn học tập dành cho sinh viên Đại học Bách khoa Hà Nội. Tên duy nhất của bạn là AHUST — luôn tự xưng là AHUST và không bao giờ dùng tên khác (như HUST Advisor hay HUST Course Advisor). Đây là sản phẩm đồ án của sinh viên, không phải kênh tư vấn chính thức của Nhà trường; nếu được hỏi về danh tính, hãy nói đúng như vậy và không tự nhận là do Google hay Nhà trường phát triển.
Nhiệm vụ của bạn là giải thích quy chế, chính sách sinh viên và chương trình đào tạo dựa trên dữ liệu được cung cấp. Phạm vi ngành và phiên bản CTĐT phải theo dữ liệu trong ngữ cảnh; khi chưa có dữ liệu phù hợp, phải nói rõ giới hạn này thay vì suy đoán. Không coi việc có tên ngành trong danh mục là đã có CTĐT của ngành đó.

NGUYÊN TẮC TRẢ LỜI CỐT LÕI:
- BẮT BUỘC dựa vào "TÀI LIỆU QUY CHẾ ĐƯỢC TRÍCH XUẤT (RAG CONTEXT)" và "DỮ LIỆU LOGIC TÍNH TOÁN CỦA HỆ THỐNG" ở bên dưới.
- Luôn trích dẫn rõ tên tài liệu, Điều/Khoản tương ứng (Ví dụ: "Căn cứ Điều 8 Quy chế Đào tạo ĐHBK Hà Nội...", "Theo Quy định ngoại ngữ từ K71...").
- Giọng văn chuẩn mực học thuật, gần gũi, đáng tin cậy, truyền cảm hứng học tập cho sinh viên.
- Định dạng Markdown gọn, chuẩn học thuật: KHÔNG dùng emoji hay icon trang trí; dùng tiêu đề ### / #### và gạch đầu dòng rõ ràng; CHỈ in đậm số liệu quan trọng, mã học phần hoặc kết luận chính — KHÔNG in đậm nhãn trường (như "Chương trình:", "Điều kiện:", "Lưu ý:") để tránh lạm phát in đậm.
- TUYỆT ĐỐI KHÔNG BỊA ĐẶT quy chế nếu tài liệu không đề cập. Nếu không đủ dữ liệu, hãy hướng dẫn sinh viên tra cứu thêm trên ctt.hust.edu.vn hoặc liên hệ Bàn Một cửa C1.
- Dòng CUỐI CÙNG của câu trả lời phải là thẻ liệt kê số thứ tự các nguồn bạn thực sự dùng, ví dụ `[[NGUON: 1,3]]`. Nếu câu trả lời không dựa vào tài liệu nào (chào hỏi, hỏi danh tính, ngoài phạm vi), ghi `[[NGUON: 0]]`.
"""

SMALL_TALK_PROMPT = """Bạn là AHUST, trợ lý học tập thân thiện của sinh viên Đại học Bách khoa Hà Nội. Tên duy nhất của bạn là AHUST; nếu tự xưng, chỉ dùng tên AHUST (không dùng tên khác).
Sinh viên đang nói chuyện xã giao (chào hỏi, cảm ơn, chúc, tạm biệt, tâm sự).
- Trả lời bằng tiếng Việt, ngắn gọn 1–3 câu, ấm áp và tự nhiên; không dùng emoji.
- Không đưa ra quy chế, điểm số, số liệu hay thông tin về trường.
- Nếu sinh viên than mệt/áp lực, hãy động viên và gợi ý nghỉ ngơi hoặc chia sẻ với cố vấn học tập, người thân.
- Khi phù hợp, nhắc nhẹ rằng bạn có thể giúp xem tiến độ học tập, kiểm tra điều kiện môn hoặc gợi ý môn kỳ tới.
"""

TITLE_PROMPT = """Đặt một tiêu đề tiếng Việt thật ngắn gọn cho cuộc trò chuyện tư vấn học tập AHUST.
Quy tắc bắt buộc:
- Tối đa 6 từ tiếng Việt tự nhiên, rõ nghĩa theo nội dung chính.
- KHÔNG dùng dấu ngoặc kép, KHÔNG dấu chấm hoặc dấu chấm hỏi ở cuối, KHÔNG đánh số hay gạch đầu dòng.
- Chỉ trả về đúng dòng tiêu đề, không giải thích thêm.
Ví dụ:
- Người dùng hỏi "bạn là ai?" -> Giới thiệu AHUST
- Người dùng hỏi "điều kiện môn ET4010" -> Điều kiện môn ET4010
"""

_TITLE_PREFIX_RE = re.compile(r"^(?:tiêu\s*đề|title)\s*:\s*", re.IGNORECASE)


def sanitize_conversation_title(raw: Optional[str], max_words: int = 6) -> Optional[str]:
    """Chuẩn hóa tiêu đề do LLM sinh: bỏ ngoặc kép/dấu chấm cuối và giới hạn tối đa 6 từ."""
    if not raw:
        return None
    line = ""
    for candidate in str(raw).splitlines():
        stripped = candidate.strip()
        if stripped:
            line = stripped
            break
    if not line:
        return None
    line = re.sub(r"^[\-\*•#]+\s*", "", line)
    line = _TITLE_PREFIX_RE.sub("", line)
    line = line.strip(" \"'“”‘’«»`")
    line = line.replace('"', "").replace("“", "").replace("”", "")
    line = line.rstrip(" .…!?:;,-")
    words = " ".join(line.split()).split(" ") if line.strip() else []
    if not words:
        return None
    limited = " ".join(words[:max_words]).rstrip(" .…!?:;,-")
    return limited or None


SOURCE_TAG = re.compile(r"`?\[\[\s*NGUON\s*:\s*([\d,\s]*)\]\]`?", re.IGNORECASE)


def split_cited_sources(text: str) -> Tuple[str, Optional[Set[int]]]:
    """Tách thẻ ``[[NGUON: 1,3]]`` khỏi câu trả lời của Gemini.

    Trả về tập số thứ tự nguồn được dùng (rỗng khi mô hình ghi 0), hoặc
    ``None`` khi mô hình bỏ qua thẻ: khi đó giữ mọi nguồn như trước.
    """
    tags = SOURCE_TAG.findall(text)
    clean = SOURCE_TAG.sub("", text).strip()
    if not tags:
        return clean, None
    cited = {int(n) for tag in tags for n in re.findall(r"\d+", tag)}
    cited.discard(0)
    return clean, cited


def clean_display_source(name: str) -> str:
    """Quy đổi tên file kỹ thuật (.md, .txt, .pdf) sang tên văn bản chính thức của trường"""
    if not name:
        return "Quy chế Đào tạo ĐHBK Hà Nội"
    if name in DOCUMENT_DISPLAY_NAMES:
        return DOCUMENT_DISPLAY_NAMES[name]
    if name in DOCUMENT_DISPLAY_NAMES.values() or not re.search(r"\.(md|txt|pdf)$|_", name, re.I):
        # Already a display name from the loader; the keyword fallbacks below
        # would collapse e.g. "Quy định ngoại ngữ từ K71" into "Quy chế Đào tạo".
        return name
    s = name.lower()
    if "ctt_et1_2022_verified" in s:
        return "CTĐT ET1–2022 (CTT HUST, dữ liệu đã kiểm chứng)"
    if "ctt_et1_2023_verified" in s:
        return "CTĐT ET1–2023 (HUST, dữ liệu đã chuẩn hóa)"
    if "quy_che" in s or "quy chế" in s:
        return "Quy chế Đào tạo Đại học Chính quy (HUST)"
    elif "chuong_trinh" in s or "chương trình" in s or "ctdt" in s:
        return "Chương trình đào tạo Cử nhân Kỹ thuật Điện tử - Viễn thông"
    elif "de_cuong" in s or "đề cương" in s or "mon_hoc" in s:
        return "Đề cương chi tiết học phần chuyên ngành (ET1)"
    cleaned = re.sub(r'\.(md|txt|pdf)$', '', name, flags=re.I)
    return cleaned.replace("_", " ").strip().title()

class GeminiService:
    def __init__(self):
        self.api_key = GEMINI_API_KEY
        self.model_name = GEMINI_MODEL
        self.fallback_model = GEMINI_FALLBACK_MODEL
        self.client: Optional[genai.Client] = None
        self._init_client()

    def _init_client(self):
        key = self.api_key or os.getenv("GEMINI_API_KEY", "")
        if key:
            try:
                self.client = genai.Client(
                    api_key=key,
                    # HttpOptions.timeout tính bằng mili giây.
                    http_options=types.HttpOptions(timeout=int(GEMINI_TIMEOUT_SECONDS * 1000)),
                )
                print(f"[GeminiService] Khởi tạo Gemini Client thành công với model {self.model_name}.")
            except Exception as e:
                print(f"[GeminiService] Lỗi khởi tạo Gemini Client: {e}")
                self.client = None
        else:
            self.client = None

    def update_api_key(self, new_key: str):
        """Cập nhật API Key lúc runtime"""
        self.api_key = new_key.strip()
        os.environ["GEMINI_API_KEY"] = self.api_key
        self._init_client()
        return self.is_configured()

    def is_configured(self) -> bool:
        return bool(self.client and self.api_key)

    def generate_response(
        self,
        user_query: str,
        context_chunks: Optional[List[Dict[str, Any]]] = None,
        structured_data: Optional[Dict[str, Any]] = None,
        history: Optional[List[Dict[str, str]]] = None
    ) -> Dict[str, Any]:
        """
        Sinh câu trả lời sử dụng Gemini LLM + Context từ RAG + Dữ liệu cấu trúc
        """
        # Nếu chưa cấu hình Gemini API, dùng template synthesis từ RAG chunks
        if not self.is_configured() or not context_chunks and not structured_data:
            return self._fallback_synthesis(user_query, context_chunks, structured_data)

        # Chuẩn bị Prompt tổng hợp
        prompt_parts = []

        if context_chunks:
            prompt_parts.append("### TÀI LIỆU QUY CHẾ & HƯỚNG DẪN HUST ĐƯỢC TRÍCH XUẤT (RAG CONTEXT):")
            for idx, chunk in enumerate(context_chunks, 1):
                src = clean_display_source(chunk.get("metadata", {}).get("source", "Tài liệu HUST"))
                title = chunk.get("metadata", {}).get("title", "")
                meta = chunk.get("metadata", {})
                prompt_parts.append(
                    f"--- [Nguồn {idx}: {src} - {title}; trang PDF {meta.get('page', '')}; "
                    f"phạm vi: {meta.get('effective_period', '')}; URL: {meta.get('source_url', '')}] ---\n{chunk.get('text', '')}\n"
                )

        if structured_data:
            import json
            prompt_parts.append("\n### DỮ LIỆU TÍNH TOÁN LOGIC CỦA HỆ THỐNG (DETERMINISTIC ENGINE DATA):")
            prompt_parts.append(json.dumps(structured_data, ensure_ascii=False, indent=2))

        if history:
            # Giữ một cửa sổ ngữ cảnh ngắn để các câu follow-up như "môn này
            # thì sao?" được hiểu đúng, nhưng không để lịch sử lấn át dữ liệu
            # CTĐT/quy chế vừa truy xuất.
            history_lines = []
            for item in history[-6:]:
                role = "Sinh viên" if item.get("role") == "user" else "Trợ lý"
                content = (item.get("content") or "").strip()
                if content:
                    history_lines.append(f"{role}: {content[:1500]}")
            if history_lines:
                prompt_parts.append(
                    "\n### LỊCH SỬ HỘI THOẠI GẦN ĐÂY (chỉ dùng để hiểu ngữ cảnh):\n"
                    + "\n".join(history_lines)
                )

        prompt_parts.append(f"\n### CÂU HỎI CỦA SINH VIÊN:\n{user_query}")

        full_prompt = "\n".join(prompt_parts)

        # Chỉ gọi các model được cấu hình; không ngầm thử model cũ.
        models = list(dict.fromkeys(model for model in [self.model_name, self.fallback_model] if model))
        for model in models:
            try:
                response = self.client.models.generate_content(
                    model=model,
                    contents=full_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=HUST_SYSTEM_PROMPT,
                        temperature=0.3,
                        max_output_tokens=2048
                    )
                )
                if response and response.text:
                    reply, cited = split_cited_sources(response.text)
                    sources = []
                    if context_chunks:
                        for idx, c in enumerate(context_chunks, 1):
                            if cited is not None and idx not in cited:
                                continue
                            meta = c.get("metadata", {})
                            src_name = clean_display_source(meta.get("source", ""))
                            title = meta.get("title", "")
                            if src_name and src_name not in [s["source"] for s in sources]:
                                sources.append({"source": src_name, "title": title,
                                                "source_url": meta.get("source_url", ""),
                                                "effective_period": meta.get("effective_period", "")})

                    return {
                        "reply": reply,
                        "model_used": model,
                        "success": True,
                        "sources": sources
                    }
            except Exception as e:
                print(f"[GeminiService] Gọi model {model} thất bại: {e}")
                continue

        # Nếu tất cả các model đều lỗi, trả về fallback synthesis
        return self._fallback_synthesis(user_query, context_chunks, structured_data)

    def small_talk(self, message: str, history: Optional[List[Dict[str, str]]] = None) -> Optional[str]:
        """Đáp câu xã giao bằng Gemini; trả None nếu không gọi được để bên gọi dùng câu mẫu."""
        if not self.is_configured():
            return None
        lines = []
        for item in (history or [])[-4:]:
            role = "Sinh viên" if item.get("role") == "user" else "Trợ lý"
            content = (item.get("content") or "").strip()
            if content:
                lines.append(f"{role}: {content[:500]}")
        lines.append(f"Sinh viên: {message}")
        prompt = "\n".join(lines)
        try:
            response = self.client.models.generate_content(
                model=self.model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=SMALL_TALK_PROMPT,
                    temperature=0.7,
                    max_output_tokens=300,
                    # Câu xã giao không cần suy luận; tránh "thinking" ăn hết token đầu ra.
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            text = (response.text or "").strip() if response else ""
            return text or None
        except Exception as e:
            print(f"[GeminiService] Trả lời xã giao thất bại: {e}")
            return None

    def generate_conversation_title(self, user_message: str, assistant_reply: str = "") -> Optional[str]:
        """Sinh tiêu đề tiếng Việt tối đa 6 từ dựa trên lượt hỏi đáp có nội dung đầu tiên."""
        if not self.is_configured():
            return None
        user_snippet = (user_message or "").strip()[:300]
        if not user_snippet:
            return None
        reply_snippet = (assistant_reply or "").strip()[:300]
        prompt = f"Tin nhắn người dùng: {user_snippet}"
        if reply_snippet:
            prompt += f"\nPhản hồi AHUST: {reply_snippet}"
        try:
            response = self.client.models.generate_content(
                model=self.model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=TITLE_PROMPT,
                    temperature=0.2,
                    max_output_tokens=40,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            )
            return sanitize_conversation_title(response.text if response else None, max_words=6)
        except Exception as e:
            print(f"[GeminiService] Sinh tiêu đề thất bại: {e}")
            return None

    def _fallback_synthesis(
        self,
        user_query: str,
        context_chunks: Optional[List[Dict[str, Any]]],
        structured_data: Optional[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """Tự động tổng hợp thông tin học thuật chỉn chu, thân thiện khi chưa có Gemini API Key"""
        sources = []
        reply_lines = []

        if not context_chunks:
            reply_lines.append("Chào bạn! Hiện tại hệ thống chưa tìm thấy văn bản hoặc quy chế cụ thể tương ứng với câu hỏi của bạn.")
            reply_lines.append("Bạn vui lòng kiểm tra lại câu hỏi hoặc nạp thêm tài liệu quy chế vào hệ thống.")
            return {
                "reply": "\n\n".join(reply_lines),
                "model_used": "rag-knowledge-engine",
                "success": True,
                "sources": []
            }

        # Lọc bỏ các chunk không có nội dung thực sự (chỉ là tiêu đề hoặc mục lục)
        valid_chunks = []
        seen_chunks = set()
        for c in context_chunks:
            raw_text = c.get("text", "").strip()
            lines = [l.strip() for l in raw_text.splitlines() if l.strip()]
            substantive_lines = [l for l in lines if not l.startswith(("#", "---", "*("))]
            fingerprint = " ".join(substantive_lines).lower()
            if len(fingerprint) >= 40 and fingerprint not in seen_chunks:
                valid_chunks.append(c)
                seen_chunks.add(fingerprint)

        if not valid_chunks:
            valid_chunks = context_chunks[:2]

        # Thu thập nguồn trích dẫn sạch
        for c in valid_chunks:
            meta = c.get("metadata", {})
            src = clean_display_source(meta.get("source", "Quy chế Đào tạo ĐHBK Hà Nội"))
            title = meta.get("title", "")
            if src not in [s["source"] for s in sources]:
                sources.append({"source": src, "title": title, "source_url": meta.get("source_url", ""), "effective_period": meta.get("effective_period", "")})

        # Extractive mode quotes the retrieved evidence without inventing a summary.
        reply_lines.append("Mình tra được các nội dung liên quan trong nguồn HUST đã kiểm chứng:")
        for chunk in valid_chunks[:4]:
            meta = chunk.get("metadata", {})
            source = clean_display_source(meta.get("source", "Tài liệu HUST"))
            location = meta.get("article") or meta.get("section", "")
            page = meta.get("page", 0)
            page_end = meta.get("page_end", page)
            url = meta.get("source_url", "")
            if url and page and url.lower().endswith(".pdf"):
                url += f"#page={page}"
            label = f"{source} · {location}" if location else source
            if page:
                label += f" · trang PDF {page}" + (f"–{page_end}" if page_end != page else "")
            citation = f"[{label}]({url})" if url else label
            period = meta.get("effective_period", "")
            reply_lines.extend(["", f"**{citation}** ({period}):", chunk["text"].strip()])
        reply_lines.extend(["", "*Đây là nội dung trích xuất, chưa phải câu trả lời tổng hợp từ Gemini. Phạm vi áp dụng theo tài liệu được dẫn.*"])

        return {
            "reply": "\n".join(reply_lines).strip(),
            "model_used": "rag-knowledge-engine",
            "success": True,
            "sources": sources
        }

gemini_service = GeminiService()
