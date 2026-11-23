import React from 'react';
import { Code2, MapPin, CalendarDays, User, Clock, Hash, FileText } from 'lucide-react';
import { sessionLabel } from './calendar';

function formatSessionInfo(record, start, end, language = 'vi') {
  const en = language === 'en';
  const parts = [];
  const rawSession = sessionLabel(start);
  const sessionEnMap = { 'Sáng': 'Morning', 'Chiều': 'Afternoon', 'Tối': 'Evening' };
  const session = en ? (sessionEnMap[rawSession] || rawSession) : rawSession;
  const dayMapVi = { 2: 'Thứ 2', 3: 'Thứ 3', 4: 'Thứ 4', 5: 'Thứ 5', 6: 'Thứ 6', 7: 'Thứ 7', 8: 'Chủ Nhật' };
  const dayMapEn = { 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu', 6: 'Fri', 7: 'Sat', 8: 'Sun' };
  const day = (en ? dayMapEn : dayMapVi)[Number(record.day_of_week)];
  const daySession = [session, day].filter(Boolean).join(' ');
  if (daySession) parts.push(daySession);

  if (record.start_period != null && record.end_period != null) {
    parts.push(en ? `Periods ${record.start_period}–${record.end_period}` : `Tiết ${record.start_period} - ${record.end_period}`);
  } else if (record.start_period != null) {
    parts.push(en ? `Period ${record.start_period}` : `Tiết ${record.start_period}`);
  }

  const clockText = (start && end ? `${start} - ${end}` : '') || record.time_str || start || '';
  let combined = parts.join(', ');
  if (clockText) {
    combined = combined ? `${combined} [${clockText}]` : `[${clockText}]`;
  }
  return combined;
}

export default function EventCard({ event, language = 'vi', onOpenClass }) {
  const t = (vi, en) => (language === 'en' ? en : vi);
  const { type, week, start, end, record } = event;

  if (type === 'exam') {
    return (
      <article className="schedule-card schedule-card--exam">
        <div className="schedule-card__time">
          <span className="schedule-card__start">{start || t('Ca thi', 'Exam')}</span>
          {end && <span className="schedule-card__end">{end}</span>}
        </div>
        <div className="schedule-card__divider schedule-card__divider--exam" />
        <div className="schedule-card__content">
          <div className="schedule-card__header">
            <h4 className="schedule-card__title">
              {record.course_code ? `${record.course_code} - ${record.course_name || t('Môn thi', 'Exam course')}` : (record.course_name || t('Lịch thi', 'Exam'))}
            </h4>
            <span className="schedule-badge schedule-badge--exam">{t('Lịch thi', 'Exam')}</span>
          </div>
          <div className="schedule-card__details">
            {record.class_code && (
              <div className="schedule-card__row">
                <Hash size={14} className="schedule-card__icon" />
                <span>{t('Mã lớp:', 'Class ID:')} {record.class_code}</span>
              </div>
            )}
            {record.room && (
              <div className="schedule-card__row">
                <MapPin size={14} className="schedule-card__icon" />
                <span>{t('Phòng', 'Room')} {record.room}</span>
              </div>
            )}
            {record.exam_time && (
              <div className="schedule-card__row">
                <Clock size={14} className="schedule-card__icon" />
                <span>{t('Ca / giờ:', 'Slot / time:')} {record.exam_time}</span>
              </div>
            )}
            {record.exam_type && (
              <div className="schedule-card__row">
                <FileText size={14} className="schedule-card__icon" />
                <span>{t('Hình thức:', 'Format:')} {record.exam_type}</span>
              </div>
            )}
            {record.student_index && (
              <div className="schedule-card__row">
                <Hash size={14} className="schedule-card__icon" />
                <span>{t('SBD:', 'Seat:')} {record.student_index}</span>
              </div>
            )}
          </div>
        </div>
      </article>
    );
  }

  // Type === 'class'
  const sessionText = formatSessionInfo(record, start, end, language);

  return (
    <article className={`schedule-card schedule-card--class${onOpenClass ? ' schedule-card--clickable' : ''}`}>
      {onOpenClass && (
        <button
          type="button"
          className="schedule-card__open"
          onClick={() => onOpenClass(record)}
          aria-label={t(`Xem chi tiết lớp ${record.course_name || record.class_code}`, `View class details for ${record.course_name || record.class_code}`)}
        />
      )}
      <div className="schedule-card__time">
        {start ? (
          <>
            <span className="schedule-card__start">{start}</span>
            {end && <span className="schedule-card__end">{end}</span>}
          </>
        ) : record.start_period != null ? (
          <>
            <span className="schedule-card__start">{t('Tiết', 'P.')} {record.start_period}</span>
            {record.end_period != null && <span className="schedule-card__end">{t('Tiết', 'P.')} {record.end_period}</span>}
          </>
        ) : (
          <span className="schedule-card__start">—</span>
        )}
      </div>
      <div className="schedule-card__divider" />
      <div className="schedule-card__content">
        <div className="schedule-card__header">
          <h4 className="schedule-card__title">
            {record.class_code} - {record.course_name}
          </h4>
          {record.is_temp && <span className="schedule-badge schedule-badge--temp">{t('Lớp tạm thời', 'Temporary')}</span>}
        </div>
        <div className="schedule-card__details">
          {record.course_code && (
            <div className="schedule-card__row">
              <Code2 size={14} className="schedule-card__icon" />
              <span>{t('Mã HP:', 'Code:')} {record.course_code}</span>
            </div>
          )}
          {record.room && (
            <div className="schedule-card__row">
              <MapPin size={14} className="schedule-card__icon" />
              <span>{t('Phòng', 'Room')} {record.room}</span>
            </div>
          )}
          {sessionText && (
            <div className="schedule-card__row">
              <CalendarDays size={14} className="schedule-card__icon" />
              <span>{sessionText}</span>
            </div>
          )}
          {week != null && (
            <div className="schedule-card__row">
              <CalendarDays size={14} className="schedule-card__icon" />
              <span>{t('Tuần', 'Week')} {week}</span>
            </div>
          )}
          {record.lecturer && (
            <div className="schedule-card__row">
              <User size={14} className="schedule-card__icon" />
              <span>{t('Giảng viên:', 'Lecturer:')} {record.lecturer}</span>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
