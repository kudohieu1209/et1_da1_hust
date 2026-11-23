import React from 'react';
import EventCard from './EventCard';

export default function DayAgenda({ selectedDate, events = [], language = 'vi', onOpenClass }) {
  const t = (vi, en) => (language === 'en' ? en : vi);
  const d = selectedDate instanceof Date ? selectedDate : new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const formattedDate = `${day}/${month}/${year}`;

  const classCount = events.filter((e) => e.type === 'class').length;
  const examCount = events.filter((e) => e.type === 'exam').length;

  let title = t(`Không có lịch học ngày ${formattedDate}`, `No scheduled classes or exams on ${formattedDate}`);
  if (classCount > 0 && examCount > 0) {
    title = t(
      `Bạn có ${classCount} lịch học và ${examCount} lịch thi ngày ${formattedDate}`,
      `You have ${classCount} class(es) and ${examCount} exam(s) on ${formattedDate}`,
    );
  } else if (classCount > 0) {
    title = t(
      `Bạn có ${classCount} lịch học ngày ${formattedDate}`,
      `You have ${classCount} class(es) on ${formattedDate}`,
    );
  } else if (examCount > 0) {
    title = t(
      `Bạn có ${examCount} lịch thi ngày ${formattedDate}`,
      `You have ${examCount} exam(s) on ${formattedDate}`,
    );
  }

  return (
    <section className="schedule-agenda" aria-labelledby="schedule-agenda-heading">
      <h3 id="schedule-agenda-heading" className="schedule-agenda__heading">
        {title}
      </h3>
      {events.length === 0 ? (
        <p className="schedule-agenda__empty">
          {t('Chọn một ngày trên lịch để xem chi tiết lịch học và lịch thi.', 'Select a date on the calendar to view class and exam details.')}
        </p>
      ) : (
        <div className="schedule-agenda__list">
          {events.map((ev, index) => (
            <EventCard
              key={`${ev.type}-${ev.record.class_code || ev.record.course_code || index}-${index}`}
              event={ev}
              language={language}
              onOpenClass={onOpenClass}
            />
          ))}
        </div>
      )}
    </section>
  );
}
