import { useSchoolServices } from '../schoolData';
import React, { useRef, useState, useMemo } from 'react';
import { apiFetch, apiUrl, readError } from '../api';
import {
  SchoolDataHeader,
  SchoolSectionState,
  DataTable,
} from './SchoolDataPanel';
import MonthCalendar from './schedule/MonthCalendar';
import DayAgenda from './schedule/DayAgenda';
import ClassDetailSheet from './schedule/ClassDetailSheet';
import {
  eventsByDay,
  buildMonthGrid,
  formatDateKey,
  weekOf,
  mergeTimetableRecords,
} from './schedule/calendar';
import { AlertCircle } from 'lucide-react';
import './schedule/schedule.css';

export default function ScheduleTab({ syncVersion, onOpenSchoolSync, language = 'vi' }) {
  const t = (vi, en) => (language === 'en' ? en : vi);
  const { sections, loading, error, reload } = useSchoolServices(syncVersion);
  const [tab, setTab] = useState('timetable');
  const [preview, setPreview] = useState([]);
  const [checked, setChecked] = useState(new Set());
  const [fileError, setFileError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef(null);
  const [openClass, setOpenClass] = useState(null);

  const today = useMemo(() => new Date(), []);
  const [selectedDate, setSelectedDate] = useState(today);
  const [displayedYear, setDisplayedYear] = useState(today.getFullYear());
  const [displayedMonth, setDisplayedMonth] = useState(today.getMonth());

  const main = sections.timetable;
  const temporary = sections.temporary_timetable;
  const examSection = sections.exams;
  const examRecords = useMemo(() => examSection?.records || [], [examSection]);
  const classes = useMemo(
    () => mergeTimetableRecords(main?.records || [], temporary?.records || []),
    [main, temporary],
  );
  const selected = sections[tab];

  // Compute 6-week boundary for displayed month grid
  const gridCells = useMemo(() => buildMonthGrid(displayedYear, displayedMonth), [displayedYear, displayedMonth]);
  const rangeStart = gridCells[0]?.key;
  const rangeEnd = gridCells[gridCells.length - 1]?.key;

  const eventsMap = useMemo(() => {
    return eventsByDay(classes, examRecords, rangeStart, rangeEnd);
  }, [classes, examRecords, rangeStart, rangeEnd]);

  const selectedKey = formatDateKey(selectedDate);
  const dayEvents = useMemo(() => eventsMap.get(selectedKey) || [], [eventsMap, selectedKey]);
  const unplacedClasses = eventsMap.unplaced || [];

  const selectedWeekInfo = useMemo(() => weekOf(selectedDate), [selectedDate]);
  const isProvisional = selectedWeekInfo?.provisional;

  const handleMonthChange = (year, month) => {
    setDisplayedYear(year);
    setDisplayedMonth(month);
  };

  const readPdf = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError('');
    setPreview([]);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await apiFetch(apiUrl('/api/student/exams/preview'), { method: 'POST', body: form });
      if (!response.ok) throw new Error(await readError(response, t('Không đọc được PDF lịch thi.', 'Could not read the exam PDF.')));
      const data = await response.json();
      setPreview(data.records || []);
      setChecked(new Set());
    } catch (err) { setFileError(err.message); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ''; }
  };

  const saveExams = async () => {
    if (!checked.size) return;
    setFileError('');
    setUploading(true);
    try {
      const response = await apiFetch(apiUrl('/api/student/exams/import'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exams: preview.filter((_, i) => checked.has(i)) }),
      });
      if (!response.ok) throw new Error(await readError(response, t('Không lưu được lịch thi.', 'Could not save exams.')));
      setPreview([]);
      setChecked(new Set());
      reload();
    } catch (err) { setFileError(err.message); }
    finally { setUploading(false); }
  };

  const isHealthySection = (sec) => !sec || ((sec.status === 'synced' || sec.status === 'empty') && !sec.message);
  const mainHealthy = main?.status === 'synced' && isHealthySection(main);
  const tempHealthy = isHealthySection(temporary);
  const timetableHealthy = mainHealthy && tempHealthy;

  return (
    <div className="school-data-page">
      <SchoolDataHeader
        title={t('Thời khóa biểu & Lịch thi', 'Timetable & Exams')}
        subtitle={t('Lịch học CTT và lịch thi cá nhân.', 'Your CTT class timetable and personal exam schedule.')}
      />
      <nav className="school-data-tabs" aria-label={t('Lịch học và lịch thi', 'Timetable and exams')}>
        <button
          type="button"
          className={tab === 'timetable' ? 'is-active' : ''}
          aria-pressed={tab === 'timetable'}
          onClick={() => setTab('timetable')}
        >
          {t('Thời khóa biểu', 'Timetable')}
        </button>
        <button
          type="button"
          className={tab === 'exams' ? 'is-active' : ''}
          aria-pressed={tab === 'exams'}
          onClick={() => setTab('exams')}
        >
          {t('Lịch thi', 'Exams')}
        </button>
      </nav>
      {error && <p className="school-data-error" role="alert">{error}</p>}
      {loading ? (
        <p className="school-data-empty" role="status">{t('Đang tải lịch đã đồng bộ…', 'Loading synced schedule…')}</p>
      ) : (
        <>
          {tab === 'timetable' ? (
            <>
              {/* Đồng bộ đã gom vào Cài đặt › Kết nối CTT: ở đây chỉ báo khi thiếu dữ liệu. */}
              {!timetableHealthy && (
                <>
                  {(!mainHealthy || !temporary || tempHealthy) && (
                    <SchoolSectionState section={main} onOpenSchoolSync={onOpenSchoolSync} title={t('Lịch chính thức', 'Official timetable')} language={language} />
                  )}
                  {temporary && !tempHealthy && (
                    <SchoolSectionState section={temporary} onOpenSchoolSync={onOpenSchoolSync} title={t('Lịch tạm thời', 'Temporary timetable')} language={language} />
                  )}
                </>
              )}

              {unplacedClasses.length > 0 && (
                <div className="schedule-warning-banner" role="alert">
                  <AlertCircle size={18} className="schedule-warning-banner__icon" />
                  <div>
                    <strong>{t(`Chưa đọc được tuần học của ${unplacedClasses.length} lớp:`, `Could not parse study weeks for ${unplacedClasses.length} class(es):`)}</strong>
                    <ul>
                      {unplacedClasses.map((item, idx) => (
                        <li key={idx}>
                          {item.course_code ? `${item.course_code} (${item.class_code}): ` : `${t('Lớp', 'Class')} ${item.class_code}: `}
                          {t('tuần', 'weeks')} &ldquo;{item.weeks || t('trống', 'empty')}&rdquo;
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {isProvisional && (
                <p className="schedule-provisional-note">
                  {t(
                    `Tuần học năm ${selectedWeekInfo?.yearId || '2027-2028'} đang theo lịch dự kiến.`,
                    `Study weeks for ${selectedWeekInfo?.yearId || '2027-2028'} follow the provisional calendar.`,
                  )}
                </p>
              )}

              <div className="schedule-container">
                <MonthCalendar
                  displayedYear={displayedYear}
                  displayedMonth={displayedMonth}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  onChangeMonth={handleMonthChange}
                  eventsMap={eventsMap}
                  language={language}
                />
                <DayAgenda selectedDate={selectedDate} events={dayEvents} language={language} onOpenClass={setOpenClass} />
              </div>

            </>
          ) : (
            <>
              {!isHealthySection(selected) && (
                <SchoolSectionState section={selected} onOpenSchoolSync={onOpenSchoolSync} title={t('Lịch thi', 'Exams')} language={language} />
              )}
              <DataTable
                language={language}
                rows={sections.exams?.records || []}
                columns={[
                  ['course_code', t('Mã HP', 'Code')],
                  ['course_name', t('Học phần', 'Course')],
                  ['class_code', t('Mã lớp', 'Class ID')],
                  ['exam_date', t('Ngày thi', 'Exam date')],
                  ['exam_time', t('Giờ / ca', 'Time / slot')],
                  ['room', t('Phòng', 'Room')],
                  ['exam_type', t('Hình thức', 'Format')],
                  ['student_index', t('SBD', 'Seat')],
                ]}
              />
              <section className="school-data-card school-data-file">
                <h3>{t('Nhập PDF lịch thi', 'Import exam PDF')}</h3>
                <p>{t(
                  'Nếu CTT không có trang lịch thi, chọn PDF có lớp văn bản do trường cung cấp. Bạn sẽ chọn đúng lớp và ca thi trước khi lưu. PDF ảnh quét cần được chuyển sang văn bản trước.',
                  'If CTT has no exam page, choose a text-layer PDF from the university. You will confirm your classes and exam slots before saving. Scanned image PDFs require OCR first.',
                )}</p>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".pdf,application/pdf"
                  aria-label={t('Chọn PDF lịch thi', 'Choose exam PDF')}
                  onChange={readPdf}
                  disabled={uploading}
                />
                {uploading && <p role="status">{t('Đang xử lý…', 'Processing…')}</p>}
                {fileError && <p className="school-data-error" role="alert">{fileError}</p>}
                {!!preview.length && (
                  <>
                    <p>{t(`Đọc được ${preview.length} ca thi. Chọn các ca thuộc lịch của bạn:`, `Found ${preview.length} exam slots. Select the ones on your schedule:`)}</p>
                    <DataTable
                      language={language}
                      rows={preview.map((row, i) => ({ ...row, selected: i }))}
                      columns={[
                        [
                          'selected',
                          t('Chọn', 'Select'),
                          (i) => (
                            <input
                              type="checkbox"
                              aria-label={t('Chọn ca thi ', 'Select exam ') + (i + 1)}
                              checked={checked.has(i)}
                              onChange={() =>
                                setChecked((current) => {
                                  const next = new Set(current);
                                  if (next.has(i)) next.delete(i);
                                  else next.add(i);
                                  return next;
                                })
                              }
                            />
                          ),
                        ],
                        ['course_code', t('Mã HP', 'Code')],
                        ['course_name', t('Học phần', 'Course')],
                        ['class_code', t('Mã lớp', 'Class ID')],
                        ['exam_date', t('Ngày', 'Date')],
                        ['exam_time', t('Giờ / ca', 'Time / slot')],
                        ['room', t('Phòng', 'Room')],
                      ]}
                    />
                    <button
                      type="button"
                      className="school-data-secondary"
                      disabled={uploading || !checked.size}
                      onClick={saveExams}
                    >
                      {t(`Xác nhận và lưu ${checked.size} ca thi đã chọn`, `Confirm and save ${checked.size} selected exam(s)`)}
                    </button>
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
      {openClass && (
        <ClassDetailSheet record={openClass} classes={classes} language={language} onClose={() => setOpenClass(null)} />
      )}
    </div>
  );
}
