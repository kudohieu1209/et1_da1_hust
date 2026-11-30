/**
 * Pure curriculum progress & grouping helpers for ProgramsTab.
 * No React dependencies so Node unit tests can import directly.
 */

const FAILING_GRADES = new Set(['F', 'W', 'I']);

export function normalizeCourseCode(code) {
  return String(code || '').trim().toUpperCase();
}

function isPassedTranscriptRow(row) {
  if (!row || typeof row !== 'object') return false;
  if (typeof row.is_passed === 'boolean') return row.is_passed;
  const letter = String(row.letter_grade || '').trim().toUpperCase();
  if (!letter) return false;
  return !FAILING_GRADES.has(letter);
}

/**
 * Maps normalized course codes to their best transcript outcome.
 * Passed attempts beat failed attempts; within the same status, higher numeric grade wins.
 */
export function buildTranscriptLookup(transcript = []) {
  const lookup = new Map();
  if (!Array.isArray(transcript)) return lookup;

  for (const row of transcript) {
    const code = normalizeCourseCode(row?.code);
    if (!code) continue;

    const passed = isPassedTranscriptRow(row);
    const letterGrade = String(row?.letter_grade || '').trim();
    const numericGrade = Number.isFinite(Number(row?.numeric_grade))
      ? Number(row.numeric_grade)
      : null;
    const credits = Number.isFinite(Number(row?.credits)) ? Number(row.credits) : 0;

    const candidate = {
      status: passed ? 'passed' : 'failed',
      letterGrade,
      numericGrade,
      credits,
    };

    const existing = lookup.get(code);
    if (!existing) {
      lookup.set(code, candidate);
      continue;
    }

    if (candidate.status === 'passed' && existing.status !== 'passed') {
      lookup.set(code, candidate);
      continue;
    }

    if (candidate.status === existing.status) {
      const candNum = candidate.numericGrade ?? -1;
      const existNum = existing.numericGrade ?? -1;
      if (candNum > existNum || (!existing.letterGrade && candidate.letterGrade)) {
        lookup.set(code, candidate);
      }
    }
  }

  return lookup;
}

export function classifyCourseStatus(course, lookup) {
  const code = normalizeCourseCode(course?.code);
  if (code && lookup instanceof Map && lookup.has(code)) {
    const match = lookup.get(code);
    return {
      status: match.status,
      letterGrade: match.letterGrade || '',
    };
  }
  return { status: 'unlearned', letterGrade: '' };
}

function classifySection(group) {
  const name = String(group?.name || '');
  if (group?.kind === 'module' || /^mô\s*đun|^module\b/i.test(name)) {
    return 'module';
  }
  if (
    group?.counts_toward_degree === false ||
    /(thể chất|quốc phòng|tiếng anh|ngoại ngữ|gdtc|gdqp)/i.test(name)
  ) {
    return 'non_credit';
  }
  return 'core';
}

function sortRankForGroup(group, section, originalIndex) {
  const name = String(group?.name || '').toLocaleLowerCase('vi');

  if (section === 'module') {
    const numMatch = name.match(/(?:mô\s*đun|module)\s*(\d+)/i);
    return (numMatch ? Number(numMatch[1]) * 10 : 900) + originalIndex * 0.01;
  }

  if (section === 'non_credit') {
    if (name.includes('tiếng anh') || name.includes('ngoại ngữ')) return 10 + originalIndex * 0.01;
    if (name.includes('quốc phòng')) return 20 + originalIndex * 0.01;
    if (name.includes('giáo dục thể chất')) return 30 + originalIndex * 0.01;
    if (name.includes('tự chọn') || name.includes('gdtc')) return 40 + originalIndex * 0.01;
    return 50 + originalIndex * 0.01;
  }

  if (name.includes('lý luận chính trị') || name.includes('pháp luật') || name.includes('đại cương')) {
    return 10 + originalIndex * 0.01;
  }
  if (name.includes('toán') || name.includes('khoa học cơ bản')) {
    return 20 + originalIndex * 0.01;
  }
  if (name.includes('cơ sở') || name.includes('cốt lõi ngành')) {
    return 30 + originalIndex * 0.01;
  }
  if (name.includes('bổ trợ')) {
    return 40 + originalIndex * 0.01;
  }
  if (name.includes('tự chọn')) {
    return 50 + originalIndex * 0.01;
  }
  if (name.includes('thực tập') || name.includes('tốt nghiệp') || name.includes('đatn') || name.includes('nghiên cứu')) {
    return 60 + originalIndex * 0.01;
  }
  return 55 + originalIndex * 0.01;
}

