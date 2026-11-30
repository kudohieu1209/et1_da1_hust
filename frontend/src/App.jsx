import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  PanelLeft,
  PanelLeftOpen,
  Sparkles,
  MoreHorizontal,
  Pin,
  Archive,
  Trash2,
  FileText,
  WifiOff,
  RefreshCw
} from 'lucide-react';
import Sidebar from './components/Sidebar';
import BrandLogo from './components/BrandLogo';
import ChatTab from './components/ChatTab';
import AuditTab from './components/AuditTab';
import ProgramsTab from './components/ProgramsTab';
import SettingsModal from './components/SettingsModal';
import TranscriptImportModal from './components/TranscriptImportModal';
import AuthScreen from './components/auth/AuthScreen';
import StudentState from './components/StudentState';
import {
  BACKEND_OFFLINE_EVENT,
  BACKEND_ONLINE_EVENT,
  UNAUTHORIZED_EVENT,
  apiFetch,
  apiUrl,
  isBackendUnreachableResponse,
  isNetworkError
} from './api';
import { conversationIdFromUrl, urlWithConversationId } from './conversationUrl';

function updateConversationUrl(conversationId) {
  window.history.replaceState({}, '', urlWithConversationId(window.location.href, conversationId));
}

export default function App() {
  // undefined: đang kiểm tra phiên; null: chưa đăng nhập; object: tài khoản từ /api/auth/me.
  const [account, setAccount] = useState(undefined);
  const [authNotice, setAuthNotice] = useState(null);
  const [sessionOffline, setSessionOffline] = useState(false);
  const [retryingSession, setRetryingSession] = useState(false);
  const [isBackendOffline, setIsBackendOffline] = useState(false);
  const [auditError, setAuditError] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [conversationsError, setConversationsError] = useState(false);
  const [chatHistoryError, setChatHistoryError] = useState(false);
  const [programsLoadError, setProgramsLoadError] = useState(false);
  const [activeTab, setActiveTab] = useState('chat');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isSidebarToggleHovered, setIsSidebarToggleHovered] = useState(false);
  const [studentProfile, setStudentProfile] = useState(null);
  const [auditData, setAuditData] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);

  // Theme & Language Settings (persisted in localStorage)
  const [theme, setTheme] = useState(() => localStorage.getItem('hust_advisor_theme') || 'light');
  const [language, setLanguage] = useState(() => localStorage.getItem('hust_advisor_lang') || 'vi');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('general');
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Conversation menu, pinning and archive state
  const [isChatMenuOpen, setIsChatMenuOpen] = useState(false);
  const [isChatPinned, setIsChatPinned] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const chatMenuRef = useRef(null);
  const pendingLinkedConversationId = useRef(
    conversationIdFromUrl(window.location.href)
  );

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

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
    checkSession();
  }, []);

  // Theo dõi trạng thái mất/có kết nối backend và tự đồng bộ lại khi trình duyệt có mạng.
  useEffect(() => {
    const handleOffline = () => setIsBackendOffline(true);
    const handleOnline = () => setIsBackendOffline(false);
    window.addEventListener(BACKEND_OFFLINE_EVENT, handleOffline);
    window.addEventListener(BACKEND_ONLINE_EVENT, handleOnline);
    return () => {
      window.removeEventListener(BACKEND_OFFLINE_EVENT, handleOffline);
      window.removeEventListener(BACKEND_ONLINE_EVENT, handleOnline);
    };
  }, []);

  // Bất kỳ API nào trả 401 (phiên hết hạn/bị thu hồi) thì quay về màn đăng nhập.
  useEffect(() => {
    const handleUnauthorized = () => resetSession('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  // Update body class when theme changes
  useEffect(() => {
    localStorage.setItem('hust_advisor_theme', theme);
    if (theme === 'light') {
      document.body.classList.add('light-theme');
    } else {
      document.body.classList.remove('light-theme');
    }
  }, [theme]);

  // Persist language
  useEffect(() => {
    localStorage.setItem('hust_advisor_lang', language);
  }, [language]);

  const fetchInitialData = async () => {
    setAuditLoading(true);
    try {
      const [resProfile, resAudit] = await Promise.all([
        apiFetch(apiUrl('/api/student/profile')),
        apiFetch(apiUrl('/api/student/audit'))
      ]);

      let profile = null;
      if (!isBackendUnreachableResponse(resProfile) && resProfile.ok) {
        profile = await resProfile.json();
        setStudentProfile(profile);
      }

      if (isBackendUnreachableResponse(resProfile) || isBackendUnreachableResponse(resAudit)) {
        setAuditError('offline');
        setIsBackendOffline(true);
        return profile;
      }

      if (resAudit.ok) {
        const audit = await resAudit.json();
        setAuditData(audit);
        setAuditError(null);
      } else {
        setAuditError('error');
      }
      return profile;
    } catch (err) {
      console.error('Lỗi kết nối Backend:', err);
      setAuditError(isNetworkError(err) ? 'offline' : 'error');
      return null;
    } finally {
      setAuditLoading(false);
    }
  };

  const checkSession = async (isRetry = false) => {
    if (isRetry) {
      setRetryingSession(true);
    }
    try {
      const res = await apiFetch(apiUrl('/api/auth/me'));
      if (isBackendUnreachableResponse(res)) {
        setSessionOffline(true);
        setIsBackendOffline(true);
        return;
      }
      setSessionOffline(false);
      setIsBackendOffline(false);
      if (!res.ok) {
        setAccount(null);
        return;
      }
      setAccount(await res.json());
      fetchInitialData();
    } catch (err) {
      console.error('Lỗi kết nối Backend:', err);
      if (isNetworkError(err)) {
        setSessionOffline(true);
        setIsBackendOffline(true);
      } else {
        setSessionOffline(true);
      }
    } finally {
      setRetryingSession(false);
    }
  };

  useEffect(() => {
    if (!sessionOffline) return undefined;
    const handleBrowserOnline = () => {
      checkSession(true);
    };
    window.addEventListener('online', handleBrowserOnline);
    return () => window.removeEventListener('online', handleBrowserOnline);
  }, [sessionOffline]);

  // Xóa mọi dữ liệu của người vừa đăng xuất để người sau không thấy.
  const resetSession = (notice = null) => {
    setAccount(null);
    setAuthNotice(notice);
    setSessionOffline(false);
    setIsBackendOffline(false);
    setAuditError(null);
    setConversationsError(false);
    setChatHistoryError(false);
    setStudentProfile(null);
    setAuditData(null);
    setConversations([]);
    setActiveConversationId(null);
    setIsChatPinned(false);
    setActiveTab('chat');
    setIsSettingsOpen(false);
    setIsImportOpen(false);
    setChatKey(prev => prev + 1);
  };

  const handleAuthenticated = async (accountData) => {
    setAccount(accountData);
    setAuthNotice(null);
    const profile = await fetchInitialData();
    // Tài khoản mới chưa có bảng điểm: mở ngay hộp nhập bảng điểm.
    if (profile && !(profile.transcript || []).length) {
      setIsImportOpen(true);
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

  const refreshConversations = async (studentId = studentProfile?.info?.student_id || account?.student_id) => {
    if (!studentId) return;
    try {
      const res = await apiFetch(apiUrl('/api/conversations'));
      if (isBackendUnreachableResponse(res) || !res.ok) {
        setConversationsError(true);
        return;
      }
      setConversationsError(false);
      const data = await res.json();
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
    } catch (err) {
      console.error('Lỗi tải lịch sử hội thoại:', err);
      setConversationsError(true);
    }
  };

  const activeStudentId = studentProfile?.info?.student_id || account?.student_id;

  useEffect(() => {
    if (!activeStudentId) return;
    // Đổi hồ sơ thì không được hiển thị nhầm lịch sử của sinh viên trước.
    setActiveConversationId(null);
    setIsChatPinned(false);
    setConversations([]);
    setChatKey(prev => prev + 1);
    refreshConversations(activeStudentId);
  }, [activeStudentId]);

  const handleNewChat = () => {
    updateConversationUrl(null);
    setActiveTab('chat');
    setActiveConversationId(null);
    setIsChatPinned(false);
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

  const applyConversationTitle = (conversationId, title) => {
    if (!conversationId || !title) return;
    setConversations(prev => {
      if (!prev.some(item => item.id === conversationId)) return prev;
      return prev.map(item => (
        item.id === conversationId ? { ...item, title } : item
      ));
    });
  };

  const triggerAsyncTitleGeneration = (conversationId) => {
    if (!conversationId) return;
    apiFetch(apiUrl(`/api/conversations/${conversationId}/generate-title`), {
      method: 'POST'
    })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!data?.title) return;
        setConversations(prev => {
          if (!prev.some(item => item.id === conversationId)) {
            return [data, ...prev];
          }
          return prev.map(item => (
            item.id === conversationId ? { ...item, title: data.title } : item
          ));
        });
      })
      .catch(err => {
        console.error('Lỗi tự động đặt tên cuộc trò chuyện:', err);
      });
  };

  const handleConversationCreated = (conversationId, studentId, meta = {}) => {
    updateConversationUrl(conversationId);
    setActiveConversationId(conversationId);
    refreshConversations(studentId);
    if (meta?.shouldGenerateTitle) {
      triggerAsyncTitleGeneration(conversationId);
    }
  };

  const handleConversationUpdated = (meta = {}) => {
    if (meta?.conversationId && meta?.conversationTitle) {
      applyConversationTitle(meta.conversationId, meta.conversationTitle);
    }
    refreshConversations();
    if (meta?.shouldGenerateTitle && meta?.conversationId) {
      triggerAsyncTitleGeneration(meta.conversationId);
    }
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

  const handleOpenImport = () => {
    setIsSettingsOpen(false);
    setIsImportOpen(true);
  };

  // Ổn định tham chiếu: SettingsModal gắn/gỡ listener Esc theo onClose.
  const handleCloseSettings = useCallback(() => setIsSettingsOpen(false), []);

  const handleOpenSettings = (tab = 'general') => {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
  };

  const handleProfileUpdated = (data) => {
    if (data.profile) setStudentProfile(data.profile);
    if (data.audit) setAuditData(data.audit);
  };

  if (sessionOffline && !account) {
    const vi = language === 'vi';
    return (
      <div style={{ height: '100vh', width: '100vw', overflow: 'auto', background: 'transparent' }}>
        <StudentState
          centered
          role="alert"
          variant="offline"
          eyebrow={vi ? 'Mất kết nối máy chủ' : 'Server unreachable'}
          title={vi ? 'Không kết nối được tới AHUST' : 'Could not connect to AHUST'}
          description={vi
            ? 'Máy chủ hiện chưa phản hồi. Hãy kiểm tra kết nối mạng hoặc khởi động backend rồi thử lại.'
            : 'The server is not responding yet. Check your connection or start the backend and try again.'}
          actionLabel={vi ? 'Thử kết nối lại' : 'Reconnect'}
          actionBusy={retryingSession}
          actionBusyLabel={vi ? 'Đang kết nối lại…' : 'Reconnecting…'}
          onAction={() => checkSession(true)}
        />
      </div>
    );
  }

  if (account === undefined) {
    return (
      <div className="auth-loading" role="status">
        {language === 'vi' ? 'Đang kiểm tra đăng nhập…' : 'Checking session…'}
      </div>
    );
  }

  if (account === null) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        notice={authNotice}
        language={language}
        theme={theme}
        setTheme={setTheme}
      />
    );
  }

  return (
    <div style={{ height: '100vh', display: 'flex', overflow: 'hidden', background: 'transparent' }}>
      {/* Collapsible navigation sidebar */}
      <Sidebar
        isOpen={isSidebarOpen}
        setIsOpen={setIsSidebarOpen}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        auditData={auditData}
        studentProfile={studentProfile}
        conversations={conversations}
        conversationsError={conversationsError}
        onRetryConversations={() => refreshConversations()}
        activeConversationId={activeConversationId}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onConversationAction={handleConversationAction}
        onOpenSettings={handleOpenSettings}
        onLogout={handleLogout}
        onOpenImport={handleOpenImport}
        language={language}
      />

      {/* 2. Main Workspace */}
      <div style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        overflow: 'hidden',
        position: 'relative'
      }}>
        {/* Floating top controls */}
        <div style={{
          position: 'absolute',
          top: '14px',
          left: '16px',
          right: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pointerEvents: 'none',
          zIndex: 40
        }}>
          {/* Left: Sidebar Toggle & Brand Pill (when sidebar is closed) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {!isSidebarOpen && (
              <div style={{
                pointerEvents: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 10px 4px 4px',
                borderRadius: '999px',
                background: 'var(--bg-surface)',
                backdropFilter: 'blur(20px) saturate(180%)',
                WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                border: '1px solid var(--border-subtle)',
                boxShadow: 'var(--shadow-md)'
              }}>
                <button
                  onClick={() => {
                    setIsSidebarToggleHovered(false);
                    setIsSidebarOpen(true);
                  }}
                  title={language === 'vi' ? 'Mở thanh bên' : 'Open Sidebar'}
                  style={{
                    background: isSidebarToggleHovered ? 'var(--sidebar-hover)' : 'transparent',
                    border: 'none',
                    color: isSidebarToggleHovered ? 'var(--text-primary)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    width: '32px',
                    height: '32px',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={() => setIsSidebarToggleHovered(true)}
                  onMouseLeave={() => setIsSidebarToggleHovered(false)}
                >
                  {isSidebarToggleHovered ? <PanelLeftOpen size={17} /> : <PanelLeft size={17} />}
                </button>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="apple-press"
                  title={language === 'vi' ? 'Cuộc trò chuyện mới' : 'New chat'}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: '4px 6px',
                    borderRadius: '999px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.15s ease'
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--sidebar-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <BrandLogo size={22} />
                  <span style={{
                    fontSize: '0.92rem',
                    fontWeight: '700',
                    color: 'var(--text-primary)',
                    letterSpacing: '-0.02em',
                    lineHeight: 1
                  }}>
                    AHUST
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Conversation actions: ẩn khi không ở tab chat, chưa có đoạn chat hoặc mất kết nối */}
          {activeTab === 'chat' && Boolean(activeConversationId) && !chatHistoryError && !isBackendOffline ? (
            <div style={{ display: 'flex', alignItems: 'center', position: 'relative', pointerEvents: 'auto' }} ref={chatMenuRef}>
              <button
                onClick={() => setIsChatMenuOpen(prev => !prev)}
                className="apple-press"
                title={language === 'vi' ? 'Tùy chọn đoạn chat' : 'Chat options'}
                style={{
                  width: '40px',
                  height: '40px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '50%',
                  border: isChatMenuOpen ? '1px solid var(--border-hust)' : '1px solid var(--border-subtle)',
                  background: isChatMenuOpen ? 'var(--bg-card-active)' : 'var(--bg-surface)',
                  backdropFilter: 'blur(20px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                  color: isChatMenuOpen ? 'var(--brand-accent)' : 'var(--text-primary)',
                  cursor: 'pointer',
                  boxShadow: 'var(--shadow-md)',
                  transition: 'all 0.16s var(--ease-apple)'
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = 'var(--border-hust)';
                  e.currentTarget.style.color = 'var(--brand-accent)';
                  e.currentTarget.style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.transform = 'none';
                  if (!isChatMenuOpen) {
                    e.currentTarget.style.borderColor = 'var(--border-subtle)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }
                }}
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
                  borderRadius: '16px',
                  padding: '6px',
                  boxShadow: 'var(--shadow-md)',
                  backdropFilter: 'blur(24px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(24px) saturate(180%)',
                  zIndex: 100,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  animation: 'appleMenuScale 0.14s var(--ease-apple)'
                }}>
                  {/* 1. Xem các tệp trong đoạn chat */}
                  <button
                    onClick={() => {
                      setIsChatMenuOpen(false);
                      handleOpenImport();
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: '8px',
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
                    <FileText size={16} color="var(--text-muted)" />
                    <span>{language === 'vi' ? 'Xem các tệp trong đoạn chat' : 'View files in chat'}</span>
                  </button>

                  {/* 2. Ghim đoạn chat */}
                  <button
                    onClick={() => {
                      setIsChatMenuOpen(false);
                      handleConversationAction('pin');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: '8px',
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

                  {/* 3. Lưu trữ */}
                  <button
                    onClick={() => {
                      setIsChatMenuOpen(false);
                      handleConversationAction('archive');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: '8px',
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

                  {/* 4. Xóa */}
                  <button
                    onClick={() => {
                      setIsChatMenuOpen(false);
                      handleConversationAction('delete');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '9px 12px',
                      borderRadius: '8px',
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
          ) : (
            <div />
          )}
        </div>

        {/* Workspace offline indicator (shown when not already displaying a full centered offline card) */}
        {isBackendOffline &&
          !(activeTab === 'chat' && chatHistoryError) &&
          !(activeTab === 'audit' && !auditData && auditError) &&
          !(activeTab === 'programs' && programsLoadError) && (
            <div style={{
              position: 'absolute',
              top: '14px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 35,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '7px 14px',
              borderRadius: '999px',
              background: 'var(--bg-surface)',
              backdropFilter: 'blur(20px) saturate(180%)',
              WebkitBackdropFilter: 'blur(20px) saturate(180%)',
              border: '1px solid var(--border-hust)',
              boxShadow: 'var(--shadow-sm)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              fontWeight: 500,
              maxWidth: 'calc(100% - 32px)'
            }} role="status">
              <WifiOff size={14} color="var(--danger)" style={{ flexShrink: 0 }} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {language === 'vi' ? 'Đang mất kết nối máy chủ AHUST' : 'AHUST server disconnected'}
              </span>
              <button
                type="button"
                onClick={() => {
                  fetchInitialData();
                  refreshConversations();
                }}
                style={{
                  background: 'var(--brand-soft)',
                  border: 'none',
                  color: 'var(--brand-accent)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  padding: '3px 10px',
                  borderRadius: '999px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  flexShrink: 0
                }}
              >
                <RefreshCw size={12} />
                <span>{language === 'vi' ? 'Thử lại' : 'Retry'}</span>
              </button>
            </div>
          )}

        {/* Apple Dynamic Island Toast Notification */}
        {toastMessage && (
          <div className="apple-dynamic-island">
            <Sparkles size={14} color="var(--success)" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Content Workspace with Apple View Transition */}
        <main style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
          <div key={activeTab} className="apple-view-transition" style={{ height: '100%' }}>
            {activeTab === 'chat' && (
              <ChatTab
                key={chatKey}
                onNavigateTab={setActiveTab}
                onNewChat={handleNewChat}
                onHistoryErrorChange={setChatHistoryError}
                studentProfile={studentProfile}
                studentId={studentProfile?.info?.student_id}
                conversationId={activeConversationId}
                onConversationCreated={handleConversationCreated}
                onConversationUpdated={handleConversationUpdated}
                onOpenImport={handleOpenImport}
                language={language}
              />
            )}

            {activeTab !== 'chat' && (
              <div style={{
                height: '100%',
                width: '100%',
                overflowY: 'auto'
              }}>
                <div style={{
                  padding: '24px 28px',
                  maxWidth: '1280px',
                  margin: '0 auto',
                  height: activeTab === 'audit' && !auditData && auditError ? '100%' : undefined
                }}>
                  {activeTab === 'audit' && (
                    <AuditTab
                      auditData={auditData}
                      onNavigateTab={setActiveTab}
                      onOpenImport={handleOpenImport}
                      loadError={auditError}
                      onRetry={fetchInitialData}
                      retrying={auditLoading}
                      hasTranscript={studentProfile ? (studentProfile.transcript || []).length > 0 : undefined}
                      transcript={studentProfile?.transcript}
                      transcriptUpdatedAt={studentProfile?.transcript_updated_at}
                      language={language}
                    />
                  )}

                  {activeTab === 'programs' && (
                    <ProgramsTab
                      programCode={studentProfile?.info?.program_code || account?.program_code || auditData?.curriculum?.program_code || ''}
                      curriculumVersion={studentProfile?.info?.curriculum_version || account?.curriculum_version || auditData?.curriculum?.curriculum_version || ''}
                      transcript={studentProfile?.transcript}
                      auditData={auditData}
                      onOpenImport={handleOpenImport}
                      onLoadErrorChange={setProgramsLoadError}
                      language={language}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* 3. Settings Dialog Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={handleCloseSettings}
        initialTab={settingsTab}
        theme={theme}
        setTheme={setTheme}
        language={language}
        setLanguage={setLanguage}
        studentProfile={studentProfile}
        auditData={auditData}
        onProfileUpdated={handleProfileUpdated}
        onImportTranscript={handleOpenImport}
        account={account}
        onPasswordChanged={handlePasswordChanged}
        onLogout={handleLogout}
        onShowToast={showToast}
      />

      {/* 4. Nhập bảng điểm CTT cho tài khoản đang đăng nhập */}
      <TranscriptImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImported={handleProfileUpdated}
        hasTranscript={Boolean(studentProfile?.transcript?.length)}
        auditData={auditData}
        language={language}
      />
    </div>
  );
}
