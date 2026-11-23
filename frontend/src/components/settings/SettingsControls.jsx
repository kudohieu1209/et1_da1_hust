import React from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';

export function SettingsGroup({ title, children, danger = false }) {
  return <section className={`settings-group${danger ? ' settings-group--danger' : ''}`}>
    {title && <h2 className="settings-group-title">{title}</h2>}
    <div className="settings-group-body">{children}</div>
  </section>;
}

export function SettingsRow({ label, description, children }) {
  return <div className="settings-row"><div className="settings-row-copy"><div className="settings-row-label">{label}</div>{description && <p>{description}</p>}</div><div className="settings-row-control">{children}</div></div>;
}

export function Segmented({ label, value, options, onChange }) {
  return <div className="settings-segment" role="radiogroup" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" role="radio" aria-checked={value === option.value} onClick={() => onChange(option.value)}>{option.icon}{option.label}</button>)}
  </div>;
}

export function Switch({ label, checked, onChange, disabled = false }) {
  return <button type="button" className="settings-switch" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>;
}

export function ThemeCards({ value, onChange, language }) {
  const vi = language === 'vi';
  const options = [{ value: 'system', label: vi ? 'Hệ thống' : 'System', icon: Monitor }, { value: 'light', label: vi ? 'Sáng' : 'Light', icon: Sun }, { value: 'dark', label: vi ? 'Tối' : 'Dark', icon: Moon }];
  return <div className="settings-theme-cards" role="radiogroup" aria-label={vi ? 'Giao diện' : 'Appearance'}>
    {options.map(({ value: choice, label, icon: Icon }) => <button type="button" role="radio" aria-checked={value === choice} key={choice} className="settings-theme-card" onClick={() => onChange(choice)}>
      <span className={`settings-theme-preview settings-theme-preview--${choice}`} aria-hidden="true"><span className="settings-preview-sidebar" /><span className="settings-preview-chat"><i /><i /><i /><span /></span></span>
      <span className="settings-theme-label"><Icon size={16} />{label}{value === choice && <Check size={15} />}</span>
    </button>)}
  </div>;
}
