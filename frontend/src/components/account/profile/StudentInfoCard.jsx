import React from 'react';
import { BookMarked, BookOpen, Mail, Phone, School } from 'lucide-react';

/**
 * Thông tin sinh viên chỉ để xem: mọi trường đều lấy từ CTT khi đồng bộ,
 * nên không cho sửa tay. Có dữ liệu thì chỉ hiện giá trị cho gọn; chưa có
 * thì hiện tên trường bằng chữ mờ.
 */
export default function StudentInfoCard({ summary, faculty, programName, language }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const phoneHref = summary.phone ? `tel:${summary.phone.replace(/\s+/g, '')}` : null;

  const rows = [
    { key: 'faculty', icon: BookOpen, label: t('Đơn vị đào tạo', 'School / Faculty'), value: faculty },
    {
      key: 'program',
      icon: BookMarked,
      label: t('Chương trình đào tạo', 'Curriculum program'),
      value: [summary.programCode, programName].filter(Boolean).join(' - '),
    },
    { key: 'class', icon: School, label: t('Lớp', 'Class'), value: summary.className },
    {
      key: 'personal_email',
      icon: Mail,
      label: t('Email cá nhân', 'Personal email'),
      value: summary.personalEmail,
      href: summary.personalEmail ? `mailto:${summary.personalEmail}` : null,
    },
    { key: 'phone', icon: Phone, label: t('Số điện thoại', 'Phone'), value: summary.phone, href: phoneHref },
  ];

  return (
    <section className="profile-card" aria-labelledby="profile-info-heading">
      <div className="profile-card__header">
        <h3 id="profile-info-heading" className="profile-card__title">
          {t('Thông tin sinh viên', 'Student information')}
        </h3>
      </div>

      <ul className="profile-info-list">
        {rows.map(({ key, icon: Icon, label, value, href }) => (
          <li key={key} className="profile-info-row">
            <span className="profile-info-row__icon" aria-hidden="true">
              <Icon size={17} />
            </span>
            <div className="profile-info-row__body" title={label}>
              {value ? (
                <>
                  <span className="profile-sr-only">{label}: </span>
                  {href ? (
                    <a className="profile-info-row__link" href={href}>{value}</a>
                  ) : (
                    <span className="profile-info-row__value">{value}</span>
                  )}
                </>
              ) : (
                <span className="profile-info-row__empty">
                  {label}
                  <span className="profile-sr-only">: {t('chưa có', 'not available')}</span>
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
