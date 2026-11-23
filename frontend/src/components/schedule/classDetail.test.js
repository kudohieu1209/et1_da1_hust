import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classSessions, compactWeeks, safeOnlineLink, sessionCount, splitLecturers } from './classDetail.js';

const rec = (extra) => ({ course_code: 'ET4291', class_code: '173875', day_of_week: 3, start_period: 1, ...extra });

test('groups every session of the same class, ordered by day then period', () => {
  const classes = [
    rec({ id: 'b', day_of_week: 5 }),
    rec({ id: 'other', class_code: '999999' }),
    rec({ id: 'a', day_of_week: 3 }),
    rec({ id: 'c', day_of_week: 5, start_period: null, time_str: '06:45 - 09:10' }),
  ];

  const ids = classSessions(classes, rec({ id: 'a' })).map(r => r.id);

  assert.deepEqual(ids, ['a', 'b', 'c']);
});

test('a record without class code only matches itself', () => {
  const lone = rec({ id: 'x', class_code: '' });

  assert.deepEqual(classSessions([lone, rec({ id: 'y', class_code: '' })], lone).map(r => r.id), ['x']);
});

test('counts sessions from the weeks string', () => {
  assert.equal(sessionCount('2-9,11-18'), 16);
  assert.equal(sessionCount('2,3,4,5,6,7,8,9,11,12'), 10);
  assert.equal(sessionCount(''), null);
  assert.equal(sessionCount('không rõ'), null);
});

test('compacts week lists into ranges', () => {
  assert.equal(compactWeeks('2,3,4,5,6,7,8,9,11,12'), '2-9, 11-12');
  assert.equal(compactWeeks('1, 3, 5'), '1, 3, 5');
  assert.equal(compactWeeks('kỳ hè'), 'kỳ hè');
});

test('splits lecturer lists on commas, semicolons and line breaks', () => {
  assert.deepEqual(splitLecturers('Phạm Thanh Hải, Phạm Văn Tiến'), ['Phạm Thanh Hải', 'Phạm Văn Tiến']);
  assert.deepEqual(splitLecturers('A;B\nC'), ['A', 'B', 'C']);
  assert.deepEqual(splitLecturers(''), []);
});

test('only http(s) online links are clickable', () => {
  assert.equal(safeOnlineLink(' https://teams.microsoft.com/l/x '), 'https://teams.microsoft.com/l/x');
  assert.equal(safeOnlineLink('javascript:alert(1)'), null);
  assert.equal(safeOnlineLink('teams.microsoft.com/x'), null);
  assert.equal(safeOnlineLink(''), null);
});
