import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../../api';

const STUDENT_ID_RE = /^[0-9]{8}$/;

/**
 * Đổi MSSV nhập nhầm lúc đăng ký. Cần mật khẩu hiện tại; sau khi đổi, mọi phiên
 * bị thu hồi và sinh viên đăng nhập lại bằng MSSV mới.
 */
export default function StudentIdForm({ studentId, language, onStudentIdChanged }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ newId: '', password: '' });
  const [status, setStatus] = useState({ state: 'idle', message: '' });
  const isSaving = status.state === 'saving';

  const close = () => {
    setOpen(false);
    setForm({ newId: '', password: '' });
    setStatus({ state: 'idle', message: '' });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const newId = form.newId.trim();
    if (!STUDENT_ID_RE.test(newId)) {
      setStatus({ state: 'error', message: t('MSSV gồm đúng 8 chữ số.', 'Student ID must be exactly 8 digits.') });
      return;
    }
    if (newId === studentId) {
      setStatus({ state: 'error', message: t('MSSV mới trùng với MSSV hiện tại.', 'Same as the current student ID.') });
      return;
    }
    setStatus({ state: 'saving', message: '' });
    try {
      const response = await apiFetch(apiUrl('/api/auth/student-id'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_student_id: newId, password: form.password }),
      });
      if (!response.ok) {
        setStatus({ state: 'error', message: await readError(response, t('Không đổi được MSSV.', 'Could not change the student ID.')) });
        return;
      }
      onStudentIdChanged?.(newId);
    } catch {
      setStatus({ state: 'error', message: t('Không kết nối được máy chủ.', 'Could not reach the server.') });
    }
  };

  return (
    <section className="settings-id-card" aria-label={t('Mã số sinh viên', 'Student ID')}>
      <div className="settings-id-card__row">
        <div className="settings-id-card__meta">
          <span className="settings-id-card__label">{t('Mã số sinh viên', 'Student ID')}</span>
          <strong className="settings-mono">{studentId || '—'}</strong>
        </div>
        {!open && (
          <button type="button" className="settings-button" onClick={() => setOpen(true)}>
            {t('Đổi MSSV', 'Change ID')}
          </button>
        )}
      </div>

      {open && (
        <form className="settings-id-card__form" onSubmit={handleSubmit}>
          <p className="settings-hint">
            {t(
              'Chỉ dùng khi nhập nhầm MSSV lúc đăng ký. Hồ sơ, bảng điểm và lịch sử chat được chuyển sang MSSV mới; bạn sẽ được đăng xuất và đăng nhập lại bằng MSSV mới.',
              'Only for a student ID mistyped at sign-up. Your profile, transcript and chats move to the new ID; you will be signed out and sign in with the new ID.',
            )}
          </p>
          <div className="settings-grid-2">
            <div className="settings-field">
              <label htmlFor="settings-new-id">{t('MSSV mới', 'New student ID')}</label>
              <input
                id="settings-new-id"
                className="settings-input"
                inputMode="numeric"
                maxLength={8}
                autoComplete="off"
                value={form.newId}
                onChange={(event) => setForm({ ...form, newId: event.target.value.replace(/\D/g, '') })}
                required
              />
            </div>
            <div className="settings-field">
              <label htmlFor="settings-id-password">{t('Mật khẩu hiện tại', 'Current password')}</label>
              <input
                id="settings-id-password"
                type="password"
                className="settings-input"
                autoComplete="current-password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                required
              />
            </div>
          </div>
          <div className="settings-actions">
            {status.message && (
              <span className={`settings-status${status.state === 'error' ? ' is-error' : ''}`} role="status">{status.message}</span>
            )}
            <button type="button" className="settings-button" onClick={close} disabled={isSaving}>
              {t('Huỷ', 'Cancel')}
            </button>
            <button type="submit" className="settings-button settings-button--danger" disabled={isSaving}>
              {isSaving && <Loader2 size={15} className="spin" aria-hidden="true" />}
              {isSaving ? t('Đang đổi…', 'Changing…') : t('Đổi MSSV', 'Change ID')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
