import { cohortLabel } from './components/account/studentSummary.js';

/**
 * Chuẩn tiếng Anh khi xét tốt nghiệp của CTĐT chuẩn, theo khóa. Chỉ ghi các
 * khóa đã đối chiếu với văn bản gốc; khóa khác trả về null để giao diện không
 * hiện con số chưa kiểm chứng.
 */
export const LANGUAGE_RULES = Object.freeze([
  {
    from: 65,
    to: 67,
    vi: 'TOEIC ≥ 500',
    en: 'TOEIC ≥ 500',
    source: 'QĐ 119/QĐ-ĐHBK-ĐT, Phụ lục 3',
  },
  {
    from: 70,
    to: 70,
    vi: 'Bậc 3 (B1)',
    en: 'Level 3 (B1)',
    source: 'QĐ 10728/QĐ-ĐHBK, Bảng 3.2',
  },
]);

/**
 * @param {Record<string, any>} info student_info (class_name, student_name, student_id)
 * @param {string} language 'vi' or 'en'
 * @returns {{ label: string, source: string } | null}
 */
export function languageRequirement(info, language = 'vi') {
  const cohort = Number(cohortLabel(info).slice(1));
  const rule = LANGUAGE_RULES.find(({ from, to }) => cohort >= from && cohort <= to);
  if (!rule) return null;
  return { label: language === 'vi' ? rule.vi : rule.en, source: rule.source };
}
