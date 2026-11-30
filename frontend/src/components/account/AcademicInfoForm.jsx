import React, { useEffect, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../../api';
import { useSupportedPrograms } from './supportedPrograms';

/**
 * Sửa lớp và CTĐT nhập nhầm lúc đăng ký. Phiên bản CTĐT do backend suy từ khóa
 * trong tên lớp (K67 → 2022) nên không có ô riêng.
 */
export default function AcademicInfoForm({ summary, language, onProfileUpdated, onImportTranscript, onShowToast }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const programs = useSupportedPrograms(summary.programCode, summary.programName);
  const [form, setForm] = useState({ className: summary.className, programCode: summary.programCode });
  const [status, setStatus] = useState({ state: 'idle', message: '' });

  useEffect(() => {
    setForm({ className: summary.className, programCode: summary.programCode });
    setStatus({ state: 'idle', message: '' });
  }, [summary.className, summary.programCode]);

  const className = form.className.trim().replace(/\s+/g, ' ');
  const isDirty = className !== summary.className || form.programCode !== summary.programCode;
  const isSaving = status.state === 'saving';

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!/\bK\d{2}\b/i.test(className)) {
      setStatus({ state: 'error', message: t('Tên lớp cần có khóa, ví dụ: Điện tử 03 - K68.', 'Class must include the cohort, e.g. Điện tử 03 - K68.') });
      return;
    }
    setStatus({ state: 'saving', message: '' });
    try {
      const response = await apiFetch(apiUrl('/api/student/profile/academic'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ class_name: className, program_code: form.programCode }),
      });
      if (!response.ok) {
        setStatus({ state: 'error', message: await readError(response, t('Không lưu được thông tin đào tạo.', 'Could not save.')) });
        return;
      }
      onProfileUpdated?.(await response.json());
      setStatus({ state: 'idle', message: '' });
      onShowToast?.(t('Đã cập nhật lớp và CTĐT', 'Class and program updated'));
    } catch {
      setStatus({ state: 'error', message: t('Không kết nối được máy chủ.', 'Could not reach the server.') });
    }
  };

  return (
    <form className="settings-section" onSubmit={handleSubmit}>
      <h3>{t('Thông tin đào tạo', 'Academic record')}</h3>
      <div className="settings-grid-2">
        <div className="settings-field">
          <label htmlFor="settings-class">{t('Lớp', 'Class')}</label>
          <input
            id="settings-class"
            className="settings-input"
            value={form.className}
            maxLength={60}
            onChange={(event) => setForm({ ...form, className: event.target.value })}
            placeholder={t('Ví dụ: Điện tử 03 - K68', 'e.g. Điện tử 03 - K68')}
          />
        </div>
        <div className="settings-field">
          <label htmlFor="settings-program">{t('CTĐT', 'Program')}</label>
          <select
            id="settings-program"
            className="settings-input"
            value={form.programCode}
            onChange={(event) => setForm({ ...form, programCode: event.target.value })}
          >
            {programs.map((program) => (
              <option key={program.code} value={program.code}>{program.code} – {program.name}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="settings-field__hint settings-grid-note">
        {t(
          `Phiên bản CTĐT tự xác định theo khóa trong tên lớp. Đang dùng: ${summary.programCode || '—'} · ${summary.curriculumVersion || '—'}.`,
          `The curriculum version follows the cohort in the class name. Current: ${summary.programCode || '—'} · ${summary.curriculumVersion || '—'}.`,
        )}
      </p>
      <div className="settings-actions settings-actions--split">
        <button type="button" className="settings-button" onClick={onImportTranscript}>
          <Upload size={15} aria-hidden="true" />
          {t('Nhập lại bảng điểm', 'Re-import transcript')}
        </button>
        <div className="settings-actions__end">
          {status.message && (
            <span className={`settings-status${status.state === 'error' ? ' is-error' : ''}`} role="status">{status.message}</span>
          )}
          <button type="submit" className="settings-button settings-button--primary" disabled={!isDirty || isSaving}>
            {isSaving && <Loader2 size={15} className="spin" aria-hidden="true" />}
            {isSaving ? t('Đang lưu…', 'Saving…') : t('Lưu', 'Save')}
          </button>
        </div>
      </div>
    </form>
  );
}
