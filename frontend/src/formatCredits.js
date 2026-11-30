/** Số tín chỉ gọn: 15 thay vì 15.0, giữ một chữ số lẻ khi có (2.5). */
export function formatCredits(value) {
  const number = Number(value) || 0;
  return Number.isInteger(number) ? String(number) : String(Math.round(number * 10) / 10);
}
