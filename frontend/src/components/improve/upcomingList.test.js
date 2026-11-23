import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesCourseQuery, sortUpcomingCourses } from './upcomingList.js';

const course = (code, extra = {}) => ({ code, name: code, source: 'curriculum', is_compulsory: true, ...extra });

test('sorts current term first, then compulsory by suggested semester, then electives', () => {
  const input = [
    course('EL1', { is_compulsory: false, suggested_semester: 5 }),
    course('C8', { suggested_semester: 8 }),
    course('NOSEM'),
    course('TERM', { source: 'current_term' }),
    course('C6', { suggested_semester: 6 }),
  ];

  const codes = sortUpcomingCourses(input).map(c => c.code);

  assert.deepEqual(codes, ['TERM', 'C6', 'C8', 'NOSEM', 'EL1']);
});

test('sorting does not mutate the input array', () => {
  const input = [course('B', { suggested_semester: 2 }), course('A', { suggested_semester: 1 })];

  sortUpcomingCourses(input);

  assert.deepEqual(input.map(c => c.code), ['B', 'A']);
});

test('matches code or name, ignoring case and Vietnamese diacritics', () => {
  const os = course('ET4291', { name: 'Hệ điều hành' });

  assert.equal(matchesCourseQuery(os, 'et4291'), true);
  assert.equal(matchesCourseQuery(os, 'he dieu'), true);
  assert.equal(matchesCourseQuery(os, 'Điều Hành'), true);
  assert.equal(matchesCourseQuery(os, 'truyen so lieu'), false);
});

test('empty or blank query matches everything', () => {
  assert.equal(matchesCourseQuery(course('X'), ''), true);
  assert.equal(matchesCourseQuery(course('X'), '   '), true);
});

test('đ is folded to d', () => {
  assert.equal(matchesCourseQuery(course('ET4010', { name: 'Đồ án thiết kế II' }), 'do an'), true);
});
