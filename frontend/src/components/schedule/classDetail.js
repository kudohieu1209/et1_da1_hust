import { parseWeeks } from './calendar.js';

const norm = value => String(value ?? '').trim().toUpperCase();

function sessionOrder(record) {
  const day = Number(record.day_of_week) || 99;
  const period = Number.isFinite(record.start_period) ? record.start_period : 99;
  return day * 100 + period;
}

/** Mọi buổi của cùng một lớp (cùng mã HP và mã lớp), theo thứ rồi tiết. */
export function classSessions(classes, record) {
  const classCode = norm(record.class_code);
  if (!classCode) return [record];
  const courseCode = norm(record.course_code);
  return classes
    .filter(item => norm(item.class_code) === classCode && norm(item.course_code) === courseCode)
    .sort((a, b) => sessionOrder(a) - sessionOrder(b));
}

/** Số buổi = số tuần học; null khi chuỗi tuần không đọc được. */
export function sessionCount(weeks) {
  const parsed = parseWeeks(weeks);
  return parsed ? parsed.size : null;
}

/** "2,3,4,5,11,12" -> "2-5, 11-12"; giữ nguyên chuỗi gốc nếu không đọc được. */
export function compactWeeks(weeks) {
  const parsed = parseWeeks(weeks);
  if (!parsed) return String(weeks ?? '');
  const sorted = [...parsed].sort((a, b) => a - b);
  const ranges = [];
  let start = sorted[0];
  let previous = sorted[0];
  for (const week of sorted.slice(1)) {
    if (week !== previous + 1) {
      ranges.push(start === previous ? `${start}` : `${start}-${previous}`);
      start = week;
    }
    previous = week;
  }
  ranges.push(start === previous ? `${start}` : `${start}-${previous}`);
  return ranges.join(', ');
}

export function splitLecturers(text) {
  return String(text ?? '')
    .split(/[,;\n]+/)
    .map(name => name.trim())
    .filter(Boolean);
}

/** Chỉ cho bấm link http(s) để tránh javascript: hay scheme lạ từ dữ liệu CTT. */
export function safeOnlineLink(url) {
  const value = String(url ?? '').trim();
  return /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
}
