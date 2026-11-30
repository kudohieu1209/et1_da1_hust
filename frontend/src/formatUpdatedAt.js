/**
 * Mốc dữ liệu cạnh nút "Cập nhật bảng điểm", ví dụ
 * "Bảng điểm cập nhật lúc 14:05, 30/11/2026". Khi chưa có mốc (bảng điểm nhập
 * trước khi có trường này) thì báo rõ là chưa rõ, để sinh viên biết nên nhập lại.
 *
 * @param {string | undefined} isoString transcript_updated_at từ hồ sơ
 * @param {string} language 'vi' or 'en'
 * @param {string} [timeZone] để test cố định múi giờ; mặc định múi giờ trình duyệt
 */
export function formatUpdatedAt(isoString, language = 'vi', timeZone) {
  const unknown = language === 'vi' ? 'Chưa rõ thời điểm cập nhật bảng điểm' : 'Transcript update time unknown';
  if (!isoString) return unknown;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return unknown;
  const locale = language === 'vi' ? 'vi-VN' : 'en-GB';
  const options = { timeZone, hour12: false };
  const time = date.toLocaleTimeString(locale, { ...options, hour: '2-digit', minute: '2-digit' });
  const day = date.toLocaleDateString(locale, { ...options, day: '2-digit', month: '2-digit', year: 'numeric' });
  return language === 'vi' ? `Bảng điểm cập nhật lúc ${time}, ${day}` : `Transcript updated ${time}, ${day}`;
}