function shouldCollapseByDefault(group, section) {
  if (section === 'module') return true;
  if (section === 'non_credit') {
    const name = String(group?.name || '');
    return /(tự chọn|gdtc\s+[a-z])/i.test(name) || (group?.courses?.length || 0) >= 8;
  }
  return false;
}

/**
 * Organizes curriculum groups into natural academic sections without modifying courses.
 */
export function organizeCurriculumGroups(groups = []) {
  if (!Array.isArray(groups)) {
    return { sections: [], flatGroups: [] };
  }

  const buckets = {
    core: [],
    module: [],
    non_credit: [],
  };

  groups.forEach((group, originalIndex) => {
    const section = classifySection(group);
    const enriched = {
      ...group,
      id: `group-${originalIndex}`,
      section,
      sortRank: sortRankForGroup(group, section, originalIndex),
      defaultCollapsed: shouldCollapseByDefault(group, section),
      courses: Array.isArray(group?.courses) ? group.courses : [],
    };
    buckets[section].push(enriched);
  });

  const orderedSectionIds = ['core', 'module', 'non_credit'];
  const sections = [];
  const flatGroups = [];

  for (const sectionId of orderedSectionIds) {
    if (!buckets[sectionId].length) continue;
    const sorted = [...buckets[sectionId]].sort((a, b) => a.sortRank - b.sortRank);
    sections.push({ id: sectionId, groups: sorted });
    flatGroups.push(...sorted);
  }

  return { sections, flatGroups };
}

export function summarizeGroup(group, lookup) {
  const courses = Array.isArray(group?.courses) ? group.courses : [];
  const seenCodes = new Set();
  let totalCourses = 0;
  let passedCourses = 0;
  let failedCourses = 0;
  let unlearnedCourses = 0;
  let earnedCredits = 0;

  for (const course of courses) {
    const code = normalizeCourseCode(course?.code);
    if (code) {
      if (seenCodes.has(code)) continue;
      seenCodes.add(code);
    }
    totalCourses += 1;
    const status = classifyCourseStatus(course, lookup).status;
    if (status === 'passed') {
      passedCourses += 1;
      const cr = Number(course?.credits);
      if (Number.isFinite(cr) && cr > 0) {
        earnedCredits += cr;
      }
    } else if (status === 'failed') {
      failedCourses += 1;
    } else {
      unlearnedCourses += 1;
    }
  }

  const requiredCredits =
    group?.required_credits != null && Number.isFinite(Number(group.required_credits))
      ? Number(group.required_credits)
      : null;

  const isComplete =
    requiredCredits != null && requiredCredits > 0
      ? earnedCredits >= requiredCredits
      : totalCourses > 0 && passedCourses === totalCourses;

  return {
    totalCourses,
    passedCourses,
    failedCourses,
    unlearnedCourses,
    earnedCredits,
    requiredCredits,
    isComplete,
  };
}

export function summarizeCurriculum(groups = [], lookup) {
  const seenCodes = new Set();
  let totalCourses = 0;
  let passedCourses = 0;
  let failedCourses = 0;
  let unlearnedCourses = 0;

  for (const group of groups) {
    for (const course of group?.courses || []) {
      const code = normalizeCourseCode(course?.code);
      const dedupeKey = code || `${group?.name || ''}:${course?.name || ''}`;
      if (seenCodes.has(dedupeKey)) continue;
      seenCodes.add(dedupeKey);

      totalCourses += 1;
      const status = classifyCourseStatus(course, lookup).status;
      if (status === 'passed') passedCourses += 1;
      else if (status === 'failed') failedCourses += 1;
      else unlearnedCourses += 1;
    }
  }

  return {
    totalCourses,
    passedCourses,
    failedCourses,
    unlearnedCourses,
  };
}
