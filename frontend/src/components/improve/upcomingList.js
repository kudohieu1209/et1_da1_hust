const UNASSIGNED_SEMESTER = 99;

function rank(course) {
  if (course.source === 'current_term') return 0;
  return course.is_compulsory ? 1 : 2;
}

/** Kỳ này trước, rồi bắt buộc theo kỳ gợi ý, cuối cùng là tự chọn. Không đổi mảng gốc. */
export function sortUpcomingCourses(courses) {
  return [...courses].sort((a, b) => (
    rank(a) - rank(b)
    || (a.suggested_semester ?? UNASSIGNED_SEMESTER) - (b.suggested_semester ?? UNASSIGNED_SEMESTER)
  ));
}

export function foldText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/** Khớp mã hoặc tên môn, không phân biệt hoa thường và dấu tiếng Việt. */
export function matchesCourseQuery(course, query) {
  const needle = foldText(query);
  if (!needle) return true;
  return foldText(`${course.code} ${course.name}`).includes(needle);
}
