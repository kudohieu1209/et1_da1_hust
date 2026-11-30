import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTranscriptLookup,
  classifyCourseStatus,
  organizeCurriculumGroups,
  summarizeCurriculum,
  summarizeGroup,
} from '../src/curriculumProgress.js';

test('buildTranscriptLookup prioritizes passed retakes and highest grade, ignoring case and spacing', () => {
  const lookup = buildTranscriptLookup([
    { code: 'et4230', letter_grade: 'F', numeric_grade: 0, is_passed: false },
    { code: ' ET4230 ', letter_grade: 'B+', numeric_grade: 3.5, is_passed: true },
    { code: 'MI1111', letter_grade: 'C', numeric_grade: 2.0, is_passed: true },
    { code: 'mi1111', letter_grade: 'A', numeric_grade: 4.0, is_passed: true },
    { code: 'PH1111', letter_grade: 'F', numeric_grade: 0, is_passed: false },
  ]);

  assert.deepEqual(
    classifyCourseStatus({ code: 'ET4230' }, lookup),
    { status: 'passed', letterGrade: 'B+' }
  );
  assert.deepEqual(
    classifyCourseStatus({ code: 'MI1111' }, lookup),
    { status: 'passed', letterGrade: 'A' }
  );
  assert.deepEqual(
    classifyCourseStatus({ code: 'PH1111' }, lookup),
    { status: 'failed', letterGrade: 'F' }
  );
  assert.deepEqual(
    classifyCourseStatus({ code: 'ET3220' }, lookup),
    { status: 'unlearned', letterGrade: '' }
  );
});

test('organizeCurriculumGroups orders core, module, and non-credit sections logically without dropping groups', () => {
  const rawGroups = [
    { name: 'Thực tập và ĐATN', kind: 'block', counts_toward_degree: true, required_credits: 8, courses: [{ code: 'ET4900', credits: 6 }] },
    { name: 'Tự chọn GDTC C', kind: 'block', counts_toward_degree: false, required_credits: null, courses: [{ code: 'PE2101', credits: 0 }] },
    { name: 'Mô đun 2', kind: 'module', counts_toward_degree: true, required_credits: 15, courses: [{ code: 'ET4070', credits: 3 }] },
    { name: 'Khối kiến thức Toán và Khoa học cơ bản', kind: 'block', counts_toward_degree: true, required_credits: 32, courses: [{ code: 'MI1111', credits: 4 }] },
    { name: 'Lý luận chính trị + Pháp luật đại cương', kind: 'block', counts_toward_degree: true, required_credits: 13, courses: [{ code: 'SSH1111', credits: 3 }] },
    { name: 'Cơ sở và cốt lõi ngành', kind: 'block', counts_toward_degree: true, required_credits: 52, courses: [{ code: 'ET2050', credits: 3 }] },
    { name: 'Mô đun 1', kind: 'module', counts_toward_degree: true, required_credits: 15, courses: [{ code: 'ET4361', credits: 3 }] },
  ];

  const { sections, flatGroups } = organizeCurriculumGroups(rawGroups);
  assert.equal(flatGroups.length, rawGroups.length);
  assert.deepEqual(sections.map(s => s.id), ['core', 'module', 'non_credit']);
  assert.deepEqual(
    sections[0].groups.map(g => g.name),
    [
      'Lý luận chính trị + Pháp luật đại cương',
      'Khối kiến thức Toán và Khoa học cơ bản',
      'Cơ sở và cốt lõi ngành',
      'Thực tập và ĐATN',
    ]
  );
  assert.deepEqual(sections[1].groups.map(g => g.name), ['Mô đun 1', 'Mô đun 2']);
  assert.equal(sections[1].groups[0].defaultCollapsed, true);
  assert.equal(sections[2].groups[0].defaultCollapsed, true);
  assert.equal(sections[0].groups[0].defaultCollapsed, false);
});

test('summarizeGroup and summarizeCurriculum compute credits and deduplicate shared courses', () => {
  const lookup = buildTranscriptLookup([
    { code: 'MI1111', letter_grade: 'A', numeric_grade: 4.0, is_passed: true },
    { code: 'PH1111', letter_grade: 'F', numeric_grade: 0, is_passed: false },
  ]);

  const group = {
    name: 'Toán & KHCB',
    required_credits: 7,
    courses: [
      { code: 'MI1111', credits: 4 },
      { code: 'PH1111', credits: 3 },
      { code: 'MI1121', credits: 4 },
    ],
  };

  assert.deepEqual(summarizeGroup(group, lookup), {
    totalCourses: 3,
    passedCourses: 1,
    failedCourses: 1,
    unlearnedCourses: 1,
    earnedCredits: 4,
    requiredCredits: 7,
    isComplete: false,
  });

  const summary = summarizeCurriculum([
    group,
    { name: 'Khối trùng mã', courses: [{ code: 'MI1111', credits: 4 }] },
  ], lookup);

  assert.deepEqual(summary, {
    totalCourses: 3,
    passedCourses: 1,
    failedCourses: 1,
    unlearnedCourses: 1,
  });
});
