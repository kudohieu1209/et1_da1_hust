import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronsUpDown,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  apiFetch,
  apiUrl,
  isBackendUnreachableResponse,
  isNetworkError,
  readError,
} from '../api';
import {
  buildTranscriptLookup,
  classifyCourseStatus,
  organizeCurriculumGroups,
  summarizeCurriculum,
  summarizeGroup,
} from '../curriculumProgress';
import StudentState from './StudentState';
import './ProgramsTab.css';

const EMPTY_LIST = [];

const SECTION_LABELS = {
  core: { vi: 'Khối kiến thức chương trình', en: 'Core curriculum blocks' },
  module: { vi: 'Mô-đun chuyên ngành tự chọn', en: 'Specialization modules' },
  non_credit: { vi: 'Điều kiện không tính tín chỉ', en: 'Non-credit requirements' },
};

function matchesCourseQuery(course, normalizedQuery) {
  if (!normalizedQuery) return true;
  const text = `${course?.code || ''} ${course?.name || ''}`.toLocaleLowerCase('vi');
  return text.includes(normalizedQuery);
}

function CourseStatusCell({ statusInfo, hasTranscript, t }) {
  if (statusInfo.status === 'passed') {
    const label = t('Đã đạt', 'Passed');
    const text = statusInfo.letterGrade || t('Đã học', 'Done');
    return (
      <span
        className="course-status course-status--passed"
        title={statusInfo.letterGrade ? `${label} · ${statusInfo.letterGrade}` : label}
        aria-label={statusInfo.letterGrade ? `${label} ${statusInfo.letterGrade}` : label}
      >
        {text}
      </span>
    );
  }
  if (statusInfo.status === 'failed') {
    const label = t('Chưa đạt', 'Failed');
    const text = statusInfo.letterGrade || 'F';
    return (
      <span
        className="course-status course-status--failed"
        title={statusInfo.letterGrade ? `${label} · ${statusInfo.letterGrade}` : label}
        aria-label={statusInfo.letterGrade ? `${label} ${statusInfo.letterGrade}` : label}
      >
        {text}
      </span>
    );
  }
  return (
    <span className="course-status course-status--unlearned">
      {hasTranscript ? t('Chưa học', 'Not taken') : '—'}
    </span>
  );
}

