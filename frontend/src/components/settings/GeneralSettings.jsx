import React from 'react';
import MascotPicker from '../MascotPicker';
import { SettingsGroup, SettingsRow, Segmented, ThemeCards } from './SettingsControls';

export default function GeneralSettings({ theme, setTheme, language, setLanguage }) {
  const t = (vi, en) => language === 'vi' ? vi : en;
  return <>
    <SettingsGroup title={t('Giao diện', 'Appearance')}><div className="settings-group-padding"><ThemeCards value={theme} onChange={setTheme} language={language} /><p className="settings-hint">{t('Chọn giao diện bạn thích, hoặc dùng cài đặt của thiết bị.', 'Choose your look, or follow your device settings.')}</p></div></SettingsGroup>
    <SettingsGroup><SettingsRow label={t('Ngôn ngữ', 'Language')} description={t('Áp dụng cho giao diện. Trợ lý trả lời bằng tiếng Việt.', 'Interface language. The assistant answers in Vietnamese.')}><Segmented label={t('Ngôn ngữ', 'Language')} value={language} onChange={setLanguage} options={[{ value: 'vi', label: 'Tiếng Việt' }, { value: 'en', label: 'English' }]} /></SettingsRow></SettingsGroup>
    <SettingsGroup title={t('Linh vật', 'Companion')}><div className="settings-group-padding"><MascotPicker language={language} /></div></SettingsGroup>
  </>;
}
