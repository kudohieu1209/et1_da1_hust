import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Plus, RotateCcw, Upload } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../../api';
import Avatar from './Avatar';
import AcademicInfoForm from './AcademicInfoForm';
import StudentIdForm from './StudentIdForm';
import { ACCEPTED_AVATAR_TYPES, resizeAvatar } from './imageResize';
import { DEFAULT_AVATAR_GRADIENT, buildStudentSummary, getInitials } from './studentSummary';

/**
 * Tab "Hồ sơ": ảnh đại diện, tên hiển thị, lớp và CTĐT dùng chung một nút Lưu;
 * phần đổi MSSV giữ riêng vì yêu cầu xác thực mật khẩu và đăng xuất toàn bộ phiên.
 */
export default function ProfileSettings({
  studentProfile,
  auditData,
  language,
  onProfileUpdated,
  onImportTranscript,
  onShowToast,
  onStudentIdChanged,
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const summary = buildStudentSummary(studentProfile, auditData);
  const [name, setName] = useState(summary.name);
  const [avatar, setAvatar] = useState({ ...summary.avatar, gradient: DEFAULT_AVATAR_GRADIENT });
  const [academic, setAcademic] = useState({
    className: summary.className,
    programCode: summary.programCode,
  });
  const [status, setStatus] = useState({ state: 'idle', message: '' });
  const fileInputRef = useRef(null);

  useEffect(() => {
    const fresh = buildStudentSummary(studentProfile, auditData);
    setName(fresh.name);
    setAvatar({ ...fresh.avatar, gradient: DEFAULT_AVATAR_GRADIENT });
    setAcademic({ className: fresh.className, programCode: fresh.programCode });
    setStatus({ state: 'idle', message: '' });
    // Chỉ đặt lại form khi đổi sang hồ sơ khác hoặc hồ sơ vừa được lưu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentProfile]);

  const personalChanges = {};
  const trimmedName = name.trim().replace(/\s+/g, ' ');
  if (trimmedName !== summary.name) personalChanges.student_name = trimmedName;
  if (avatar.url !== summary.avatar.url) {
    personalChanges.avatar_url = avatar.url;
    personalChanges.avatar_gradient = DEFAULT_AVATAR_GRADIENT;
  }
  if (avatar.emoji !== summary.avatar.emoji) personalChanges.avatar_emoji = avatar.emoji;

  const trimmedClassName = academic.className.trim().replace(/\s+/g, ' ');
  const hasPersonalChanges = Object.keys(personalChanges).length > 0;
  const hasAcademicChanges =
    trimmedClassName !== summary.className || academic.programCode !== summary.programCode;
  const isDirty = hasPersonalChanges || hasAcademicChanges;
  const isSaving = status.state === 'saving';

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const url = await resizeAvatar(file);
      setAvatar((current) => ({ ...current, url, emoji: '', gradient: DEFAULT_AVATAR_GRADIENT }));
      setStatus({ state: 'idle', message: '' });
    } catch (error) {
      const message =
        error.message === 'type'
          ? t('Chỉ nhận ảnh PNG, JPEG hoặc WebP.', 'Only PNG, JPEG or WebP images are supported.')
          : error.message === 'size'
            ? t('Ảnh quá lớn (tối đa 10MB).', 'Image is too large (max 10MB).')
            : t('Không đọc được ảnh này.', 'This image could not be read.');
      setStatus({ state: 'error', message });
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (!isDirty || isSaving) return;

    if (hasPersonalChanges && !trimmedName) {
      setStatus({
        state: 'error',
        message: t('Tên hiển thị không được để trống.', 'Display name cannot be empty.'),
      });
      return;
    }

    if (hasAcademicChanges && !/\bK\d{2}\b/i.test(trimmedClassName)) {
      setStatus({
        state: 'error',
        message: t(
          'Tên lớp cần có khóa, ví dụ: Điện tử 03 - K68.',
          'Class must include the cohort, e.g. Điện tử 03 - K68.',
        ),
      });
      return;
    }

    setStatus({ state: 'saving', message: '' });
    try {
      if (hasPersonalChanges) {
        const response = await apiFetch(apiUrl('/api/student/profile/update'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(personalChanges),
        });
        if (!response.ok) {
          const message = await readError(response, t('Không lưu được hồ sơ.', 'Could not save the profile.'));
          setStatus({ state: 'error', message });
          return;
        }
        onProfileUpdated?.(await response.json());
      }

      if (hasAcademicChanges) {
        const response = await apiFetch(apiUrl('/api/student/profile/academic'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ class_name: trimmedClassName, program_code: academic.programCode }),
        });
        if (!response.ok) {
          const message = await readError(response, t('Không lưu được thông tin đào tạo.', 'Could not save academic info.'));
          setStatus({ state: 'error', message });
          return;
        }
        onProfileUpdated?.(await response.json());
      }

      setStatus({ state: 'idle', message: '' });
      onShowToast?.(t('Đã lưu hồ sơ', 'Profile saved'));
    } catch {
      setStatus({ state: 'error', message: t('Không kết nối được máy chủ.', 'Could not reach the server.') });
    }
  };

  return (
    <div className="settings-profile-stack">
      <form className="settings-profile-shell" onSubmit={handleSave}>
        <div className="settings-profile-shell__section settings-profile-identity">
          <div className="settings-avatar-picker">
            <Avatar avatar={avatar} initial={getInitials(trimmedName)} size={68} />
            <button
              type="button"
              className="settings-avatar-plus"
              onClick={() => fileInputRef.current?.click()}
              title={t('Tải ảnh lên', 'Upload photo')}
              aria-label={t('Tải ảnh lên', 'Upload photo')}
            >
              <Plus size={14} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>

          <div className="settings-profile-identity__body">
            <div className="settings-field">
              <label htmlFor="settings-display-name">{t('Tên hiển thị', 'Display name')}</label>
              <input
                id="settings-display-name"
                className="settings-input"
                value={name}
                maxLength={80}
                autoComplete="name"
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            {(avatar.url || avatar.emoji) && (
              <button
                type="button"
                className="settings-avatar-reset"
                onClick={() =>
                  setAvatar((current) => ({ ...current, url: '', emoji: '', gradient: DEFAULT_AVATAR_GRADIENT }))
                }
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{t('Dùng chữ cái đầu', 'Use initial')}</span>
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_AVATAR_TYPES.join(',')}
            hidden
            onChange={handleFile}
          />
        </div>

        <AcademicInfoForm
          summary={summary}
          value={academic}
          onChange={setAcademic}
          language={language}
        />

        <div className="settings-profile-shell__footer">
          <button type="button" className="settings-button" onClick={onImportTranscript}>
            <Upload size={15} aria-hidden="true" />
            {t('Nhập lại bảng điểm', 'Re-import transcript')}
          </button>
          <div className="settings-profile-shell__actions">
            {status.message && (
              <span className={`settings-status${status.state === 'error' ? ' is-error' : ''}`} role="status">
                {status.message}
              </span>
            )}
            <button
              type="submit"
              className="settings-button settings-button--primary settings-profile-save"
              disabled={!isDirty || isSaving}
            >
              {isSaving && <Loader2 size={15} className="spin" aria-hidden="true" />}
              {isSaving ? t('Đang lưu…', 'Saving…') : t('Lưu', 'Save')}
            </button>
          </div>
        </div>
      </form>

      <StudentIdForm studentId={summary.studentId} language={language} onStudentIdChanged={onStudentIdChanged} />
    </div>
  );
}
