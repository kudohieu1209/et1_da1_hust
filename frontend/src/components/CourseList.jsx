import React from 'react';
import { formatCredits } from '../formatCredits';

/**
 * Danh sách môn trong một khối: mã (cột cố định), tên, điểm chữ nếu đã học,
 * số TC. Môn đang bị F có mã đỏ và nhãn "Trượt".
 */
export default function CourseList({ id, courses, heading, language = 'vi' }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  return (
    <div id={id} className="audit-missing">
      {heading && <p className="audit-missing__heading">{heading}</p>}
      <ul className="audit-missing__list">
        {courses.map((course) => (
          <li key={course.code} className="audit-missing__item">
            <span className={`audit-missing__code${course.isFailed ? ' audit-missing__code--failed' : ''}`}>{course.code}</span>
            <span className="audit-missing__name">
              {course.name}
              {course.isFailed && <span className="audit-missing__tag">{t('Trượt', 'Failed')}</span>}
            </span>
            <span className="audit-missing__meta">
              {course.letter_grade && !course.isFailed ? `${course.letter_grade} · ` : ''}
              {formatCredits(course.credits)} TC
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
