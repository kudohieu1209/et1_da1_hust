import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  PanelLeft, 
  PanelLeftOpen, 
  Sparkles, 
  MoreHorizontal,
  PenLine,
  Pencil,
  Pin,
  Share,
  Archive,
  Trash2,
  TrendingUp
} from 'lucide-react';
import Sidebar from './components/Sidebar';
import ChatTab from './components/ChatTab';
import AuditTab from './components/AuditTab';
import ProgramsTab from './components/ProgramsTab';
import ImproveTab from './components/ImproveTab';
import ScheduleTab from './components/ScheduleTab';
import StudentServicesTab from './components/StudentServicesTab';
import SettingsPage from './components/settings/SettingsPage';
import { settingsSectionFromUrl, urlWithSettings } from './settingsUrl';
import AuthScreen from './components/auth/AuthScreen';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { UNAUTHORIZED_EVENT, apiFetch, apiUrl } from './api';
import { conversationIdFromUrl, urlWithConversationId } from './conversationUrl';
import useAppViewport from './useAppViewport';

const DEFAULT_IMPROVE_STATE = {
  targets: {},
  upcomingGrades: {},
  customCredits: {},
  activeTab: 'retake',
  filter: 'all',
  goal: { cpa: '', grade: 'B+', scope: undefined, newGrade: 'B' },
};

function updateConversationUrl(conversationId) {
  window.history.replaceState(window.history.state, '', urlWithConversationId(window.location.href, conversationId));
}

