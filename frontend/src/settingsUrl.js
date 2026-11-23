import { SECTIONS } from './components/settings/settingsSections.js';

export function settingsSectionFromUrl(urlValue) {
  const section = new URL(urlValue).searchParams.get('settings');
  if (section === null || section === '') return section;
  return SECTIONS.some(item => item.id === section) ? section : 'general';
}

export function urlWithSettings(urlValue, section) {
  const url = new URL(urlValue);
  if (section === null) url.searchParams.delete('settings');
  else url.searchParams.set('settings', SECTIONS.some(item => item.id === section) ? section : '');
  return url.toString();
}
