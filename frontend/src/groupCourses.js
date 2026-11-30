/**
 * Môn trong từng khối (đã học và còn thiếu), để sinh viên bấm vào khối hoặc vào
 * điều kiện "Hoàn thành học phần bắt buộc" là thấy đích danh môn nào.
 *
 * Backend đã gửi đủ dữ liệu: mỗi khối có course_codes và completed_course_codes;
 * chi tiết môn chưa học nằm trong unlearned_compulsory_courses và
 * unlearned_elective_courses, môn đã học lấy từ bảng điểm.
 */

const bySemesterThenCode = (a, b) =>
  (a.suggested_semester || 99) - (b.suggested_semester || 99) || a.code.localeCompare(b.code);

/** Mã môn đang có điểm F trong bảng điểm (chưa học lại đạt). */
export function failedCourseCodes(transcript = []) {
  return new Set(
    (transcript || [])
      .filter((row) => String(row?.letter_grade || '').trim().toUpperCase() === 'F')
      .map((row) => String(row.code || '').toUpperCase()),
  );
}

/**
 * @param {object} auditData kết quả /api/student/audit
 * @returns {Map<string, object>} mã môn -> chi tiết, kèm cờ isCompulsory
 */
export function unlearnedCourseIndex(auditData) {
  const index = new Map();
  for (const course of auditData?.unlearned_elective_courses || []) {
    index.set(course.code, { ...course, isCompulsory: false });
  }
  for (const course of auditData?.unlearned_compulsory_courses || []) {
    index.set(course.code, { ...course, isCompulsory: true });
  }
  return index;
}

/** Gắn cờ môn đã trượt rồi sắp theo kỳ gợi ý. */
export function decorateCourses(courses, failedCodes = new Set()) {
  return [...courses]
    .map((course) => ({ ...course, isFailed: failedCodes.has(course.code) }))
    .sort(bySemesterThenCode);
}

/**
 * Môn chưa hoàn thành của một khối (GROUP_CREDITS). Khối đã đủ tín chỉ trả về
 * danh sách rỗng: các môn tự chọn còn lại khi đó không còn là "thiếu".
 *
 * @returns {{ courses: object[], isChoice: boolean, remainingCredits: number }}
 */
export function missingCoursesForGroup(group, index, failedCodes = new Set()) {
  const empty = { courses: [], isChoice: false, remainingCredits: 0 };
  if (!group || group.is_complete || !Array.isArray(group.course_codes)) return empty;
  const done = new Set(group.completed_course_codes || []);
  const courses = group.course_codes
    .filter((code) => !done.has(code) && index.has(code))
    .map((code) => index.get(code));
  if (courses.length === 0) return empty;
  const remainingCredits = Math.max(0, Number(group.required_credits || 0) - Number(group.earned_credits || 0));
  const listedCredits = courses.reduce((sum, course) => sum + (Number(course.credits) || 0), 0);
  return {
    courses: decorateCourses(courses, failedCodes),
    // Khối tự chọn: danh mục rộng hơn số TC cần, sinh viên chỉ chọn một phần.
    isChoice: courses.some((course) => !course.isCompulsory) && listedCredits > remainingCredits,
    remainingCredits,
  };
}

/** Bảng điểm theo mã môn (mỗi môn một dòng, điểm tốt nhất). */
export function transcriptIndex(transcript = []) {
  return new Map((transcript || []).map((row) => [String(row.code || '').toUpperCase(), row]));
}

/** Môn đã hoàn thành của một khối, theo thứ tự trong CTĐT, kèm điểm chữ. */
export function completedCoursesForGroup(group, rows) {
  const done = new Set(group?.completed_course_codes || []);
  return (group?.course_codes || [])
    .filter((code) => done.has(code) && rows.has(code))
    .map((code) => {
      const row = rows.get(code);
      return { code, name: row.name, credits: row.credits, letter_grade: row.letter_grade };
    });
}
