import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStudentSummary, cohortLabel } from '../src/components/account/studentSummary.js';

test('cohort comes from the class name first', () => {
  assert.equal(cohortLabel({ class_name: 'Điện tử 03 - k68', student_id: '20220001' }), 'K68');
});

test('cohort falls back to the student name, then the student ID year', () => {
  assert.equal(cohortLabel({ student_name: 'Sinh viên demo K67' }), 'K67');
  assert.equal(cohortLabel({ student_id: '20220001' }), 'K67');
  assert.equal(cohortLabel({ student_id: '20251234' }), 'K70');
});

test('unknown cohort stays empty instead of guessing', () => {
  assert.equal(cohortLabel({}), '');
  assert.equal(cohortLabel({ student_id: '12345678' }), '');
});

test('student summary exposes the cohort next to the program', () => {
  const summary = buildStudentSummary({ info: { program_code: 'ET1', student_id: '20220001' } }, null);
  assert.equal(summary.programCode, 'ET1');
  assert.equal(summary.cohort, 'K67');
});