function GroupProgressMeta({ summary, hasTranscript, t }) {
  if (!hasTranscript) {
    return (
      <span className="program-group-card__count">
        {summary.totalCourses} {t('môn', 'courses')}
      </span>
    );
  }

  if (summary.requiredCredits != null && summary.requiredCredits > 0) {
    const pct = Math.min(100, (summary.earnedCredits / summary.requiredCredits) * 100);
    return (
      <div className="program-group-card__progress">
        <span className={`program-group-card__credits${summary.isComplete ? ' is-done' : ''}`}>
          {summary.earnedCredits}/{summary.requiredCredits} TC
        </span>
        <div className="program-mini-bar" aria-hidden="true">
          <div className="program-mini-bar__fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }

  return (
    <span className={`program-group-card__credits${summary.isComplete ? ' is-done' : ''}`}>
      {summary.passedCourses}/{summary.totalCourses} {t('môn', 'courses')}
    </span>
  );
}

export default function ProgramsTab({
  programCode = '',
  curriculumVersion = '',
  transcript = EMPTY_LIST,
  auditData = null,
  onOpenImport,
  onLoadErrorChange,
  language = 'vi',
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [data, setData] = useState(null);
  const [courseQuery, setCourseQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(programCode));
  const [retry, setRetry] = useState(0);
  const prevProgramRef = useRef(programCode);

  useEffect(() => {
    onLoadErrorChange?.(Boolean(error));
    return () => onLoadErrorChange?.(false);
  }, [error, onLoadErrorChange]);

  useEffect(() => {
    if (!programCode) {
      setData(null);
      setLoading(false);
      setError(null);
      return undefined;
    }
    const isRetryAttempt = prevProgramRef.current === programCode && retry > 0;
    prevProgramRef.current = programCode;
    const controller = new AbortController();
    setLoading(true);
    if (!isRetryAttempt) {
      setError(null);
      setData(null);
      setCourseQuery('');
      setStatusFilter('all');
    }
    apiFetch(apiUrl(`/api/programs/${encodeURIComponent(programCode)}/curricula`), {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (isBackendUnreachableResponse(res)) {
          throw { kind: 'offline' };
        }
        if (!res.ok) throw { kind: 'error', message: await readError(res, '') };
        return res.json();
      })
      .then((result) => {
        setError(null);
        setData(result);
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        const kind = err?.kind || (isNetworkError(err) ? 'offline' : 'error');
        setError({ kind, message: kind === 'offline' ? '' : err?.message || '' });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [programCode, retry]);

  const curricula = data?.curricula || EMPTY_LIST;
  const curriculum =
    curricula.find(
      (c) => c.id === curriculumVersion || String(c.curriculum_version) === String(curriculumVersion)
    ) || curricula[0];

  const safeTranscript = Array.isArray(transcript) ? transcript : EMPTY_LIST;
  const hasTranscript = safeTranscript.length > 0;
  const transcriptLookup = useMemo(() => buildTranscriptLookup(safeTranscript), [safeTranscript]);

  const organized = useMemo(
    () => organizeCurriculumGroups(curriculum?.groups || EMPTY_LIST),
    [curriculum]
  );

  const groupSummaries = useMemo(() => {
    const map = new Map();
    for (const group of organized.flatGroups) {
      map.set(group.id, summarizeGroup(group, transcriptLookup));
    }
    return map;
  }, [organized, transcriptLookup]);

  const curriculumSummary = useMemo(
    () => summarizeCurriculum(organized.flatGroups, transcriptLookup),
    [organized, transcriptLookup]
  );

  useEffect(() => {
    const initialOpen = new Set();
    for (const group of organized.flatGroups) {
      const summary = groupSummaries.get(group.id);
      const hasModuleActivity =
        group.section === 'module' &&
        summary &&
        summary.passedCourses + summary.failedCourses > 0;
      if (!group.defaultCollapsed || hasModuleActivity) {
        initialOpen.add(group.id);
      }
    }
    setOpenGroups(initialOpen);
  }, [curriculum?.id, organized, groupSummaries]);

  const normalizedQuery = courseQuery.trim().toLocaleLowerCase('vi');
  const activeStatusFilter = hasTranscript ? statusFilter : 'all';
  const isFiltering = Boolean(normalizedQuery) || activeStatusFilter !== 'all';

  const visibleSections = useMemo(() => {
    return organized.sections
      .map((section) => {
        const groups = section.groups
          .map((group) => {
            const filteredCourses = group.courses.filter((course) => {
              if (!matchesCourseQuery(course, normalizedQuery)) return false;
              if (activeStatusFilter === 'all') return true;
              return classifyCourseStatus(course, transcriptLookup).status === activeStatusFilter;
            });
            return { ...group, filteredCourses };
          })
          .filter((group) => !isFiltering || group.filteredCourses.length > 0);
        return { ...section, groups };
      })
      .filter((section) => section.groups.length > 0);
  }, [organized, normalizedQuery, activeStatusFilter, isFiltering, transcriptLookup]);

  const visibleGroupIds = useMemo(
    () => visibleSections.flatMap((section) => section.groups.map((g) => g.id)),
    [visibleSections]
  );

  const areAllExpanded =
    visibleGroupIds.length > 0 && visibleGroupIds.every((id) => openGroups.has(id));

  const toggleGroup = (groupId) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (areAllExpanded) {
      setOpenGroups(new Set());
    } else {
      setOpenGroups(new Set(visibleGroupIds));
    }
  };

  if (!programCode) {
    return (
      <section className="program-browser">
        <div className="program-browser__detail">
          <h2>{t('Chương trình đào tạo', 'Curriculum')}</h2>
          <p className="program-browser__muted">
            {t(
              'Chưa xác định được mã ngành của tài khoản hiện tại.',
              'Program code is not set for the current account.'
            )}
          </p>
        </div>
      </section>
    );
  }

  const totalRequiredCredits = curriculum?.total_credits ?? auditData?.total_credits_required ?? null;
  const earnedTotalCredits = hasTranscript ? auditData?.total_credits_accumulated : null;
  const displayVersion = curriculum?.curriculum_version || curriculumVersion;

  const filterOptions = [
    { id: 'all', label: t('Tất cả', 'All'), count: curriculumSummary.totalCourses },
    { id: 'passed', label: t('Đã học', 'Passed'), count: curriculumSummary.passedCourses },
    { id: 'unlearned', label: t('Chưa học', 'Not taken'), count: curriculumSummary.unlearnedCourses },
    ...(curriculumSummary.failedCourses > 0 || activeStatusFilter === 'failed'
      ? [{ id: 'failed', label: t('Chưa đạt', 'Failed'), count: curriculumSummary.failedCourses }]
      : []),
  ];

  return (
    <section className="program-browser">
      <header className="program-browser__header">
        <div className="program-browser__header-main">
          {data?.program?.faculty && (
            <div className="program-browser__faculty">{data.program.faculty}</div>
          )}
          <h2>{t('Chương trình đào tạo', 'Curriculum')}</h2>
          <p>
            {data?.program
              ? `${data.program.admission_code} — ${data.program.name}${displayVersion ? ` · ${t('Phiên bản', 'Version')} ${displayVersion}` : ''}`
              : t(
                `Thông tin khung chương trình đào tạo ngành ${programCode}.`,
                `Curriculum details for ${programCode}.`
              )}
          </p>
        </div>

        {!error && curriculum && (
          <div className="program-browser__credit-pill">
            <span>
              {earnedTotalCredits != null && totalRequiredCredits != null
                ? t('Tín chỉ tích lũy', 'Credits earned')
                : t('Tổng tín chỉ', 'Total credits')}
            </span>
            <strong>
              {earnedTotalCredits != null && totalRequiredCredits != null
                ? `${earnedTotalCredits} / ${totalRequiredCredits} TC`
                : totalRequiredCredits != null
                  ? `${totalRequiredCredits} TC`
                  : '—'}
            </strong>
          </div>
        )}
      </header>

      {error ? (
        <div className="program-browser__state" aria-live="polite">
          <StudentState
            role="alert"
            variant={error.kind === 'offline' ? 'offline' : 'error'}
            eyebrow={error.kind === 'offline' ? t('Mất kết nối máy chủ', 'Server unreachable') : undefined}
            title={
              error.kind === 'offline'
                ? t('Không tải được chương trình đào tạo', 'Could not load curriculum')
                : t('Lỗi tải chương trình đào tạo', 'Curriculum load error')
            }
            description={
              error.kind === 'offline'
                ? t(
                  'AHUST tạm thời chưa phản hồi. Hãy kiểm tra kết nối hoặc thử tải lại sau vài giây.',
                  'AHUST is unreachable right now. Check your connection and retry.'
                )
                : error.message ||
                t(
                  'Máy chủ chưa thể trả dữ liệu chương trình đào tạo. Vui lòng thử lại.',
                  'The server could not return curriculum data. Please retry.'
                )
            }
            actionLabel={t('Thử lại', 'Retry')}
            actionBusy={loading}
            actionBusyLabel={t('Đang thử lại…', 'Retrying…')}
            onAction={() => setRetry((v) => v + 1)}
          />
        </div>
      ) : loading ? (
        <div className="program-browser__detail" aria-live="polite">
          <p className="program-browser__muted">
            {t('Đang tải dữ liệu chương trình đào tạo...', 'Loading curriculum data...')}
          </p>
        </div>
      ) : !curriculum ? (
        <div className="program-browser__detail" aria-live="polite">
          <p className="program-browser__muted">
            {t(
              'Chưa có tài liệu trích xuất cho ngành này.',
              'No extracted curriculum document for this program yet.'
            )}
          </p>
        </div>
      ) : (
        <>
          {!hasTranscript && onOpenImport && (
            <div className="program-import-hint">
              <span>
                {t(
                  'Nhập bảng điểm CTT để tự động đánh dấu môn đã học và tiến độ từng khối.',
                  'Import your CTT transcript to automatically track completed courses and block progress.'
                )}
              </span>
              <button type="button" className="program-import-hint__btn" onClick={onOpenImport}>
                <Upload size={14} aria-hidden="true" />
                <span>{t('Nhập bảng điểm', 'Import transcript')}</span>
              </button>
            </div>
          )}

          <div className="program-toolbar">
            <div className="program-search">
              <Search size={15} className="program-search__icon" aria-hidden="true" />
              <input
                id="course-search"
                type="text"
                aria-label={t('Tìm học phần trong chương trình', 'Search courses in curriculum')}
                value={courseQuery}
                onChange={(e) => setCourseQuery(e.target.value)}
                placeholder={t('Tìm theo mã môn hoặc tên học phần…', 'Search by code or course name…')}
              />
              {courseQuery && (
                <button
                  type="button"
                  className="program-search__clear"
                  onClick={() => setCourseQuery('')}
                  aria-label={t('Xóa từ khóa', 'Clear search')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="program-toolbar__controls">
              {hasTranscript && (
                <div className="program-filter-pills" role="group" aria-label={t('Lọc trạng thái', 'Filter by status')}>
                  {filterOptions.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`program-filter-pill${activeStatusFilter === option.id ? ' is-active' : ''}`}
                      onClick={() => setStatusFilter(option.id)}
                    >
                      <span>{option.label}</span>
                      <span className="program-filter-pill__count">{option.count}</span>
                    </button>
                  ))}
                </div>
              )}

              {!isFiltering && visibleGroupIds.length > 0 && (
                <button type="button" className="program-expand-btn" onClick={toggleExpandAll}>
                  <ChevronsUpDown size={14} aria-hidden="true" />
                  <span>{areAllExpanded ? t('Thu gọn', 'Collapse all') : t('Mở tất cả', 'Expand all')}</span>
                </button>
              )}
            </div>
          </div>

          {!curriculum.groups.length ? (
            <div className="program-browser__detail">
              <p className="program-browser__muted">
                {t(
                  'Nguồn hiện chỉ có thông tin giới thiệu; chưa công bố bảng học phần để trích xuất.',
                  'Source only contains overview text without a course table.'
                )}
              </p>
            </div>
          ) : visibleSections.length === 0 ? (
            <div className="program-empty-filter">
              <p>
                {t(
                  'Không tìm thấy học phần nào khớp với từ khóa hoặc bộ lọc hiện tại.',
                  'No courses match your current search or filter.'
                )}
              </p>
              <button
                type="button"
                className="program-expand-btn"
                onClick={() => {
                  setCourseQuery('');
                  setStatusFilter('all');
                }}
              >
                {t('Xóa bộ lọc', 'Reset filters')}
              </button>
            </div>
          ) : (
            <div className="program-sections">
              {visibleSections.map((section) => (
                <div key={section.id} className="program-section">
                  <div className="program-section__title">
                    <span>{t(SECTION_LABELS[section.id].vi, SECTION_LABELS[section.id].en)}</span>
                  </div>

                  <div className="program-section__list">
                    {section.groups.map((group) => {
                      const summary = groupSummaries.get(group.id) || summarizeGroup(group, transcriptLookup);
                      const isOpen = isFiltering || openGroups.has(group.id);
                      const subtitle =
                        group.required_credits != null
                          ? t(`Yêu cầu ${group.required_credits} TC`, `Requires ${group.required_credits} credits`)
                          : group.counts_toward_degree === false
                            ? t('Không tính tín chỉ tốt nghiệp', 'Does not count toward degree credits')
                            : t('Nhóm học phần tham khảo', 'Curriculum group');

                      return (
                        <section key={group.id} className="program-group-card">
                          <button
                            type="button"
                            className="program-group-card__head"
                            aria-expanded={isOpen}
                            onClick={() => !isFiltering && toggleGroup(group.id)}
                          >
                            <div className="program-group-card__title-wrap">
                              <ChevronDown
                                size={16}
                                aria-hidden="true"
                                className={`program-group-card__chevron${isOpen ? ' is-open' : ''}`}
                              />
                              <div className="program-group-card__title-text">
                                <h4>{group.name}</h4>
                                <span className="program-group-card__sub">{subtitle}</span>
                              </div>
                            </div>

                            <GroupProgressMeta
                              summary={summary}
                              hasTranscript={hasTranscript}
                              t={t}
                            />
                          </button>

                          {isOpen && (
                            <div className="program-table-wrap">
                              {group.filteredCourses.length ? (
                                <table className="program-table">
                                  <colgroup>
                                    <col className="col-code" />
                                    <col className="col-name" />
                                    <col className="col-credits" />
                                    <col className="col-term" />
                                    <col className="col-status" />
                                  </colgroup>
                                  <thead>
                                    <tr>
                                      <th className="cell-left">{t('Mã môn', 'Code')}</th>
                                      <th className="cell-left">{t('Tên học phần', 'Course name')}</th>
                                      <th className="cell-right">{t('Tín chỉ', 'Credits')}</th>
                                      <th className="cell-center">{t('Kỳ gợi ý', 'Term')}</th>
                                      <th className="cell-center">{t('Đã học', 'Status')}</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {group.filteredCourses.map((course, idx) => {
                                      const statusInfo = classifyCourseStatus(course, transcriptLookup);
                                      return (
                                        <tr
                                          key={`${group.id}-${course.code || idx}-${idx}`}
                                          className={statusInfo.status === 'passed' ? 'is-passed' : undefined}
                                        >
                                          <td className="cell-left program-browser__code">
                                            {course.code || '—'}
                                          </td>
                                          <td className="cell-left program-browser__name">
                                            {course.name || t('Chưa ghi tên', 'Unnamed')}
                                          </td>
                                          <td className="cell-right cell-num">
                                            {course.credits ?? '—'}
                                          </td>
                                          <td className="cell-center cell-num">
                                            {course.suggested_semester ? t(`Kỳ ${course.suggested_semester}`, `Sem ${course.suggested_semester}`) : '—'}
                                          </td>
                                          <td className="cell-center">
                                            <CourseStatusCell
                                              statusInfo={statusInfo}
                                              hasTranscript={hasTranscript}
                                              t={t}
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              ) : (
                                <p className="program-browser__muted" style={{ padding: '12px 18px' }}>
                                  {t(
                                    'Chưa có bảng học phần chi tiết trong phần nguồn này.',
                                    'No detailed course table in this section.'
                                  )}
                                </p>
                              )}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
