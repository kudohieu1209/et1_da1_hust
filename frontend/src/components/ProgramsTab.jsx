import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, apiUrl, readError } from '../api';
import { 
  Search, 
  X, 
  BookOpen, 
  GraduationCap, 
  Building, 
  School,
  ExternalLink, 
  FileText, 
  CircleCheck, 
  Info, 
  Layers, 
  Award, 
  ChevronDown, 
  ChevronUp, 
  ArrowUpRight, 
  Sparkles, 
  RotateCcw, 
  FileCheck, 
  Globe,
  FileSpreadsheet
} from 'lucide-react';
import './ProgramsTab.css';

function sourceLink(url) {
  return /^https?:\/\//i.test(url || '') ? url : null;
}

export default function ProgramsTab({ language = 'vi' }) {
  const t = useCallback((vi, en) => (language === 'en' ? en : vi), [language]);
  const [programs, setPrograms] = useState([]);
  const [query, setQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all'); // 'all' | 'supported'
  const [selected, setSelected] = useState('');
  const [mobileTab, setMobileTab] = useState('list'); // 'list' | 'detail'
  const [data, setData] = useState(null);
  const [version, setVersion] = useState('');
  const [courseQuery, setCourseQuery] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [isNotesOpen, setIsNotesOpen] = useState(false);

  // Load programs directory
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    apiFetch(apiUrl('/api/programs'), { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error(await readError(res, t('Không tải được danh mục chương trình.', 'Could not load program catalog.')));
        return res.json();
      })
      .then(result => {
        const list = result.programs || [];
        setPrograms(list);
        setSelected(current => current || list[0]?.admission_code || '');
      })
      .catch(err => { if (err.name !== 'AbortError') { setError(err.message); setLoading(false); } });
    return () => controller.abort();
  }, [retry, t]);

  // Load curriculum details for selected program
  useEffect(() => {
    if (!selected) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setData(null);
    setCourseQuery('');
    apiFetch(apiUrl(`/api/programs/${encodeURIComponent(selected)}/curricula`), { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error(await readError(res, t('Không tải được dữ liệu chương trình.', 'Could not load curriculum data.')));
        return res.json();
      })
      .then(result => {
        setData(result);
        setVersion(result.curricula?.[0]?.id || '');
      })
      .catch(err => { if (err.name !== 'AbortError') setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, retry, t]);

  // Filter program list
  const filtered = useMemo(() => {
    return programs.filter(p => {
      const matchSearch = `${p.admission_code} ${p.name} ${p.faculty || ''}`
        .toLocaleLowerCase('vi')
        .includes(query.trim().toLocaleLowerCase('vi'));
      
      if (!matchSearch) return false;
      if (selectedFilter === 'supported') {
        return Boolean(p.curriculum_supported || (p.supported_cohorts && p.supported_cohorts.length > 0));
      }
      return true;
    });
  }, [programs, query, selectedFilter]);

  const curriculum = data?.curricula?.find(c => c.id === version);

  const matchesCourse = useCallback(c => {
    if (!courseQuery.trim()) return true;
    const q = courseQuery.trim().toLocaleLowerCase('vi');
    return (
      (c.code || '').toLocaleLowerCase('vi').includes(q) ||
      (c.name || '').toLocaleLowerCase('vi').includes(q)
    );
  }, [courseQuery]);

  // Count total courses in current curriculum
  const totalCoursesInCurriculum = useMemo(() => {
    if (!curriculum?.groups) return 0;
    return curriculum.groups.reduce((acc, g) => acc + (g.courses?.length || 0), 0);
  }, [curriculum]);

  // Count filtered courses
  const matchingCoursesCount = useMemo(() => {
    if (!curriculum?.groups) return 0;
    return curriculum.groups.reduce((acc, g) => {
      return acc + (g.courses || []).filter(matchesCourse).length;
    }, 0);
  }, [curriculum, matchesCourse]);

  return (
    <section className="program-browser">
      {/* Header Banner */}
      <header className="program-browser__header glass-panel">
        <div className="program-browser__header-content">
          <div className="program-browser__title-badge">
            <GraduationCap size={18} color="var(--brand-accent)" />
            <span>{t('CTĐT Toàn Trường Bách Khoa', 'HUST Degree Programs')}</span>
          </div>
          <h2>{t('Tra cứu chương trình đào tạo', 'Browse degree programs')}</h2>
          <p>
            {t(
              'Khung chương trình đào tạo chính quy, danh mục học phần chuẩn hóa, điều kiện tiên quyết và tài liệu trích xuất từ các Trường/Khoa.',
              'Standard curriculum frameworks, course catalogs, prerequisites, and source documents from HUST Schools & Faculties.',
            )}
          </p>
        </div>
        <div className="program-browser__header-stats">
          <div className="program-stat-capsule gemini-pill">
            <BookOpen size={15} color="var(--brand-accent)" />
            <span><strong>{programs.length || 68}</strong> {t('Ngành đào tạo', 'Programs')}</span>
          </div>
          <div className="program-stat-capsule gemini-pill">
            <School size={15} color="var(--brand-gold)" />
            <span><strong>{t('ĐH Bách Khoa', 'HUST')}</strong> {t('Hà Nội', 'Hanoi')}</span>
          </div>
        </div>
      </header>

      {/* Mobile view segmented switch */}
      <div className="program-mobile-switch">
        <button
          type="button"
          className={`program-mobile-switch-btn gemini-pill ${mobileTab === 'list' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('list')}
        >
          <BookOpen size={14} />
          <span>{t('Danh sách', 'List')} ({filtered.length})</span>
        </button>
        <button
          type="button"
          className={`program-mobile-switch-btn gemini-pill ${mobileTab === 'detail' ? 'is-active' : ''}`}
          onClick={() => setMobileTab('detail')}
        >
          <GraduationCap size={14} />
          <span>{t('Chi tiết:', 'Detail:')} {selected || t('CTĐT', 'Program')}</span>
        </button>
      </div>

      {/* Main 2-Column Layout */}
      <div className="program-browser__layout">
        {/* Left Column: Programs List */}
        <nav className={`program-browser__list glass-panel ${mobileTab === 'detail' ? 'mobile-hidden' : ''}`} aria-label={t('Danh sách chương trình', 'Program directory')}>
          <div className="program-browser__search-header">
            <label htmlFor="program-search" className="program-browser__search-label">
              <span>{t('Tìm kiếm ngành học', 'Search programs')}</span>
              <span className="program-count-badge gemini-pill">{filtered.length} {t('ngành', 'programs')}</span>
            </label>
            
            {/* Search Pill Input */}
            <div className="program-search-bar gemini-pill">
              <Search size={15} color="var(--text-muted)" className="program-search-icon" />
              <input 
                id="program-search" 
                value={query} 
                onChange={e => setQuery(e.target.value)} 
                placeholder={t('Mã ngành (ET1, IT1...), tên ngành, khoa...', 'Code (ET1, IT1...), name, school...')} 
              />
              {query && (
                <button 
                  type="button" 
                  onClick={() => setQuery('')} 
                  className="program-search-clear"
                  title={t('Xóa tìm kiếm', 'Clear search')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Quick Filter Segment Chips */}
            <div className="program-filter-tabs">
              <button
                type="button"
                className={`program-filter-tab gemini-pill ${selectedFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setSelectedFilter('all')}
              >
                {t('Tất cả', 'All')} ({programs.length})
              </button>
              <button
                type="button"
                className={`program-filter-tab gemini-pill ${selectedFilter === 'supported' ? 'is-active' : ''}`}
                onClick={() => setSelectedFilter('supported')}
              >
                <Sparkles size={12} color={selectedFilter === 'supported' ? 'var(--brand-accent)' : 'currentColor'} />
                {t('Có rà soát tiến độ', 'Audit supported')}
              </button>
            </div>
          </div>

          {/* Scrollable Results List */}
          <div className="program-browser__results">
            {filtered.map(p => {
              const isSelected = selected === p.admission_code;
              const hasAudit = Boolean(p.curriculum_supported || (p.supported_cohorts && p.supported_cohorts.length > 0));

              return (
                <button 
                  key={p.admission_code} 
                  type="button" 
                  aria-pressed={isSelected}
                  className={`program-card-item ${isSelected ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelected(p.admission_code);
                    setMobileTab('detail');
                  }}
                >
                  <div className="program-card-item__top">
                    <span className="program-code-badge gemini-pill">
                      {p.admission_code}
                    </span>
                    {hasAudit && (
                      <span className="program-audit-pill gemini-pill" title={t('Hỗ trợ rà soát tiến độ tốt nghiệp tự động', 'Automatic graduation audit supported')}>
                        <Sparkles size={11} />
                        <span>{t('Rà soát K67-K69', 'Audit K67–K69')}</span>
                      </span>
                    )}
                  </div>
                  
                  <div className="program-card-item__name">
                    {p.name}
                  </div>
                  
                  <div className="program-card-item__faculty">
                    <Building size={12} className="faculty-icon" />
                    <span>{p.faculty || t('Đại học Bách Khoa Hà Nội', 'Hanoi University of Science and Technology')}</span>
                  </div>
                </button>
              );
            })}

            {!filtered.length && (
              <div className="program-empty-state">
                <Search size={28} color="var(--text-muted)" />
                <p>{t(`Không tìm thấy ngành khớp từ khóa "${query}".`, `No programs match "${query}".`)}</p>
                <button 
                  type="button" 
                  className="btn-secondary gemini-pill"
                  onClick={() => { setQuery(''); setSelectedFilter('all'); }}
                >
                  {t('Đặt lại bộ lọc', 'Reset filters')}
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Right Column: Program Detail */}
        <div className={`program-browser__detail glass-panel ${mobileTab === 'list' ? 'mobile-hidden' : ''}`} aria-live="polite">
          {error ? (
            <div className="program-error-state" role="alert">
              <Info size={28} color="var(--danger)" />
              <p>{error}</p>
              <button type="button" className="btn-primary gemini-pill" onClick={() => setRetry(v => v + 1)}>
                <RotateCcw size={15} />
                <span>{t('Thử lại', 'Retry')}</span>
              </button>
            </div>
          ) : loading ? (
            <div className="program-loading-state">
              <div className="apple-siri-indicator">
                <span className="apple-siri-dot" />
                <span className="apple-siri-dot" />
                <span className="apple-siri-dot" />
              </div>
              <p>{t('Đang tải cấu trúc chương trình đào tạo...', 'Loading curriculum structure...')}</p>
            </div>
          ) : data && (
            <div className="program-detail-view">
              {/* Mobile Back Button */}
              <button 
                type="button" 
                className="program-mobile-back-btn gemini-pill"
                onClick={() => setMobileTab('list')}
              >
                {t(`← Quay lại danh sách ${programs.length || 68} ngành`, `← Back to ${programs.length || 68} programs`)}
              </button>

              {/* Program Hero Card */}
              <div className="program-hero-card">
                <div className="program-hero-card__tags">
                  <span className="program-hero-code gemini-pill">
                    {data.program.admission_code}
                  </span>
                  {data.program.language && (
                    <span className="program-hero-badge gemini-pill">
                      <Globe size={13} />
                      <span>{data.program.language}</span>
                    </span>
                  )}
                  {data.program.curriculum_supported && (
                    <span className="program-hero-badge badge-success gemini-pill">
                      <CircleCheck size={13} />
                      <span>{t('Chuẩn hóa rà soát tốt nghiệp', 'Normalized for degree audit')}</span>
                    </span>
                  )}
                </div>

                <h1 className="program-hero-title">{data.program.name}</h1>
                
                <div className="program-hero-meta">
                  <div className="program-hero-meta__item">
                    <Building size={14} color="var(--text-muted)" />
                    <span>{data.program.faculty}</span>
                  </div>
                  {data.program.supported_cohorts?.length > 0 && (
                    <div className="program-hero-meta__item">
                      <Sparkles size={14} color="var(--brand-accent)" />
                      <span>{t('Khóa áp dụng rà soát:', 'Supported cohorts:')} <strong>{data.program.supported_cohorts.join(', ')}</strong></span>
                    </div>
                  )}
                </div>
              </div>

              {/* Curriculum Version Selector Bar */}
              <div className="curriculum-version-toolbar">
                <div className="curriculum-version-select-box">
                  <FileText size={16} color="var(--brand-accent)" className="select-icon" />
                  <div className="select-content">
                    <label htmlFor="curriculum-version" className="select-label">{t('Phiên bản / Tài liệu CTĐT:', 'Curriculum version / document:')}</label>
                    <select 
                      id="curriculum-version" 
                      value={version} 
                      onChange={e => { setVersion(e.target.value); setCourseQuery(''); }}
                      className="curriculum-select-input"
                    >
                      {(data.curricula || []).map(c => (
                        <option key={c.id} value={c.id}>
                          {c.id} · {c.course_count} {t('học phần', 'courses')} · {c.applies_to_cohorts?.join(', ') || t('Áp dụng chung', 'General')}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Quick Action Links */}
                <div className="curriculum-actions">
                  {sourceLink(curriculum?.source_url) && (
                    <a 
                      href={curriculum.source_url} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="btn-secondary gemini-pill"
                      title={t('Xem tài liệu gốc từ cổng đào tạo', 'View original document on CTT')}
                    >
                      <ExternalLink size={14} />
                      <span>{t('Nguồn tài liệu CTT', 'CTT source document')}</span>
                    </a>
                  )}
                  {data.program.detail_url && (
                    <a 
                      href={data.program.detail_url} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="btn-secondary gemini-pill"
                      title={t('Xem thông tin tuyển sinh Bách Khoa', 'View HUST admissions info')}
                    >
                      <ArrowUpRight size={14} />
                      <span>{t('Đề án tuyển sinh', 'Admissions overview')}</span>
                    </a>
                  )}
                </div>
              </div>

              {curriculum ? (
                <>
                  {/* Bento Metrics Overview */}
                  <div className="curriculum-bento-grid">
                    <div className="curriculum-bento-card">
                      <div className="curriculum-bento-icon">
                        <Award size={20} color="var(--brand-accent)" />
                      </div>
                      <div className="curriculum-bento-info">
                        <span className="bento-label">{t('Tổng tín chỉ nguồn ghi', 'Total listed credits')}</span>
                        <strong className="bento-value">
                          {curriculum.total_credits ? `${curriculum.total_credits} ${t('TC', 'cr')}` : t('Theo nhóm nguồn', 'By block')}
                        </strong>
                      </div>
                    </div>

                    <div className="curriculum-bento-card">
                      <div className="curriculum-bento-icon">
                        <BookOpen size={20} color="var(--brand-gold)" />
                      </div>
                      <div className="curriculum-bento-info">
                        <span className="bento-label">{t('Học phần đã trích xuất', 'Extracted courses')}</span>
                        <strong className="bento-value">{totalCoursesInCurriculum} {t('môn', 'courses')}</strong>
                      </div>
                    </div>

                    <div className="curriculum-bento-card">
                      <div className="curriculum-bento-icon">
                        <Layers size={20} color="var(--success)" />
                      </div>
                      <div className="curriculum-bento-info">
                        <span className="bento-label">{t('Khối kiến thức / Nhóm', 'Knowledge blocks')}</span>
                        <strong className="bento-value">{curriculum.groups?.length || 0} {t('nhóm', 'blocks')}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Scope & Verification Notice Callout */}
                  <div className={`program-scope-card ${data.program.curriculum_supported ? 'is-supported' : 'is-reference'}`}>
                    <div className="scope-icon-wrapper">
                      {data.program.curriculum_supported ? (
                        <CircleCheck size={20} color="var(--success)" />
                      ) : (
                        <Info size={20} color="var(--brand-accent)" />
                      )}
                    </div>
                    <div className="scope-text">
                      <strong>{t('Lưu ý phạm vi đối chiếu:', 'Verification scope:')}</strong>
                      <span>
                        {curriculum.scope_note || t(
                          'Dữ liệu học phần dùng để tra cứu mã môn, khối lượng kiến thức và điều kiện tiên quyết.',
                          'Course data is provided for looking up course codes, credit blocks, and prerequisites.',
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Collapsible Source Notes & Graduation Rules */}
                  {(curriculum.graduation_rule || (curriculum.notes && curriculum.notes.length > 0)) && (
                    <div className="program-notes-accordion">
                      <button 
                        type="button" 
                        className="program-notes-trigger"
                        onClick={() => setIsNotesOpen(prev => !prev)}
                      >
                        <div className="trigger-left">
                          <FileCheck size={16} color="var(--brand-accent)" />
                          <span>{t('Quy tắc tốt nghiệp & Ghi chú đối chiếu nguồn', 'Graduation rules & source notes')} ({curriculum.notes?.length || 1})</span>
                        </div>
                        {isNotesOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>

                      {isNotesOpen && (
                        <div className="program-notes-content">
                          {curriculum.graduation_rule && (
                            <div className="graduation-rule-block">
                              <strong>{t('Quy tắc xét công nhận tốt nghiệp:', 'Graduation recognition rule:')}</strong>
                              <p>{curriculum.graduation_rule}</p>
                            </div>
                          )}
                          {curriculum.notes?.length > 0 && (
                            <ul className="notes-list">
                              {curriculum.notes.map((note, i) => (
                                <li key={i}>{note}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* In-Document Course Search Bar */}
                  <div className="course-search-section">
                    <div className="course-search-header">
                      <div className="course-search-title">
                        <FileSpreadsheet size={18} color="var(--brand-accent)" />
                        <h3>{t('Khung chương trình chi tiết theo nhóm môn', 'Detailed curriculum by block')}</h3>
                      </div>
                      <span className="course-search-badge gemini-pill">
                        {courseQuery.trim()
                          ? t(`Khớp ${matchingCoursesCount}/${totalCoursesInCurriculum} môn`, `Matched ${matchingCoursesCount}/${totalCoursesInCurriculum}`)
                          : t(`Tổng cộng ${totalCoursesInCurriculum} học phần`, `${totalCoursesInCurriculum} courses total`)}
                      </span>
                    </div>

                    <div className="course-search-input-wrapper gemini-pill">
                      <Search size={16} color="var(--text-muted)" />
                      <input 
                        id="course-search" 
                        value={courseQuery} 
                        onChange={e => setCourseQuery(e.target.value)} 
                        placeholder={t('Lọc nhanh học phần theo mã (SSH1111, MI1110...) hoặc tên môn học...', 'Filter by course code (SSH1111, MI1110...) or name...')} 
                      />
                      {courseQuery && (
                        <button 
                          type="button" 
                          onClick={() => setCourseQuery('')} 
                          className="course-search-clear"
                          title={t('Xóa tìm kiếm', 'Clear search')}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Course Groups & Styled Tables */}
                  <div className="curriculum-groups-container">
                    {curriculum.groups.map((group, i) => {
                      const courses = (group.courses || []).filter(matchesCourse);
                      if (courseQuery && !courses.length) return null;

                      return (
                        <section className="curriculum-group-card" key={i}>
                          <div className="curriculum-group-header">
                            <div className="group-header-left">
                              <span className="group-index-dot" />
                              <h4>{group.name}</h4>
                            </div>
                            <div className="group-header-badges">
                              {group.required_credits != null ? (
                                <span className="badge badge-indigo gemini-pill">
                                  {t('Yêu cầu:', 'Required:')} {group.required_credits} {t('TC', 'cr')}
                                </span>
                              ) : (
                                <span className="badge badge-purple gemini-pill">
                                  {t('Theo khung nhóm', 'Per block')}
                                </span>
                              )}
                              <span className="badge badge-hust gemini-pill">
                                {courses.length} {t('môn', 'courses')}
                              </span>
                            </div>
                          </div>

                          {courses.length ? (
                            <div className="curriculum-table-wrapper">
                              <table className="curriculum-table">
                                <thead>
                                  <tr>
                                    <th style={{ width: '130px' }}>{t('Mã học phần', 'Code')}</th>
                                    <th>{t('Tên học phần', 'Course name')}</th>
                                    <th style={{ width: '80px', textAlign: 'center' }}>{t('Số TC', 'Credits')}</th>
                                    <th style={{ width: '100px', textAlign: 'center' }}>{t('Kỳ gợi ý', 'Term')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {courses.map((c, j) => (
                                    <tr key={j}>
                                      <td>
                                        <span className="course-code-pill gemini-pill">
                                          {c.code || '—'}
                                        </span>
                                      </td>
                                      <td>
                                        <div className="course-name-cell">
                                          <span className="course-name-main">{c.name || t('Chưa có tên học phần', 'Untitled course')}</span>
                                        </div>
                                      </td>
                                      <td style={{ textAlign: 'center' }}>
                                        <span className="course-credits-pill gemini-pill">
                                          {c.credits != null ? `${c.credits} ${t('TC', 'cr')}` : '—'}
                                        </span>
                                      </td>
                                      <td style={{ textAlign: 'center' }}>
                                        <span className="course-semester-pill gemini-pill">
                                          {c.suggested_semester ? t(`Kỳ ${c.suggested_semester}`, `Term ${c.suggested_semester}`) : '—'}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="group-empty-text">{t('Chưa có bảng học phần chi tiết trong phần nguồn này.', 'No detailed course table in this source section.')}</p>
                          )}
                        </section>
                      );
                    })}

                    {courseQuery && !curriculum.groups.some(g => (g.courses || []).some(matchesCourse)) && (
                      <div className="course-search-empty">
                        <Search size={28} color="var(--text-muted)" />
                        <p>{t(`Không tìm thấy học phần nào khớp với từ khóa "${courseQuery}".`, `No courses match "${courseQuery}".`)}</p>
                        <button 
                          type="button" 
                          className="btn-secondary gemini-pill"
                          onClick={() => setCourseQuery('')}
                        >
                          {t('Xóa tìm kiếm', 'Clear search')}
                        </button>
                      </div>
                    )}

                    {!curriculum.groups.length && (
                      <div className="curriculum-empty-groups">
                        <Info size={24} color="var(--text-muted)" />
                        <p>{t('Nguồn hiện chỉ có thông tin giới thiệu; chưa công bố bảng học phần để trích xuất.', 'The source only contains overview info; no course table has been published yet.')}</p>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="curriculum-no-data">
                  <Info size={24} color="var(--text-muted)" />
                  <p>{t('Chưa có tài liệu trích xuất cho ngành này.', 'No extracted curriculum document available for this program.')}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
