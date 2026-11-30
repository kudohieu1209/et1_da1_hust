import assert from 'node:assert/strict';
import test from 'node:test';
import { withGeneralEducation } from '../src/curriculumGroups.js';

const block = (name, earned, required, extra = {}) => ({
  group_id: name, name, earned_credits: earned, required_credits: required, is_complete: earned >= required, ...extra,
});

const ET1_2022 = [
  block('Lý luận chính trị + Pháp luật đại cương', 13, 13),
  block('Khối kiến thức Toán và Khoa học cơ bản', 32, 32),
  block('Cơ sở và cốt lõi ngành', 45, 52),
  { type: 'ONE_OF_GROUPS', name: 'Module tự chọn', earned_credits: 0, required_credits: 15, is_complete: false, options: [] },
];

test('the two general blocks become one "Đại cương" row in place', () => {
  const rows = withGeneralEducation(ET1_2022);
  assert.deepEqual(rows.map((row) => row.name), ['Đại cương', 'Cơ sở và cốt lõi ngành', 'Module tự chọn']);
  const general = rows[0];
  assert.equal(general.earned_credits, 45);
  assert.equal(general.required_credits, 45);
  assert.equal(general.is_complete, true);
  assert.equal(general.children.length, 2);
});

test('2023 block names are recognised too', () => {
  const rows = withGeneralEducation([
    block('Toán và Khoa học cơ bản', 30, 32),
    block('Lý luận chính trị & Pháp luật', 13, 13),
  ], 'General education');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'General education');
});

test('surplus in one block does not hide a deficit in the other', () => {
  const [general] = withGeneralEducation([
    block('Lý luận chính trị + Pháp luật đại cương', 10, 13),
    block('Khối kiến thức Toán và Khoa học cơ bản', 35, 32),
  ]);
  assert.equal(general.earned_credits, 42);
  assert.equal(general.is_complete, false);
});

test('groups are left untouched when either block is missing', () => {
  const groups = [block('Toán và Khoa học cơ bản', 32, 32), block('Cơ sở và cốt lõi ngành', 45, 52)];
  assert.equal(withGeneralEducation(groups), groups);
  assert.deepEqual(withGeneralEducation(undefined), []);
});
