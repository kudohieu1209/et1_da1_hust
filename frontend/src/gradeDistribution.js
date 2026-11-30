/**
 * Tín chỉ theo điểm chữ cho biểu đồ cột ở thẻ Tổng quan. Chỉ tính học phần có
 * tín chỉ (GDTC 0 TC không vào biểu đồ); F chỉ hiện khi sinh viên có môn trượt.
 *
 * tone: mọi cột dùng đỏ thương hiệu; riêng F dùng màu cảnh báo để lỗ hổng nổi bật.
 */
export const GRADE_BUCKETS = Object.freeze([
  { id: 'A', label: 'A/A+', grades: ['A+', 'A'], tone: 'brand' },
  { id: 'B+', label: 'B+', grades: ['B+'], tone: 'brand' },
  { id: 'B', label: 'B', grades: ['B'], tone: 'brand' },
  { id: 'C+', label: 'C+', grades: ['C+'], tone: 'brand' },
  { id: 'C', label: 'C', grades: ['C'], tone: 'brand' },
  { id: 'D+', label: 'D+', grades: ['D+'], tone: 'brand' },
  { id: 'D', label: 'D', grades: ['D'], tone: 'brand' },
  { id: 'F', label: 'F', grades: ['F'], tone: 'fail', hideWhenEmpty: true },
]);

const BUCKET_OF_GRADE = new Map(GRADE_BUCKETS.flatMap((bucket) => bucket.grades.map((grade) => [grade, bucket.id])));

/**
 * @param {{ letter_grade?: string, credits?: number }[]} transcript
 * @returns {{ id: string, label: string, tone: string, credits: number, percent: number }[]}
 */
export function gradeDistribution(transcript = []) {
  const credits = new Map(GRADE_BUCKETS.map((bucket) => [bucket.id, 0]));
  for (const row of transcript || []) {
    const bucket = BUCKET_OF_GRADE.get(String(row?.letter_grade || '').trim().toUpperCase());
    const value = Number(row?.credits) || 0;
    if (bucket && value > 0) credits.set(bucket, credits.get(bucket) + value);
  }
  const total = [...credits.values()].reduce((sum, value) => sum + value, 0);
  return GRADE_BUCKETS
    .filter((bucket) => !(bucket.hideWhenEmpty && credits.get(bucket.id) === 0))
    .map((bucket) => ({
      id: bucket.id,
      label: bucket.label,
      tone: bucket.tone,
      credits: credits.get(bucket.id),
      percent: total > 0 ? Math.round((credits.get(bucket.id) / total) * 100) : 0,
    }));
}
