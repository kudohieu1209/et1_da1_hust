import { Brain, Database, Info, KeyRound, RefreshCw, SlidersHorizontal, UserRound } from 'lucide-react';

export const SECTIONS = [
  { id: 'general', vi: 'Chung', en: 'General', icon: SlidersHorizontal },
  { id: 'profile', vi: 'Hồ sơ', en: 'Profile', icon: UserRound },
  { id: 'school', vi: 'Kết nối CTT', en: 'CTT sync', icon: RefreshCw },
  { id: 'memory', vi: 'Cá nhân hóa', en: 'Personalization', icon: Brain },
  { id: 'data', vi: 'Dữ liệu & đoạn chat', en: 'Data & chats', icon: Database },
  { id: 'account', vi: 'Tài khoản & bảo mật', en: 'Account & security', icon: KeyRound },
  { id: 'about', vi: 'Giới thiệu', en: 'About', icon: Info },
];
