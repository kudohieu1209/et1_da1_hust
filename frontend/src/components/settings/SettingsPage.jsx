import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, LogOut } from 'lucide-react';
import AboutPanel from '../account/AboutPanel';
import AccountSecurity from '../account/AccountSecurity';
import ProfileSettings from '../account/ProfileSettings';
import AdvisingMemory from '../account/AdvisingMemory';
import Avatar from '../account/Avatar';
import { buildStudentSummary } from '../account/studentSummary';
import { SECTIONS } from './settingsSections';
import GeneralSettings from './GeneralSettings';
import DataControls from './DataControls';
import SchoolSync from './SchoolSync';
import useDialogFocus from './useDialogFocus';
import '../account/account.css';
import './settings.css';

export default function SettingsPage({
  isOpen, onClose, section = 'general', onSectionChange, onConversationsChanged,
  theme, setTheme, language, setLanguage, studentProfile, auditData, onProfileUpdated,
  account, onPasswordChanged, onLogout, onShowToast,
}) {
  const t = (vi, en) => language === 'vi' ? vi : en;
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 768px)').matches);
  const ref = useRef(null);
  const panelRef = useRef(null);
  useDialogFocus(ref, onClose, isOpen);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const change = () => setMobile(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (!isOpen) return;
    panelRef.current?.scrollTo(0, 0);
    if (mobile) ref.current?.querySelector('[data-settings-back]')?.focus();
  }, [section, isOpen, mobile]);
  if (!isOpen) return null;
  const active = SECTIONS.find(item => item.id === section) || SECTIONS[0];
  const list = mobile && section === '';
  const summary = buildStudentSummary(studentProfile, auditData);
  const select = id => onSectionChange(id);
  const handleTabKeyDown = event => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const index = SECTIONS.findIndex(item => item.id === active.id);
    const next = SECTIONS[event.key === 'Home' ? 0 : event.key === 'End' ? SECTIONS.length - 1 : (index + step + SECTIONS.length) % SECTIONS.length];
    select(next.id);
    ref.current?.querySelector(`#settings-tab-${next.id}`)?.focus();
  };
  return <div ref={ref} className={`settings-page${mobile ? ' settings-page--mobile' : ''}`} role="dialog" aria-modal="true" aria-label={t('Cài đặt', 'Settings')} tabIndex={-1}>
    {!mobile && <aside className="settings-sidebar">
      <button type="button" className="settings-back" onClick={onClose}><ArrowLeft size={18} />{t('Quay lại', 'Back')}</button>
      <h2>{t('Cài đặt', 'Settings')}</h2>
      <nav role="tablist" aria-label={t('Mục cài đặt', 'Settings sections')} aria-orientation="vertical" onKeyDown={handleTabKeyDown}>
        {SECTIONS.map(({ id, vi, en, icon: Icon }) => <button key={id} id={`settings-tab-${id}`} type="button" role="tab" aria-selected={active.id === id} aria-controls="settings-panel" tabIndex={active.id === id ? 0 : -1} className="settings-nav-item" onClick={() => select(id)}><Icon size={18} />{t(vi, en)}</button>)}
      </nav>
    </aside>}
    {mobile && <header className="settings-mobile-header"><button data-settings-back type="button" className="settings-close" aria-label={list ? t('Đóng cài đặt', 'Close settings') : t('Quay lại danh sách cài đặt', 'Back to settings list')} onClick={list ? onClose : () => select('')}><ArrowLeft size={21} /></button><span>{list ? t('Cài đặt', 'Settings') : t(active.vi, active.en)}</span></header>}
    {list ? <div className="settings-mobile-list">
      <button className="settings-identity" type="button" onClick={() => select('profile')}><Avatar avatar={summary.avatar} initial={summary.initial} size={52} /><span><strong>{summary.name || account?.student_name || t('Tài khoản của bạn', 'Your account')}</strong><small>{summary.studentId || account?.student_id}</small></span><ChevronRight size={18} /></button>
      {[SECTIONS.slice(0, 3), SECTIONS.slice(3)].map((group, index) => <nav key={index} className="settings-mobile-group" aria-label={index === 0 ? t('Tùy chỉnh', 'Preferences') : t('Quản lý', 'Management')}>{group.map(({ id, vi, en, icon: Icon }) => <button key={id} type="button" className="settings-nav-item" onClick={() => select(id)}><Icon size={19} /><span>{t(vi, en)}</span><ChevronRight size={17} /></button>)}</nav>)}
      <button type="button" className="settings-logout" onClick={onLogout}><LogOut size={18} />{t('Đăng xuất', 'Log out')}</button>
    </div> : <div ref={panelRef} className="settings-content-scroll">
      <div id="settings-panel" className="settings-content" role={mobile ? undefined : 'tabpanel'} aria-labelledby={mobile ? 'settings-section-title' : `settings-tab-${active.id}`}>
        <h1 id="settings-section-title">{t(active.vi, active.en)}</h1>
        {active.id === 'general' && <GeneralSettings theme={theme} setTheme={setTheme} language={language} setLanguage={setLanguage} />}
        {active.id === 'profile' && <ProfileSettings studentProfile={studentProfile} auditData={auditData} language={language} onProfileUpdated={onProfileUpdated} onOpenSchoolSync={() => onSectionChange('school')} onShowToast={onShowToast} />}
        {active.id === 'school' && <SchoolSync studentProfile={studentProfile} auditData={auditData} language={language} onProfileUpdated={onProfileUpdated} onShowToast={onShowToast} />}
        {active.id === 'memory' && <AdvisingMemory language={language} />}
        {active.id === 'data' && <DataControls language={language} onConversationsChanged={onConversationsChanged} onShowToast={onShowToast} />}
        {active.id === 'account' && <AccountSecurity account={account} language={language} onPasswordChanged={onPasswordChanged} onLogout={onLogout} />}
        {active.id === 'about' && <AboutPanel language={language} isAdmin={Boolean(account?.is_admin)} />}
      </div>
    </div>}
  </div>;
}
