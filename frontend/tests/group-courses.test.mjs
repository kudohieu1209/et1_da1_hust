import assert from 'node:assert/strict';
import test from 'node:test';
import { completedCoursesForGroup, decorateCourses, failedCourseCodes, missingCoursesForGroup, transcriptIndex, unlearnedCourseIndex } from '../src/groupCourses.js';

const AUDIT = {
  unlearned_compulsory_courses: [
    { code: 'ET4010', name: 'Đồ án thiết kế II', credits: 2, suggested_semester: 8 },
    { code: 'ET2040', name: 'Cấu kiện điện tử', credits: 3, suggested_semester: 4 },
  ],
  unlearned_elective_courses: [
    { code: 'ET3100', name: 'Môn bổ trợ A', credits: 3, suggested_semester: 6 },
    { code: 'ET3110', name: 'Môn bổ trợ B', credits: 3, suggested_semester: 5 },
    { code: 'ET3120', name: 'Môn bổ trợ C', credits: 3, suggested_semester: 7 },
  ],
};
const index = unlearnedCourseIndex(AUDIT);
const failed = failedCourseCodes([{ code: 'ET2040', letter_grade: 'F' }, { code: 'ET1000', letter_grade: 'B' }]);

test('a compulsory block lists exactly its unfinished courses, by suggested term, with failed ones flagged', () => {
  const group = {
    required_credits: 52, earned_credits: 45, is_complete: false,
    course_codes: ['ET1000', 'ET2040', 'ET4010'], completed_course_codes: ['ET1000'],
  };
  const missing = missingCoursesForGroup(group, index, failed);
  assert.deepEqual(missing.courses.map((c) => c.code), ['ET2040', 'ET4010']);
  assert.equal(missing.courses[0].isFailed, true);
  assert.equal(missing.isChoice, false);
});

test('an elective block with a wider catalogue is presented as a choice', () => {
  const group = {
    required_credits: 6, earned_credits: 0, is_complete: false,
    course_codes: ['ET3100', 'ET3110', 'ET3120'], completed_course_codes: [],
  };
  const missing = missingCoursesForGroup(group, index, failed);
  assert.equal(missing.isChoice, true);
  assert.equal(missing.remainingCredits, 6);
  assert.deepEqual(missing.courses.map((c) => c.code), ['ET3110', 'ET3100', 'ET3120']);
});

test('a complete block lists nothing even if catalogue courses remain', () => {
  const group = { required_credits: 6, earned_credits: 6, is_complete: true, course_codes: ['ET3100'], completed_course_codes: [] };
  assert.deepEqual(missingCoursesForGroup(group, index, failed).courses, []);
});

test('the compulsory checklist keeps the backend list but sorted and flagged', () => {
  const courses = decorateCourses(AUDIT.unlearned_compulsory_courses, failed);
  assert.deepEqual(courses.map((c) => [c.code, c.isFailed]), [['ET2040', true], ['ET4010', false]]);
});

test('completed courses come from the transcript in curriculum order with their grade', () => {
  const rows = transcriptIndex([
    { code: 'ET1000', name: 'Môn A', credits: 3, letter_grade: 'B' },
    { code: 'ET0900', name: 'Môn B', credits: 2, letter_grade: 'A' },
  ]);
  const group = { course_codes: ['ET1000', 'ET0900', 'ET2040'], completed_course_codes: ['ET0900', 'ET1000'] };
  assert.deepEqual(completedCoursesForGroup(group, rows).map((c) => [c.code, c.letter_grade]), [['ET1000', 'B'], ['ET0900', 'A']]);
});
