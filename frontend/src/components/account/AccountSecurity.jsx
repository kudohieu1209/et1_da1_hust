import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, LogOut } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../../api';

const MIN_PASSWORD_LENGTH = 8;
const EMPTY = { current: '', next: '', confirm: '' };

function PasswordField({ id, value, onChange, autoComplete, language }) {
  const [visible, setVisible] = useState(false);
  const toggleLabel = language === 'vi'
    ? (visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu')
    : (visible ? 'Hide password' : 'Show password');
  return (
    <div className="settings-password">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        className="settings-input"
        autoComplete={autoComplete}
        value={value}
        onChange={onChange}
        required
      />
      <button
        type="button"
        className="settings-password__toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={toggleLabel}
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

/** Tab "Tài khoản": đổi mật khẩu và đăng xuất. */
export default function AccountSecurity({ account, language, onPasswordChanged, onLogout }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [form, setForm] = useState(EMPTY);
  const [status, setStatus] = useState({ state: 'idle', message: '' });
  const isSaving = status.state === 'saving';

  const setField = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (form.next.length < MIN_PASSWORD_LENGTH) {
      setStatus({ state: 'error', message: t(`Mật khẩu mới cần ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`, `New password needs ${MIN_PASSWORD_LENGTH}+ characters.`) });
      return;
    }
    if (form.next !== form.confirm) {
      setStatus({ state: 'error', message: t('Mật khẩu nhập lại không khớp.', 'Passwords do not match.') });
      return;
    }
    setStatus({ state: 'saving', message: '' });
    try {
      const response = await apiFetch(apiUrl('/api/auth/password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: form.current, new_password: form.next }),
      });
      if (!response.ok) {
        setStatus({ state: 'error', message: await readError(response, t('Không đổi được mật khẩu.', 'Could not change password.')) });
        return;
      }
      setForm(EMPTY);
      // Backend thu hồi mọi phiên (kể cả phiên này) sau khi đổi mật khẩu.
      onPasswordChanged?.();
    } catch {
      setStatus({ state: 'error', message: t('Không kết nối được máy chủ.', 'Could not reach the server.') });
    }
  };

  return (
    <>
      {/* Danh tính và đăng xuất trên cùng một thẻ: hai việc của cùng một phiên. */}
      <section className="settings-section">
        <div className="settings-account-card">
          <div className="settings-account-card__id">
            <span className="settings-account-card__label">MSSV</span>
            <strong>{account?.student_id || '—'}</strong>
            {account?.is_demo && <span className="settings-account-card__tag">{t('Demo', 'Demo')}</span>}
          </div>
          <button type="button" className="settings-button settings-button--danger" onClick={onLogout}>
            <LogOut size={15} aria-hidden="true" />
            {t('Đăng xuất', 'Log out')}
          </button>
        </div>
      </section>

      <form className="settings-section" onSubmit={handleSubmit}>
        <h3>{t('Đổi mật khẩu', 'Change password')}</h3>
        <p className="settings-hint">
          {t('Sau khi đổi, mọi thiết bị đều bị đăng xuất và bạn cần đăng nhập lại.', 'All devices are signed out after the change.')}
        </p>
        <div className="settings-fields settings-fields--password">
          <div className="settings-field settings-field--full">
            <label htmlFor="password-current">{t('Mật khẩu hiện tại', 'Current password')}</label>
            <PasswordField id="password-current" autoComplete="current-password" value={form.current} onChange={setField('current')} language={language} />
          </div>
          <div className="settings-field">
            <label htmlFor="password-new">{t('Mật khẩu mới', 'New password')}</label>
            <PasswordField id="password-new" autoComplete="new-password" value={form.next} onChange={setField('next')} language={language} />
          </div>
          <div className="settings-field">
            <label htmlFor="password-confirm">{t('Nhập lại mật khẩu mới', 'Confirm new password')}</label>
            <PasswordField id="password-confirm" autoComplete="new-password" value={form.confirm} onChange={setField('confirm')} language={language} />
          </div>
          <small className="settings-field__hint settings-field--full">
            {t('Tối thiểu 8 ký tự, không chứa MSSV và tránh mật khẩu phổ biến.', 'At least 8 characters, without your student ID or common passwords.')}
          </small>
        </div>
        <div className="settings-actions">
          {status.message && (
            <span className={`settings-status${status.state === 'error' ? ' is-error' : ''}`} role="status">
              {status.message}
            </span>
          )}
          <button type="submit" className="settings-button settings-button--primary" disabled={isSaving}>
            {isSaving && <Loader2 size={15} className="spin" aria-hidden="true" />}
            {isSaving ? t('Đang đổi…', 'Saving…') : t('Đổi mật khẩu', 'Change password')}
          </button>
        </div>
      </form>
    </>
  );
}
