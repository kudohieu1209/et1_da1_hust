import React from 'react';
import CourseList from './CourseList';
import { completedCoursesForGroup, missingCoursesForGroup } from '../groupCourses';
import { formatCredits } from '../formatCredits';

/** Môn còn thiếu (nếu có) rồi môn đã học của một khối thường. */
function GroupCourses({ group, context, language }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const missing = missingCoursesForGroup(group, context.courseIndex, context.failedCodes);
  const completed = completedCoursesForGroup(group, context.transcriptRows);
  const missingHeading = missing.isChoice
    ? t(`Chọn thêm ${formatCredits(missing.remainingCredits)} TC trong các môn:`, `Pick ${formatCredits(missing.remainingCredits)} more credits from:`)
    : t(`Còn thiếu ${missing.courses.length} môn:`, `${missing.courses.length} courses missing:`);
  return (
    <>
      {missing.courses.length > 0 && <CourseList courses={missing.courses} heading={missingHeading} language={language} />}
      {completed.length > 0 && (
        <CourseList
          courses={completed}
          heading={t(`Đã học ${completed.length} môn:`, `${completed.length} courses completed:`)}
          language={language}
        />
      )}
    </>
  );
}

/**
 * Phần mở rộng của một dòng ở thẻ "Tiến độ theo khối kiến thức". Mọi khối đều
 * mở được: khối thường liệt kê môn, Đại cương liệt kê hai khối con, Module tự
 * chọn liệt kê tiến độ từng Module.
 */
export default function CurriculumGroupDetails({ id, group, context, language = 'vi' }) {
  if (Array.isArray(group.options) && group.options.length > 0) {
    return (
      <div id={id} className="audit-group__modules">
        {group.options.map((option, optionIndex) => (
          <span key={option.group_id} className={`audit-module-chip${option.is_complete ? ' is-done' : ''}`}>
            Module {optionIndex + 1}: {option.earned_credits}/{option.required_credits}
          </span>
        ))}
      </div>
    );
  }

  if (Array.isArray(group.children) && group.children.length > 0) {
    return (
      <div id={id} className="audit-group__children">
        {group.children.map((child) => (
          <div key={child.group_id || child.name}>
            <div className="audit-group__child">
              <span>{child.name}</span>
              <span className={`audit-group__credits ${child.is_complete ? 'is-done' : 'is-pending'}`}>
                {formatCredits(child.earned_credits)}/{formatCredits(child.required_credits)} TC
              </span>
            </div>
            <GroupCourses group={child} context={context} language={language} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div id={id}>
      <GroupCourses group={group} context={context} language={language} />
    </div>
  );
}
