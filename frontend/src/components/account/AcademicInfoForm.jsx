import React from 'react';
import { ChevronDown } from 'lucide-react';
import { useSupportedPrograms } from './supportedPrograms';

/**
 * Các trường lớp và CTĐT nhập nhầm lúc đăng ký (hiển thị trong form Hồ sơ hợp nhất).
 * Phiên bản CTĐT do backend suy từ khóa trong tên lớp (K67 → 2022).
 */
export default function AcademicInfoForm({ summary, value, onChange, language }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const programs = useSupportedPrograms(summary.programCode, summary.programName);
  const activeVersion = `${summary.programCode || '—'} · ${summary.curriculumVersion || '—'}`;

  return (
    <div className="settings-profile-shell__section settings-profile-academic">
      <h3 className="settings-card-heading">{t('Thông tin đào tạo', 'Academic record')}</h3>
      <div className="settings-grid-academic">
        <div className="settings-field">
          <label htmlFor="settings-class">{t('Lớp', 'Class')}</label>
          <input
            id="settings-class"
            className="settings-input"
            value={value.className}
            maxLength={60}
            onChange={(event) => onChange({ ...value, className: event.target.value })}
            placeholder={t('Ví dụ: Điện tử 03 - K68', 'e.g. Điện tử 03 - K68')}
          />
        </div>
        <div className="settings-field">
          <label htmlFor="settings-program">{t('CTĐT', 'Program')}</label>
          <div className="settings-select-wrap">
            <select
              id="settings-program"
              className="settings-input settings-select"
              value={value.programCode}
              onChange={(event) => onChange({ ...value, programCode: event.target.value })}
            >
              {programs.map((program) => (
                <option key={program.code} value={program.code}>{program.code} – {program.name}</option>
              ))}
            </select>
            <ChevronDown size={15} className="settings-select-chevron" aria-hidden="true" />
          </div>
        </div>
      </div>
      <p className="settings-field__hint settings-grid-note">
        {t(
          'Phiên bản CTĐT tự xác định theo khóa trong tên lớp. Đang dùng: ',
          'The curriculum version follows the cohort in the class name. Current: ',
        )}
        <strong className="settings-inline-strong">{activeVersion}</strong>.
      </p>
    </div>
  );
}