function getEffectiveTheme(themeChoice) {
  if (themeChoice === 'light' || themeChoice === 'dark') {
    return themeChoice;
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export default function App() {
  useAppViewport();
  // undefined: đang kiểm tra phiên; null: chưa đăng nhập; object: tài khoản từ /api/auth/me.
  const [account, setAccount] = useState(undefined);
  const [authNotice, setAuthNotice] = useState(null);
  const [activeTab, setActiveTab] = useState('chat');
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 768);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => typeof window !== 'undefined' ? window.innerWidth > 768 : true);
  const [isSidebarToggleHovered, setIsSidebarToggleHovered] = useState(false);
  const [studentProfile, setStudentProfile] = useState(null);
  const [auditData, setAuditData] = useState(null);
  const [improveState, setImproveState] = useState(DEFAULT_IMPROVE_STATE);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);

  // Theme & Language Settings (persisted in localStorage)
  // Mặc định: 'system' (theo hệ điều hành). Người dùng có thể chọn 'light' hoặc 'dark'.
  const [theme, setTheme] = useState(() => {
    const explicit = localStorage.getItem('hust_advisor_theme_explicit') === 'true';
    const saved = localStorage.getItem('hust_advisor_theme');
    return explicit && (saved === 'light' || saved === 'dark' || saved === 'system') ? saved : 'system';
  });
  const [language, setLanguage] = useState(() => localStorage.getItem('hust_advisor_lang') || 'vi');
  const [settingsSection, setSettingsSection] = useState(() => settingsSectionFromUrl(window.location.href));
  const [settingsHistoryOwner] = useState(() => crypto.randomUUID());
  const closingSettings = useRef(false);
  const removedConversationIds = useRef(new Set());
  const sessionEpochRef = useRef(0);
  const fetchAbortRef = useRef(null);

  // Conversation menu, pinning and archive state
  const [isChatMenuOpen, setIsChatMenuOpen] = useState(false);
  const [isChatPinned, setIsChatPinned] = useState(false);
  const [renameModal, setRenameModal] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);
  const chatMenuRef = useRef(null);
  const pendingLinkedConversationId = useRef(
    conversationIdFromUrl(window.location.href)
  );
  const backStateRef = useRef({});
  backStateRef.current = {
    isMobile,
    isSidebarOpen,
    isChatMenuOpen,
    renameModal,
    activeTab,
  };

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 2500);
  }, []);

  useEffect(() => () => {
    clearTimeout(toastTimerRef.current);
    fetchAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (chatMenuRef.current && !chatMenuRef.current.contains(e.target)) {
        setIsChatMenuOpen(false);
      }
    };
    if (isChatMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isChatMenuOpen]);

  useEffect(() => {
    let wasMobile = window.innerWidth <= 768;
    const handleResize = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (mobile && !wasMobile) {
        setIsSidebarOpen(false);
      }
      wasMobile = mobile;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Xử lý nút Back của Android: đóng ngăn kéo/menu/modal/cài đặt hoặc quay về Chat trước khi thoát app
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let sub;
    const registerBackHandler = async () => {
      sub = await CapApp.addListener('backButton', ({ canGoBack }) => {
        const current = backStateRef.current;
        if (current.isMobile && current.isSidebarOpen) {
          setIsSidebarOpen(false);
          return;
        }
        if (current.isChatMenuOpen) {
          setIsChatMenuOpen(false);
          return;
        }
        if (current.renameModal) {
          setRenameModal(null);
          return;
        }
        const settingsOpen = settingsSectionFromUrl(window.location.href) !== null;
        const modalCount = document.querySelectorAll('[aria-modal="true"]').length;
        if (modalCount > (settingsOpen ? 1 : 0)) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          return;
        }
        if (settingsOpen) {
          if (window.history.state?.settingsOwner !== settingsHistoryOwner) {
            window.history.replaceState({}, '', urlWithSettings(window.location.href, null));
            setSettingsSection(null);
          } else if (canGoBack || window.history.length > 1) {
            window.history.back();
          } else {
            window.history.replaceState({}, '', urlWithSettings(window.location.href, null));
            setSettingsSection(null);
          }
          return;
        }
        const dismissible = document.querySelector('[data-back-dismiss="true"]');
        if (dismissible instanceof HTMLElement) {
          dismissible.click();
          return;
        }
        if (current.activeTab !== 'chat') {
          setActiveTab('chat');
          return;
        }
        if (canGoBack || window.history.length > 1) {
          window.history.back();
        } else {
          CapApp.exitApp();
        }
      });
    };
    registerBackHandler();

    return () => {
      if (sub && typeof sub.remove === 'function') {
        sub.remove();
      }
    };
  }, [settingsHistoryOwner]);

  // Update body class when theme changes (supports 'system', 'light', 'dark')
  useEffect(() => {
    localStorage.setItem('hust_advisor_theme', theme);
    const applyTheme = () => {
      const active = getEffectiveTheme(theme);
      if (active === 'light') {
        document.body.classList.add('light-theme');
      } else {
        document.body.classList.remove('light-theme');
      }
      try {
        if (window.AndroidThemeBridge?.setStatusBarStyle) {
          window.AndroidThemeBridge.setStatusBarStyle(active);
        }
      } catch {}
    };

    applyTheme();

    if (theme === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyTheme();
      media.addEventListener('change', listener);
      return () => media.removeEventListener('change', listener);
    }
  }, [theme]);

  // Persist language
  useEffect(() => {
    localStorage.setItem('hust_advisor_lang', language);
  }, [language]);

  const languageRef = useRef(language);
  languageRef.current = language;

  const fetchInitialData = useCallback(async (epoch = sessionEpochRef.current) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    try {
      const [resProfile, resAudit] = await Promise.all([
        apiFetch(apiUrl('/api/student/profile'), { signal: controller.signal }),
        apiFetch(apiUrl('/api/student/audit'), { signal: controller.signal })
      ]);
      if (controller.signal.aborted || epoch !== sessionEpochRef.current) return null;

      let profile = null;
      if (resProfile.ok) {
        profile = await resProfile.json();
        if (controller.signal.aborted || epoch !== sessionEpochRef.current) return null;
        setStudentProfile(profile);
      }
      if (resAudit.ok) {
        const audit = await resAudit.json();
        if (controller.signal.aborted || epoch !== sessionEpochRef.current) return null;
        setAuditData(audit);
      }
      return profile;
    } catch (err) {
      if (err.name === 'AbortError') return null;
      console.error('Lỗi kết nối Backend:', err);
      return null;
    }
  }, []);

  // Xóa mọi dữ liệu của người vừa đăng xuất để người sau không thấy.
  const resetSession = useCallback((notice = null) => {
    sessionEpochRef.current += 1;
    fetchAbortRef.current?.abort();
    pendingLinkedConversationId.current = null;
    setAccount(null);
    setAuthNotice(notice);
    setStudentProfile(null);
    setAuditData(null);
    setImproveState(DEFAULT_IMPROVE_STATE);
    setConversations([]);
    setActiveConversationId(null);
    setIsChatPinned(false);
    setActiveTab('chat');
    setSettingsSection(null);
    window.history.replaceState(
      {},
      '',
      urlWithSettings(urlWithConversationId(window.location.href, null), null),
    );
    setChatKey(prev => prev + 1);
  }, []);

  const checkSession = useCallback(async () => {
    const epoch = sessionEpochRef.current;
    try {
      const res = await apiFetch(apiUrl('/api/auth/me'));
      if (epoch !== sessionEpochRef.current) return;
      if (!res.ok) {
        setAccount(null);
        return;
      }
      const userAccount = await res.json();
      if (epoch !== sessionEpochRef.current) return;
      setAccount(userAccount);
      fetchInitialData(epoch);
    } catch (err) {
      if (epoch !== sessionEpochRef.current) return;
      console.error('Lỗi kết nối Backend:', err);
      setAuthNotice(languageRef.current === 'vi' ? 'Không thể kết nối tới máy chủ' : 'Cannot connect to server');
      setAccount(null);
    }
  }, [fetchInitialData]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  // Bất kỳ API nào trả 401 (phiên hết hạn/bị thu hồi) thì quay về màn đăng nhập.
  useEffect(() => {
    const handleUnauthorized = () => resetSession('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, [resetSession]);

  const handleAuthenticated = async (accountData) => {
    const epoch = sessionEpochRef.current;
    setAccount(accountData);
    setAuthNotice(null);
    const profile = await fetchInitialData(epoch);
    if (epoch !== sessionEpochRef.current) return;
    // Tài khoản mới chưa có bảng điểm: mở mục Kết nối CTT trong Cài đặt.
    if (profile && !(profile.transcript || []).length) {
      handleOpenSettings('school');
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch(apiUrl('/api/auth/logout'), { method: 'POST' });
    } catch (err) {
      console.error('Lỗi đăng xuất:', err);
    }
    resetSession();
  };

  const handlePasswordChanged = () => {
    resetSession('Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.');
  };

  const [chatKey, setChatKey] = useState(0);

  const refreshConversations = async (studentId = studentProfile?.info?.student_id) => {
    if (!studentId) return;
    const epoch = sessionEpochRef.current;
    try {
      const res = await apiFetch(apiUrl('/api/conversations'));
      if (epoch !== sessionEpochRef.current) return;
      if (res.ok) {
        const data = await res.json();
        if (epoch !== sessionEpochRef.current) return;
        const nextConversations = data.conversations || [];
        setConversations(nextConversations);

        const linkedId = pendingLinkedConversationId.current;
        const linkedConversation = nextConversations.find(item => item.id === linkedId);
        if (linkedConversation) {
          setActiveTab('chat');
          setActiveConversationId(linkedId);
          setIsChatPinned(Boolean(linkedConversation.is_pinned));
          setChatKey(prev => prev + 1);
        }
        pendingLinkedConversationId.current = null;
        return nextConversations;
      }
    } catch (err) {
      console.error('Lỗi tải lịch sử hội thoại:', err);
    }
  };

  useEffect(() => {
    const studentId = studentProfile?.info?.student_id;
    if (!studentId) return;
    // Đổi hồ sơ thì không được hiển thị nhầm lịch sử của sinh viên trước.
    setActiveConversationId(null);
    setIsChatPinned(false);
    setImproveState(DEFAULT_IMPROVE_STATE);
    setConversations([]);
    setChatKey(prev => prev + 1);
    refreshConversations(studentId);
  }, [studentProfile?.info?.student_id]);

  const handleNewChat = () => {
    updateConversationUrl(null);
    setActiveTab('chat');
    setActiveConversationId(null);
    setIsChatPinned(false);
    setIsChatMenuOpen(false);
    setChatKey(prev => prev + 1);
  };

  const handleSelectConversation = (conversationId) => {
    const conversation = conversations.find(item => item.id === conversationId);
    updateConversationUrl(conversationId);
    setActiveTab('chat');
    setActiveConversationId(conversationId);
    setIsChatPinned(Boolean(conversation?.is_pinned));
    setChatKey(prev => prev + 1);
  };

  const handleConversationCreated = (conversationId, studentId) => {
    updateConversationUrl(conversationId);
    setActiveConversationId(conversationId);
    refreshConversations(studentId);
  };

  const handleConversationAction = async (action, targetId = activeConversationId, payload = {}) => {
    const cid = targetId || activeConversationId;
    if (!cid) {
      showToast(language === 'vi' ? 'Chưa có đoạn chat để thao tác' : 'No active chat');
      return;
    }
    const targetConv = conversations.find(c => c.id === cid);
    const studentId = studentProfile?.info?.student_id;
    const headers = { 'Content-Type': 'application/json' };
    try {
      if (action === 'rename') {
        const newTitle = (payload?.title || '').trim();
        if (!newTitle) return;
        const res = await apiFetch(apiUrl(`/api/conversations/${cid}`), {
          method: 'PATCH', headers, body: JSON.stringify({ title: newTitle })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        showToast(language === 'vi' ? 'Đã đổi tên đoạn chat' : 'Chat renamed');
      } else if (action === 'pin') {
        const nextPinned = payload?.is_pinned !== undefined
          ? Boolean(payload.is_pinned)
          : (cid === activeConversationId ? !isChatPinned : !targetConv?.is_pinned);
        const res = await apiFetch(apiUrl(`/api/conversations/${cid}`), {
          method: 'PATCH', headers, body: JSON.stringify({ is_pinned: nextPinned })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (cid === activeConversationId) {
          setIsChatPinned(nextPinned);
        }
        showToast(nextPinned ? (language === 'vi' ? 'Đã ghim đoạn chat' : 'Chat pinned') : (language === 'vi' ? 'Đã bỏ ghim đoạn chat' : 'Chat unpinned'));
      } else if (action === 'share') {
        const shareUrl = urlWithConversationId(window.location.href, cid);
        try {
          if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl);
          } else {
            window.prompt(language === 'vi' ? 'Sao chép liên kết đoạn chat:' : 'Copy chat link:', shareUrl);
          }
          showToast(language === 'vi' ? 'Đã sao chép liên kết đoạn chat' : 'Chat link copied to clipboard');
        } catch {
          window.prompt(language === 'vi' ? 'Sao chép liên kết đoạn chat:' : 'Copy chat link:', shareUrl);
        }
        return;
      } else if (action === 'archive') {
        const res = await apiFetch(apiUrl(`/api/conversations/${cid}`), {
          method: 'PATCH', headers, body: JSON.stringify({ is_archived: true })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (cid === activeConversationId) {
          handleNewChat();
        }
        showToast(language === 'vi' ? 'Đã lưu trữ đoạn chat' : 'Chat archived');
      } else if (action === 'delete') {
        const res = await apiFetch(apiUrl(`/api/conversations/${cid}`), {
          method: 'DELETE', headers
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (cid === activeConversationId) {
          handleNewChat();
        }
        showToast(language === 'vi' ? 'Đã xóa đoạn chat' : 'Chat deleted');
      }
      refreshConversations(studentId);
    } catch (err) {
      console.error('Lỗi cập nhật đoạn chat:', err);
      showToast(language === 'vi' ? 'Không thể cập nhật đoạn chat' : 'Could not update chat');
    }
  };

  const handleOpenSettings = (tab = 'general') => {
    if (isMobile) setIsSidebarOpen(false);
    const section = isMobile && tab === 'general' ? '' : tab;
    window.history.pushState({ ...window.history.state, settingsOwner: settingsHistoryOwner, settingsDepth: 1 }, '', urlWithSettings(window.location.href, section));
    setSettingsSection(section);
  };

  const handleOpenSchoolSync = () => handleOpenSettings('school');

  const handleCloseSettings = useCallback(() => {
    const state = window.history.state;
    if (state?.settingsOwner === settingsHistoryOwner && state.settingsDepth > 0) {
      closingSettings.current = true;
      window.history.go(-state.settingsDepth);
    } else {
      window.history.replaceState({}, '', urlWithSettings(window.location.href, null));
      setSettingsSection(null);
    }
  }, [settingsHistoryOwner]);

  useEffect(() => {
    const onPopState = () => {
      if (closingSettings.current) {
        closingSettings.current = false;
        window.history.replaceState({}, '', urlWithSettings(window.location.href, null));
      }
      if (removedConversationIds.current.has(conversationIdFromUrl(window.location.href))) updateConversationUrl(null);
      setSettingsSection(settingsSectionFromUrl(window.location.href));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleSettingsSectionChange = (section) => {
    const state = window.history.state;
    if (isMobile && section === '' && state?.settingsOwner === settingsHistoryOwner && state.settingsDepth > 1) {
      window.history.back();
      return;
    }
    const push = isMobile && settingsSection === '' && section !== '';
    const nextState = push ? {
      ...state, settingsOwner: settingsHistoryOwner,
      settingsDepth: (state?.settingsOwner === settingsHistoryOwner ? state.settingsDepth : 0) + 1,
    } : state;
    window.history[push ? 'pushState' : 'replaceState'](nextState, '', urlWithSettings(window.location.href, section));
    setSettingsSection(section);
  };

  const handleConversationsChanged = async () => {
    const next = await refreshConversations();
    if (next && activeConversationId && !next.some(item => item.id === activeConversationId)) {
      removedConversationIds.current.add(activeConversationId);
      handleNewChat();
    }
  };

  const handleThemeChange = (newTheme) => {
    localStorage.setItem('hust_advisor_theme_explicit', 'true');
    setTheme(newTheme);
  };

  const handleProfileUpdated = (data) => {
    if (data.profile) setStudentProfile(data.profile);
    if (data.audit) setAuditData(data.audit);
  };

  if (account === undefined) {
    return (
      <div className="auth-loading" role="status">
        {language === 'vi' ? 'Đang kiểm tra đăng nhập…' : 'Checking session…'}
      </div>
    );
  }

  if (account === null) {
    return <AuthScreen onAuthenticated={handleAuthenticated} notice={authNotice} language={language} />;
  }

  const activeConversation = conversations.find(c => c.id === activeConversationId);
  const showNewChatAction = activeTab === 'chat' && Boolean(activeConversationId);

  const openHeaderRename = () => {
    setIsChatMenuOpen(false);
    if (!activeConversationId) return;
    setRenameModal({
      id: activeConversationId,
      title: activeConversation?.title || '',
    });
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    if (!renameModal) return;
    const trimmed = renameModal.title.trim();
    if (!trimmed) return;
    const targetId = renameModal.id;
    setRenameModal(null);
    await handleConversationAction('rename', targetId, { title: trimmed });
  };

  const handleHeaderDelete = () => {
    setIsChatMenuOpen(false);
    if (!activeConversationId) return;
    const title = activeConversation?.title || (language === 'vi' ? 'đoạn chat này' : 'this chat');
    const confirmMsg = language === 'vi'
      ? `Bạn có chắc chắn muốn xóa "${title}" không?`
      : `Are you sure you want to delete "${title}"?`;
    if (window.confirm(confirmMsg)) {
      handleConversationAction('delete');
    }
  };

  return (
    <div className="app-shell">
      {/* Collapsible navigation sidebar */}
      <Sidebar 
        isOpen={isSidebarOpen}
        setIsOpen={setIsSidebarOpen}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        auditData={auditData}
        studentProfile={studentProfile}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onConversationAction={handleConversationAction}
        onOpenSettings={handleOpenSettings}
        onLogout={handleLogout}
        language={language}
      />

      {/* 2. Main Workspace */}
      <div className={activeTab === 'chat' ? 'chat-workspace' : undefined} style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minWidth: 0,
        overflow: 'hidden',
        position: 'relative'
      }}>
        {/* Workspace header */}
        <header className={`app-header${activeTab !== 'chat' ? ' app-header--fade' : ''}${activeTab === 'improve' ? ' app-header--improve' : ''}`}>
          <div className="app-header__backdrop" aria-hidden="true">
            <div className="app-header__blur app-header__blur--1" />
            <div className="app-header__blur app-header__blur--2" />
            <div className="app-header__blur app-header__blur--3" />
            <div className="app-header__veil" />
          </div>
          {/* Left: Sidebar Toggle (when closed or on mobile) & Student Switcher Pill */}
          <div className="app-header__group">
            {(!isSidebarOpen || isMobile) && (
              <button
                type="button"
                className="app-header__icon-btn"
                onClick={() => {
                  setIsSidebarToggleHovered(false);
                  setIsSidebarOpen(prev => !prev);
                }}
                title={language === 'vi' ? 'Mở thanh bên' : 'Open Sidebar'}
                onMouseEnter={() => setIsSidebarToggleHovered(true)}
                onMouseLeave={() => setIsSidebarToggleHovered(false)}
              >
                {isSidebarToggleHovered ? <PanelLeftOpen size={18} /> : <PanelLeft size={18} />}
              </button>
            )}
            {activeTab === 'improve' && (
              <span className="app-header__title">
                <TrendingUp size={18} aria-hidden="true" />
                <span>{language === 'vi' ? 'Cải thiện điểm CPA' : 'Improve your CPA'}</span>
              </span>
            )}
          </div>

          {/* Conversation actions */}
          {showNewChatAction && (
          <div className="app-header__group chat-header-actions" ref={chatMenuRef}>
            <button
              type="button"
              className="app-header__icon-btn"
              onClick={handleNewChat}
              aria-label={language === 'vi' ? 'Đoạn chat mới' : 'New chat'}
              title={language === 'vi' ? 'Đoạn chat mới' : 'New chat'}
            >
              <PenLine size={19} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`app-header__icon-btn${isChatMenuOpen ? ' is-active' : ''}`}
              onClick={() => setIsChatMenuOpen(prev => !prev)}
              aria-expanded={isChatMenuOpen}
              aria-label={language === 'vi' ? 'Tùy chọn đoạn chat' : 'Chat options'}
              title={language === 'vi' ? 'Tùy chọn đoạn chat' : 'Chat options'}
            >
              <MoreHorizontal size={19} />
            </button>

            {/* Conversation action menu */}
            {isChatMenuOpen && (
              <div style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                right: 0,
                width: '235px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '20px',
                padding: '8px',
                boxShadow: 'var(--shadow-md)',
                backdropFilter: 'blur(20px)',
                zIndex: 100,
                display: 'flex',
                flexDirection: 'column',
                gap: '2px'
              }}>
                {/* Đặt lại tên */}
                <button
                  type="button"
                  onClick={openHeaderRename}
                  className="gemini-pill"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: '500',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--sidebar-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <Pencil size={16} color="var(--text-muted)" />
                  <span>{language === 'vi' ? 'Đặt lại tên' : 'Rename'}</span>
                </button>

                {/* Ghim đoạn chat */}
                <button
                  type="button"
                  onClick={() => {
                    setIsChatMenuOpen(false);
                    handleConversationAction('pin');
                  }}
                  className="gemini-pill"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: '500',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--sidebar-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <Pin size={16} color={isChatPinned ? 'var(--brand-accent)' : 'var(--text-muted)'} />
                  <span>
                    {isChatPinned 
                      ? (language === 'vi' ? 'Bỏ ghim đoạn chat' : 'Unpin chat') 
                      : (language === 'vi' ? 'Ghim đoạn chat' : 'Pin chat')}
                  </span>
                </button>

                {/* Sao chép liên kết */}
                <button
                  type="button"
                  onClick={() => {
                    setIsChatMenuOpen(false);
                    handleConversationAction('share');
                  }}
                  className="gemini-pill"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: '500',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--sidebar-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <Share size={16} color="var(--text-muted)" />
                  <span>{language === 'vi' ? 'Sao chép liên kết' : 'Copy link'}</span>
                </button>

                {/* Lưu trữ */}
                <button
                  type="button"
                  onClick={() => {
                    setIsChatMenuOpen(false);
                    handleConversationAction('archive');
                  }}
                  className="gemini-pill"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.85rem',
                    fontWeight: '500',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--sidebar-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <Archive size={16} color="var(--text-muted)" />
                  <span>{language === 'vi' ? 'Lưu trữ' : 'Archive'}</span>
                </button>

                {/* Xóa */}
                <button
                  type="button"
                  onClick={handleHeaderDelete}
                  className="gemini-pill"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '9px 14px',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--danger)',
                    fontSize: '0.85rem',
                    fontWeight: '500',
                    cursor: 'pointer',
                    width: '100%',
                    textAlign: 'left',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <Trash2 size={16} color="var(--danger)" />
                  <span>{language === 'vi' ? 'Xóa' : 'Delete'}</span>
                </button>
              </div>
            )}
          </div>
          )}
        </header>

        {/* Content Workspace with Apple View Transition */}
        <main style={{ flex: 1, height: '100%', overflow: 'hidden', position: 'relative' }}>
          <div key={activeTab} className="apple-view-transition" style={{ height: '100%' }}>
            {activeTab === 'chat' && (
              <ChatTab 
                key={chatKey}
                onOpenImport={handleOpenSchoolSync}
                onShowToast={showToast}
                onNavigateTab={setActiveTab}
                studentProfile={studentProfile}
                studentId={studentProfile?.info?.student_id}
                conversationId={activeConversationId}
                onConversationCreated={handleConversationCreated}
                onConversationUpdated={() => refreshConversations()}
                language={language}
              />
            )}

            {activeTab !== 'chat' && (
              <div className={`app-tab-scroll${activeTab === 'improve' ? ' app-tab-scroll--improve' : ''}`}>
                <div className="app-tab-scroll__inner">
                  {activeTab === 'audit' && (
                    <AuditTab 
                      auditData={auditData} 
                      onNavigateTab={setActiveTab}
                      onOpenSchoolSync={handleOpenSchoolSync}
                      hasTranscript={studentProfile ? (studentProfile.transcript || []).length > 0 : undefined}
                      language={language}
                    />
                  )}
                  {activeTab === 'improve' && (
                    <ImproveTab
                      language={language}
                      syncVersion={studentProfile?.school_sync?.synced_at}
                      transcript={studentProfile?.transcript}
                      onOpenSchoolSync={handleOpenSchoolSync}
                      savedState={improveState}
                      onStateChange={setImproveState}
                      onShowToast={showToast}
                    />
                  )}
                  {activeTab === 'schedule' && (
                    <ScheduleTab language={language} syncVersion={studentProfile?.school_sync?.synced_at} onOpenSchoolSync={handleOpenSchoolSync} />
                  )}
                  {activeTab === 'services' && (
                    <StudentServicesTab language={language} syncVersion={studentProfile?.school_sync?.synced_at} onOpenSchoolSync={handleOpenSchoolSync} />
                  )}
                  {activeTab === 'programs' && <ProgramsTab language={language} />}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* 3. Full-screen settings */}
      <SettingsPage
        isOpen={settingsSection !== null}
        onClose={handleCloseSettings}
        section={settingsSection}
        onSectionChange={handleSettingsSectionChange}
        onConversationsChanged={handleConversationsChanged}
        theme={theme}
        setTheme={handleThemeChange}
        language={language}
        setLanguage={setLanguage}
        studentProfile={studentProfile}
        auditData={auditData}
        onProfileUpdated={handleProfileUpdated}
        account={account}
        onPasswordChanged={handlePasswordChanged}
        onLogout={handleLogout}
        onShowToast={showToast}
      />

      {renameModal && (
        <div
          className="settings-confirm-backdrop"
          onClick={() => setRenameModal(null)}
        >
          <form
            className="settings-confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-chat-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleRenameSubmit}
          >
            <h2 id="rename-chat-title">
              {language === 'vi' ? 'Đặt lại tên đoạn chat' : 'Rename chat'}
            </h2>
            <div className="settings-field" style={{ marginBottom: 8 }}>
              <label htmlFor="rename-chat-input">
                {language === 'vi' ? 'Tên đoạn chat' : 'Chat title'}
              </label>
              <input
                id="rename-chat-input"
                type="text"
                autoFocus
                maxLength={120}
                className="settings-input"
                value={renameModal.title}
                onChange={(e) => setRenameModal({ ...renameModal, title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setRenameModal(null);
                  }
                }}
              />
            </div>
            <div className="settings-actions">
              <button
                type="button"
                className="settings-button"
                onClick={() => setRenameModal(null)}
              >
                {language === 'vi' ? 'Hủy' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="settings-button settings-button--primary"
                disabled={!renameModal.title.trim()}
              >
                {language === 'vi' ? 'Lưu' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Apple Dynamic Island Toast Notification */}
      {toastMessage && (
        <div className="apple-dynamic-island" role="status" aria-live="polite">
          <Sparkles size={14} color="var(--success)" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
