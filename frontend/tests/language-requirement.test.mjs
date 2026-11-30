import assert from 'node:assert/strict';
import test from 'node:test';
import { languageRequirement } from '../src/languageRequirement.js';

test('K65 to K67 standard programs need TOEIC 500 (QĐ 119/2021)', () => {
  for (const className of ['Điện tử 01 - K65', 'điện tử 02 - k67']) {
    const rule = languageRequirement({ class_name: className });
    assert.equal(rule.label, 'TOEIC ≥ 500', className);
    assert.match(rule.source, /QĐ 119/);
  }
});

test('K70 needs level 3 (B1) in both languages', () => {
  assert.equal(languageRequirement({ class_name: 'Điện tử 01 - K70' }).label, 'Bậc 3 (B1)');
  assert.equal(languageRequirement({ class_name: 'Điện tử 01 - K70' }, 'en').label, 'Level 3 (B1)');
});

test('unverified cohorts show no threshold', () => {
  for (const info of [{ class_name: 'Điện tử - K68' }, { class_name: 'Điện tử - K71' }, {}]) {
    assert.equal(languageRequirement(info), null);
  }
});

test('cohort falls back to the student ID year', () => {
  assert.equal(languageRequirement({ student_id: '20220001' }).label, 'TOEIC ≥ 500');
});
