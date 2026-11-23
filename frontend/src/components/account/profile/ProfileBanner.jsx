import React, { useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, Upload } from 'lucide-react';
import Avatar from '../Avatar';
import { ACCEPTED_AVATAR_TYPES, resizeAvatar } from '../imageResize';
import { AVATAR_GRADIENTS, getInitials } from '../studentSummary';

export default function ProfileBanner({
  summary,
  name,
  avatar,
  language,
  onAvatarChange,
  onError,
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [menuOpen]);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const url = await resizeAvatar(file);
      onAvatarChange({ ...avatar, url, emoji: '' });
      setMenuOpen(false);
    } catch (error) {
      const message =
        error.message === 'type'
          ? t('Chỉ nhận ảnh PNG, JPEG hoặc WebP.', 'Only PNG, JPEG or WebP images are supported.')
          : error.message === 'size'
            ? t('Ảnh quá lớn (tối đa 10MB).', 'Image is too large (max 10MB).')
            : t('Không đọc được ảnh này.', 'This image could not be read.');
      onError?.(message);
    }
  };

  const displayName = (name || summary.name || '').trim() || t('Sinh viên Bách Khoa', 'HUST Student');

  return (
    <section className="profile-banner" aria-label={t('Thẻ nhận diện sinh viên', 'Student identity banner')}>
      <div className="profile-banner__hero" />

      <div className="profile-banner__avatar-wrap" ref={menuWrapRef}>
        <div className="profile-banner__avatar-ring">
          <Avatar avatar={avatar} initial={getInitials(displayName)} size={96} />
        </div>
        <button
          type="button"
          className="profile-banner__camera-btn"
          aria-label={t('Đổi ảnh đại diện', 'Change avatar')}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <Camera size={16} aria-hidden="true" />
        </button>

        {menuOpen && (
          <div className="profile-banner__menu" role="dialog" aria-label={t('Tùy chọn ảnh đại diện', 'Avatar options')}>
            <button
              type="button"
              className="profile-banner__menu-item"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} aria-hidden="true" />
              <span>{t('Tải ảnh lên', 'Upload photo')}</span>
            </button>

            {(avatar.url || avatar.emoji) && (
              <button
                type="button"
                className="profile-banner__menu-item"
                onClick={() => {
                  onAvatarChange({ ...avatar, url: '', emoji: '' });
                  setMenuOpen(false);
                }}
              >
                <RotateCcw size={15} aria-hidden="true" />
                <span>{t('Dùng chữ cái đầu', 'Use initial')}</span>
              </button>
            )}

            <div className="profile-banner__swatches-wrap">
              <span className="profile-banner__swatches-label">{t('Màu nền', 'Background colour')}</span>
              <div className="settings-swatches" role="radiogroup" aria-label={t('Màu nền', 'Background colour')}>
                {AVATAR_GRADIENTS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={!avatar.url && avatar.gradient === option.value}
                    aria-label={t(option.vi, option.en)}
                    title={t(option.vi, option.en)}
                    className="settings-swatch"
                    style={{ background: option.value }}
                    onClick={() => {
                      onAvatarChange({ ...avatar, url: '', emoji: '', gradient: option.value });
                      setMenuOpen(false);
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_AVATAR_TYPES.join(',')}
          hidden
          onChange={handleFile}
        />
      </div>

      <div className="profile-banner__identity">
        <h2 className="profile-banner__name">{displayName}</h2>
        {summary.email && <p className="profile-banner__email">{summary.email}</p>}
        {summary.studentId && <p className="profile-banner__id">{summary.studentId}</p>}
      </div>
    </section>
  );
}
