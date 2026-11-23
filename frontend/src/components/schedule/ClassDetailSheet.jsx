import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { parseClock, sessionLabel } from './calendar';
import { classSessions, compactWeeks, safeOnlineLink, sessionCount, splitLecturers } from './classDetail';
import './class-detail.css';

const DAY_VI = { 2: 'thứ 2', 3: 'thứ 3', 4: 'thứ 4', 5: 'thứ 5', 6: 'thứ 6', 7: 'thứ 7', 8: 'Chủ nhật' };
const DAY_EN = { 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu', 6: 'Fri', 7: 'Sat', 8: 'Sun' };
const SESSION_EN = { 'Sáng': 'Morning', 'Chiều': 'Afternoon', 'Tối': 'Evening' };

function sessionTime(record, language) {
  const en = language === 'en';
  const clock = parseClock(record.time_str);
  const session = sessionLabel(clock?.start);
  const day = (en ? DAY_EN : DAY_VI)[Number(record.day_of_week)] || '';
  const daySession = [en ? SESSION_EN[session] || session : session, day].filter(Boolean).join(' ');
  const periods = record.start_period != null
    ? `${en ? 'Periods' : 'Tiết'} ${record.start_period}${record.end_period != null ? `-${record.end_period}` : ''}`
    : '';
  const clockText = clock ? `${clock.start} - ${clock.end}` : '';
  return [periods, daySession, clockText && `(${clockText})`].filter(Boolean).join(' ');
}

function InfoRow({ label, children }) {
  if (children == null || children === '' || (Array.isArray(children) && !children.length)) return null;
  return (
    <div className="class-detail__row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function DetailsCard({ record, t }) {
  const lecturers = splitLecturers(record.lecturer);
  const link = safeOnlineLink(record.online_link);
  return (
    <section className="class-detail__card" aria-labelledby="class-detail-info">
      <h3 id="class-detail-info" className="class-detail__card-title">{t('Thông tin chi tiết', 'Details')}</h3>
      <dl className="class-detail__list">
        <InfoRow label={t('Mã lớp', 'Class ID')}>{record.class_code}</InfoRow>
        <InfoRow label={t('Nhóm', 'Group')}>{record.group}</InfoRow>
        <InfoRow label={t('Giảng viên', 'Lecturer')}>
          {lecturers.length ? lecturers.map(name => <span key={name} className="class-detail__name">{name}</span>) : null}
        </InfoRow>
        <InfoRow label={t('Hình thức GD', 'Teaching mode')}>{record.teaching_mode}</InfoRow>
        <InfoRow label={t('Mã Teams', 'Teams code')}>{record.teams_code}</InfoRow>
        <InfoRow label={t('Link online', 'Online link')}>
          {link ? (
            <a href={link} target="_blank" rel="noopener noreferrer" className="class-detail__link">
              {t('Mở lớp online', 'Open online class')} <ExternalLink size={14} aria-hidden="true" />
            </a>
          ) : record.online_link}
        </InfoRow>
        <InfoRow label={t('Ghi chú', 'Note')}>{record.note}</InfoRow>
      </dl>
    </section>
  );
}

function ScheduleCard({ sessions, language, t }) {
  const counts = sessions.map(item => sessionCount(item.weeks));
  const total = counts.every(n => n != null) ? counts.reduce((sum, n) => sum + n, 0) : null;
  return (
    <section className="class-detail__card" aria-labelledby="class-detail-schedule">
      <div className="class-detail__card-head">
        <h3 id="class-detail-schedule" className="class-detail__card-title">{t('Lịch học', 'Schedule')}</h3>
        {total != null && <span className="class-detail__pill">{t(`${total} buổi`, `${total} sessions`)}</span>}
      </div>
      {sessions.map(item => (
        <dl key={item.id ?? `${item.day_of_week}-${item.start_period}-${item.room}`} className="class-detail__list class-detail__session">
          <InfoRow label={t('Thời gian', 'Time')}>{sessionTime(item, language)}</InfoRow>
          <InfoRow label={t('Tuần', 'Weeks')}>{item.weeks ? compactWeeks(item.weeks) : ''}</InfoRow>
          <InfoRow label={t('Địa điểm', 'Room')}>{item.room}</InfoRow>
        </dl>
      ))}
    </section>
  );
}

function useDialogBehaviour(onClose) {
  const closeRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    // Chạy một lần khi mở: focus nút quay lại, Esc để đóng, trả focus về thẻ đã bấm khi đóng.
    const opener = document.activeElement;
    closeRef.current?.focus();
    const onKey = event => { if (event.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  return closeRef;
}

/** Trang chi tiết lớp: render ra body để không bị mask mờ của vùng cuộn tab. */
export default function ClassDetailSheet({ record, classes = [], language = 'vi', onClose }) {
  const t = (vi, en) => (language === 'en' ? en : vi);
  const closeRef = useDialogBehaviour(onClose);
  const sessions = classSessions(classes.length ? classes : [record], record);
  const chips = [record.class_type, record.teaching_mode, record.is_temp && t('Lớp tạm thời', 'Temporary')].filter(Boolean);

  return createPortal(
    <div className="class-detail-backdrop" onClick={onClose}>
      <div
        className="class-detail"
        role="dialog"
        aria-modal="true"
        aria-labelledby="class-detail-title"
        onClick={event => event.stopPropagation()}
      >
        <header className="class-detail__bar">
          <button ref={closeRef} type="button" className="class-detail__back" onClick={onClose} aria-label={t('Quay lại', 'Back')}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
          <span className="class-detail__bar-title">{t('Thông tin chi tiết lớp', 'Class details')}</span>
        </header>
        <div className="class-detail__body">
          <section className="class-detail__card class-detail__hero">
            <h2 id="class-detail-title">{record.course_name || record.course_code}</h2>
            {record.course_code && <p>{t('Mã học phần', 'Course code')}: {record.course_code}</p>}
            {chips.length > 0 && (
              <div className="class-detail__chips">
                {chips.map(chip => <span key={chip} className="class-detail__chip">{chip}</span>)}
              </div>
            )}
          </section>
          <DetailsCard record={record} t={t} />
          <ScheduleCard sessions={sessions} language={language} t={t} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
