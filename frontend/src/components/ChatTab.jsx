import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Copy,
  Check,
  Plus,
  BookOpen,
  Mic,
  MicOff,
  ThumbsUp,
  ThumbsDown,
  RotateCcw
} from 'lucide-react';
import { apiFetch, apiUrl, isBackendUnreachableResponse, isNetworkError, readError } from '../api';
import BrandLogo from './BrandLogo';
import StudentWelcome from './StudentWelcome';
import StudentState from './StudentState';
import QuickPromptChips from './QuickPromptChips';
import './ChatTab.css';

const PURE_GREETING_RE = /^(?:xin\s+)?(?:chào|hi+|he+y|hello+|halo+|alo+|ê+|yo+)(?:\s+(?:bạn|cậu|bot|ad|admin|ahust|trợ\s+lý|cố\s+vấn|mọi\s+người))?(?:\s+(?:ạ|ơi|nha|nhé|nhá|nè|ha|nhỉ))*$/i;

function isPureGreetingMessage(text) {
  const cleaned = String(text || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,!?:;~"'()[\]{}\-_…/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Boolean(cleaned) && PURE_GREETING_RE.test(cleaned);
}

export default function ChatTab({
  onOpenImport,
  onNewChat,
  onHistoryErrorChange,
  studentProfile,
  studentId,
  conversationId,
  onConversationCreated,
  onConversationUpdated,
  language = 'vi'
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [retryingHistory, setRetryingHistory] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [isListening, setIsListening] = useState(false);
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const textareaRef = useRef(null);
  const loadKeyRef = useRef('');

  useEffect(() => {
    onHistoryErrorChange?.(Boolean(historyError));
  }, [historyError, onHistoryErrorChange]);

  useEffect(() => {
    if (historyError?.kind !== 'offline') return undefined;
    const handleOnline = () => setHistoryRetry(current => current + 1);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [historyError?.kind]);

  // Auto-resize textarea dynamically based on content (up to 160px)
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = '36px';
      if (input) {
        const scrollH = textareaRef.current.scrollHeight;
        if (scrollH > 36) {
          textareaRef.current.style.height = `${Math.min(scrollH, 160)}px`;
        }
      }
    }
  }, [input]);

  // Load the selected conversation from the API. A new chat has no ID until
  // its first message is accepted by the backend.
  useEffect(() => {
    let cancelled = false;
    const loadKey = `${conversationId || ''}|${studentId || ''}`;
    const isRetryAttempt = loadKeyRef.current === loadKey;
    loadKeyRef.current = loadKey;

    setSendError(null);
    if (!conversationId) {
      setHistoryError(null);
      setRetryingHistory(false);
      setMessages([]);
      return undefined;
    }

    if (!isRetryAttempt) {
      setHistoryError(null);
      setRetryingHistory(false);
    } else {
      setRetryingHistory(true);
    }

    setLoading(true);
    apiFetch(apiUrl(`/api/conversations/${conversationId}`))
      .then(async res => {
        if (isBackendUnreachableResponse(res)) {
          throw { kind: 'offline' };
        }
        if (res.status === 404) {
          throw { kind: 'not_found' };
        }
        if (!res.ok) {
          const message = await readError(res, '');
          throw { kind: 'error', message };
        }
        return res.json();
      })
      .then(data => {
        if (cancelled) return;
        setHistoryError(null);
        setMessages((data.messages || []).map(message => ({
          role: message.role,
          content: message.content,
          intent: message.intent,
          suggested_actions: message.suggested_actions || [],
          data_context: message.data_context,
          sources: message.sources || [],
          model_used: message.model_used
        })));
      })
      .catch(err => {
        if (!cancelled) {
          console.error('Lỗi tải đoạn chat:', err);
          setMessages([]);
          const kind = err?.kind || (isNetworkError(err) ? 'offline' : 'error');
          setHistoryError({ kind, message: err?.message });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setRetryingHistory(false);
        }
      });

    return () => { cancelled = true; };
  }, [conversationId, studentId, historyRetry]);

  const toggleListening = () => {
    if (isListening) {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert(language === 'vi'
        ? 'Trình duyệt của bạn chưa hỗ trợ nhận diện giọng nói (Web Speech API). Vui lòng thử trên Google Chrome hoặc Edge.'
        : 'Your browser does not support Web Speech API. Please try on Google Chrome or Microsoft Edge.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = language === 'vi' ? 'vi-VN' : 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map(result => result[0].transcript)
          .join('');
        setInput(transcript);
      };

      recognition.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error('Lỗi khởi tạo Microphone:', err);
      setIsListening(false);
    }
  };



  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, loading, sendError]);

  const handleSend = async (textToSend, isRetry = false) => {
    const query = typeof textToSend === 'string' ? textToSend.trim() : input.trim();
    if (!query || loading) return;

    // Guaranteed instant functional state update: Appends user question bubble immediately
    const userMsg = { role: 'user', content: query };
    if (!isRetry) {
      setMessages(prev => [...prev, userMsg]);
      setInput('');
    }
    setSendError(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = '36px';
    }
    setLoading(true);

    try {
      const res = await apiFetch(apiUrl('/api/chat'), {
        method: 'POST',
        // Backend xác định sinh viên qua cookie phiên đăng nhập.
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          conversation_id: conversationId || null
        })
      });

      if (isBackendUnreachableResponse(res)) {
        throw Object.assign(new Error('offline'), { isNetworkError: true });
      }
      if (!res.ok) {
        const detail = res.status === 401
          ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          : await readError(res, `Máy chủ báo lỗi (HTTP ${res.status}). Vui lòng thử lại.`);
        throw Object.assign(new Error(detail), { isHttpError: true, status: res.status });
      }

      const data = await res.json();
      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply,
          intent: data.intent,
          suggested_actions: data.suggested_actions,
          data_context: data.data_context,
          sources: data.sources || [],
          model_used: data.model_used
        }
      ]);
      const titleMeta = {
        conversationId: data.conversation_id || conversationId,
        conversationTitle: data.conversation_title,
        shouldGenerateTitle: Boolean(data.should_generate_title)
      };
      if (data.conversation_id && !conversationId && onConversationCreated) {
        onConversationCreated(data.conversation_id, studentId, titleMeta);
      } else if (onConversationUpdated) {
        onConversationUpdated(titleMeta);
      }
    } catch (err) {
      console.error('Chat error:', err);
      setSendError({
        query,
        variant: err.isHttpError && err.status < 500 ? 'error' : 'offline',
        message: err.isHttpError ? err.message : (language === 'vi'
          ? 'Chưa kết nối được máy chủ. Câu hỏi của bạn vẫn được giữ ở đây; hãy kiểm tra mạng rồi thử lại.'
          : 'The server could not be reached. Your question is still here; check your connection and retry.'),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const copyToClipboard = (text, index) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  // Helper to parse inline Markdown (bold, code, italic)
  const parseInlineTokens = (rawText) => {
    if (!rawText) return null;
    const regex = /(\*\*.*?\*\*|`.*?`|\*.*?\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
    const tokens = rawText.split(regex);

    return tokens.map((token, idx) => {
      if (!token) return null;
      if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
        return (
          <strong key={idx} style={{ color: 'var(--text-primary)', fontWeight: '700' }}>
            {parseInlineTokens(token.slice(2, -2))}
          </strong>
        );
      }
      if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
        return (
          <code key={idx} style={{
            background: 'var(--brand-soft)',
            padding: '2px 6px',
            borderRadius: '6px',
            color: 'var(--brand-accent)',
            fontSize: '0.88em',
            fontFamily: 'monospace',
            border: '1px solid var(--border-hust)'
          }}>
            {token.slice(1, -1)}
          </code>
        );
      }
      if (token.startsWith('*') && token.endsWith('*') && token.length >= 2 && !token.startsWith('**')) {
        return (
          <em key={idx} style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
            {token.slice(1, -1)}
          </em>
        );
      }
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) {
        return <a key={idx} href={link[2]} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--brand-accent)' }}>{link[1]}</a>;
      }
      return token;
    });
  };

  // Render text with Markdown bold, code, lists, and headings
  const renderFormattedText = (text) => {
    if (!text) return null;
    const trimmed = String(text).trim();
    if (!trimmed) return null;
    const lines = trimmed.split('\n');

    return lines.map((rawLine, i) => {
      // 1. Blank line
      if (!rawLine.trim()) {
        return <div key={i} style={{ height: '8px' }} />;
      }

      // 2. Headings
      if (rawLine.startsWith('### ')) {
        return (
          <h4 key={i} style={{
            margin: '14px 0 8px',
            fontSize: '1.05rem',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}>
            {parseInlineTokens(rawLine.slice(4))}
          </h4>
        );
      }
      if (rawLine.startsWith('#### ')) {
        return (
          <h5 key={i} style={{ margin: '10px 0 4px', fontSize: '0.95rem', color: 'var(--text-secondary)' }}>
            {parseInlineTokens(rawLine.slice(5))}
          </h5>
        );
      }

      // 3. Sub-level list items (indented by 2+ spaces or tabs: '  - ', '  * ', '  • ', '  + ')
      const subBulletMatch = rawLine.match(/^\s{2,}[-*•+]\s+(.*)$/);
      if (subBulletMatch) {
        return (
          <div key={i} style={{
            display: 'flex',
            gap: '8px',
            margin: '3px 0 3px 24px',
            alignItems: 'baseline',
            lineHeight: '1.5'
          }}>
            <span style={{ color: 'var(--brand-accent)', fontWeight: 'bold', fontSize: '0.9em', flexShrink: 0 }}>–</span>
            <div style={{ color: 'var(--text-secondary)', flex: 1 }}>{parseInlineTokens(subBulletMatch[1])}</div>
          </div>
        );
      }

      // 4. Root-level bullet items ('- ', '* ', '• ')
      const rootBulletMatch = rawLine.match(/^[-*•]\s+(.*)$/);
      if (rootBulletMatch) {
        return (
          <div key={i} style={{
            display: 'flex',
            gap: '8px',
            margin: '4px 0 4px 10px',
            alignItems: 'baseline',
            lineHeight: '1.55'
          }}>
            <span style={{ color: 'var(--brand-accent)', fontWeight: 'bold', fontSize: '1.1em', lineHeight: 1, flexShrink: 0 }}>•</span>
            <div style={{ color: 'var(--text-primary)', flex: 1 }}>{parseInlineTokens(rootBulletMatch[1])}</div>
          </div>
        );
      }

      // 5. Numbered list items ('1. ', '2. ', etc.)
      const numMatch = rawLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
      if (numMatch) {
        const isIndented = numMatch[1].length >= 2;
        return (
          <div key={i} style={{
            display: 'flex',
            gap: '8px',
            margin: `4px 0 4px ${isIndented ? '24px' : '10px'}`,
            alignItems: 'baseline',
            lineHeight: '1.55'
          }}>
            <span style={{ color: 'var(--brand-accent)', fontWeight: '700', minWidth: '18px', flexShrink: 0 }}>{numMatch[2]}.</span>
            <div style={{ color: 'var(--text-primary)', flex: 1 }}>{parseInlineTokens(numMatch[3])}</div>
          </div>
        );
      }

      // 6. Normal paragraph
      return (
        <p key={i} style={{ margin: '4px 0', lineHeight: '1.6', color: 'var(--text-primary)' }}>
          {parseInlineTokens(rawLine)}
        </p>
      );
    });
  };

  const hasChatStarted = messages.length > 0;

  useEffect(() => {
    setIsComposerFocused(false);
  }, [conversationId, hasChatStarted]);

  const renderInputCapsule = (isCentered = false) => (
    <div style={{
      display: 'flex',
      alignItems: 'flex-end',
      background: 'var(--bg-surface)',
      border: isComposerFocused ? '1px solid var(--border-focus)' : '1px solid var(--border-subtle)',
      borderRadius: '28px',
      padding: '8px 10px 8px 12px',
      boxShadow: isComposerFocused
        ? '0 0 0 3.5px var(--hust-red-glow), var(--shadow-md)'
        : (isCentered ? 'var(--shadow-apple-card)' : 'var(--shadow-md)'),
      backdropFilter: 'blur(24px) saturate(180%)',
      WebkitBackdropFilter: 'blur(24px) saturate(180%)',
      transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
      width: '100%',
      boxSizing: 'border-box'
    }}>
      {/* Transcript import button */}
      <button
        type="button"
        onClick={onOpenImport}
        title={language === 'vi' ? 'Dán / Nhập bảng điểm CTT Bách Khoa' : 'Attach / Paste HUST CTT Transcript'}
        style={{
          width: '36px',
          height: '36px',
          minWidth: '36px',
          minHeight: '36px',
          background: 'transparent',
          border: 'none',
          color: 'var(--text-muted)',
          cursor: 'pointer',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: 0,
          marginRight: '4px',
          flexShrink: 0,
          transition: 'color 0.15s ease'
        }}
        onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
        onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
      >
        <Plus size={19} />
      </button>

      {/* Auto-expanding Textarea (up to 160px height) */}
      <textarea
        ref={textareaRef}
        rows={1}
        value={input}
        onChange={e => {
          setInput(e.target.value);
          e.target.style.height = '36px';
          const scrollH = e.target.scrollHeight;
          if (scrollH > 36) {
            e.target.style.height = `${Math.min(scrollH, 160)}px`;
          }
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => setIsComposerFocused(true)}
        onBlur={() => setIsComposerFocused(false)}
        placeholder={isListening
          ? (language === 'vi' ? 'Đang lắng nghe... Hãy nói câu hỏi của bạn' : 'Listening... Speak now')
          : (language === 'vi' ? 'Hỏi AHUST' : 'Ask AHUST')}
        style={{
          flex: 1,
          background: 'transparent',
          border: 'none',
          color: isListening ? 'var(--brand-accent)' : 'var(--text-primary)',
          fontWeight: isListening ? '600' : 'normal',
          fontSize: '0.96rem',
          outline: 'none',
          fontFamily: 'inherit',
          resize: 'none',
          lineHeight: '20px',
          height: '36px',
          minHeight: '36px',
          maxHeight: '160px',
          boxSizing: 'border-box',
          overflowY: (textareaRef.current && textareaRef.current.scrollHeight > 160) ? 'auto' : 'hidden',
          padding: '8px 4px',
          margin: '0 8px 0 2px',
          display: 'block'
        }}
      />

      {/* Voice input button */}
      <button
        onClick={toggleListening}
        type="button"
        title={isListening
          ? (language === 'vi' ? 'Dừng ghi âm' : 'Stop recording')
          : (language === 'vi' ? 'Dùng Giọng nói' : 'Voice input')}
        style={{
          width: '36px',
          height: '36px',
          minWidth: '36px',
          minHeight: '36px',
          borderRadius: '50%',
          background: isListening ? 'var(--hust-red)' : 'transparent',
          color: isListening ? '#fff' : 'var(--text-muted)',
          border: isListening ? '1px solid var(--hust-red)' : 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'all 0.2s ease',
          flexShrink: 0,
          margin: 0,
          marginRight: '6px',
          boxShadow: isListening ? '0 0 12px rgba(213, 19, 42, 0.6)' : 'none'
        }}
        onMouseEnter={e => {
          if (!isListening) {
            e.currentTarget.style.color = 'var(--text-primary)';
            e.currentTarget.style.background = 'var(--sidebar-hover)';
          }
        }}
        onMouseLeave={e => {
          if (!isListening) {
            e.currentTarget.style.color = 'var(--text-muted)';
            e.currentTarget.style.background = 'transparent';
          }
        }}
      >
        {isListening ? <MicOff size={17} /> : <Mic size={17} />}
      </button>

      {/* Circular Send Button */}
      <button
        onClick={() => handleSend()}
        disabled={!input.trim() || loading}
        type="button"
        title={language === 'vi' ? 'Gửi tin nhắn (Enter)' : 'Send message (Enter)'}
        style={{
          width: '36px',
          height: '36px',
          minWidth: '36px',
          minHeight: '36px',
          borderRadius: '50%',
          background: input.trim() ? 'var(--brand-gradient)' : 'var(--sidebar-hover)',
          color: input.trim() ? '#fff' : 'var(--text-muted)',
          border: 'none',
          cursor: input.trim() && !loading ? 'pointer' : 'default',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'all 0.2s ease',
          flexShrink: 0,
          margin: 0,
          boxShadow: input.trim() ? '0 4px 12px rgba(200, 16, 46, 0.34)' : 'none'
        }}
      >
        <Send size={15} />
      </button>
    </div>
  );

  if (historyError) {
    const vi = language === 'vi';
    const isNotFound = historyError.kind === 'not_found';
    const isOffline = historyError.kind === 'offline';
    const title = isNotFound
      ? (vi ? 'Không tìm thấy cuộc trò chuyện' : 'Conversation not found')
      : isOffline
        ? (vi ? 'Không kết nối được máy chủ' : 'Unable to reach the server')
        : (vi ? 'Không thể tải cuộc trò chuyện' : 'Could not load this conversation');
    const description = isNotFound
      ? (vi ? 'Cuộc trò chuyện này có thể đã bị xóa hoặc không thuộc tài khoản hiện tại.' : 'This conversation may have been deleted or belong to another account.')
      : isOffline
        ? (vi ? 'AHUST tạm thời chưa phản hồi. Hãy kiểm tra kết nối hoặc thử tải lại sau vài giây.' : 'AHUST is currently unreachable. Check your connection and try again.')
        : (historyError.message || (vi ? 'Máy chủ gặp sự cố khi tải lịch sử trò chuyện. Vui lòng thử lại.' : 'The server returned an error while loading this conversation.'));

    return (
      <StudentState
        centered
        role="alert"
        variant={isOffline ? 'offline' : 'error'}
        eyebrow={isOffline ? (vi ? 'Mất kết nối máy chủ' : 'Server unreachable') : undefined}
        title={title}
        description={description}
        actionLabel={isNotFound ? (vi ? 'Cuộc trò chuyện mới' : 'New chat') : (vi ? 'Thử lại' : 'Retry')}
        actionBusy={!isNotFound && retryingHistory}
        actionBusyLabel={vi ? 'Đang thử lại…' : 'Retrying…'}
        onAction={isNotFound ? onNewChat : () => setHistoryRetry(current => current + 1)}
        secondaryActionLabel={!isNotFound && onNewChat ? (vi ? 'Cuộc trò chuyện mới' : 'New chat') : undefined}
        onSecondaryAction={!isNotFound ? onNewChat : undefined}
      />
    );
  }

  if (conversationId && loading && !hasChatStarted) {
    return <p role="status" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-secondary)' }}>
      {language === 'vi' ? 'Đang tải cuộc trò chuyện…' : 'Loading conversation…'}
    </p>;
  }

  // New conversation: heading, input and suggested questions
  if (!hasChatStarted) {
    return (
      <div style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'safe center',
        padding: '24px 20px',
        minHeight: 0,
        overflowY: 'auto',
        position: 'relative',
        background: 'transparent'
      }}>
        <div style={{
          maxWidth: '780px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '20px',
          flexShrink: 0
        }}>
          {/* Header Mascot & Personalized Anchor */}
          <StudentWelcome
            language={language}
            studentName={studentProfile?.info?.student_name}
          />

          {/* Centered Input Capsule */}
          <div style={{ width: '100%' }}>
            {renderInputCapsule(true)}
          </div>

          {/* Suggested questions, listed quietly under the input */}
          <QuickPromptChips language={language} disabled={loading} onSelect={handleSend} />

        </div>
      </div>
    );
  }

  const lastAssistantIndex = messages.reduce(
    (lastIdx, message, idx) => (message.role === 'assistant' ? idx : lastIdx),
    -1
  );

  // 🌟 Active Chat View (Messages Stream + Bottom Docked Capsule)
  return (
    <div style={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      position: 'relative',
      background: 'transparent'
    }}>
      {/* Messages Scroll Area */}
      <div style={{
        flex: 1,
        overflowY: 'auto',
        padding: '24px 20px 140px',
        display: 'flex',
        flexDirection: 'column'
      }}>
        <div className="chat-message-list">

          {/* Chat Message Stream */}
          {messages.map((msg, index) => {
            const isUser = msg.role === 'user';

            if (isUser) {
              return (
                <div
                  key={index}
                  className="apple-bubble-user chat-message-item chat-message-item--user"
                >
                  <div className="chat-user-bubble">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const isLastAssistant = index === lastAssistantIndex;
            const prevUserMsg = messages.slice(0, index).reverse().find(m => m.role === 'user');
            const hasSubstantiveUserBefore = messages
              .slice(0, index)
              .some(m => m.role === 'user' && !isPureGreetingMessage(m.content));
            const isOpeningGreeting = !prevUserMsg || !hasSubstantiveUserBefore;
            const showRegenerate = isLastAssistant && !isOpeningGreeting;

            // 🌟 AI Assistant Response: Apple-style fluid entrance
            return (
              <div
                key={index}
                className={`apple-bubble-ai chat-message-item chat-message-item--ai${isLastAssistant ? ' chat-message-item--last-ai' : ''}`}
              >
                <div className="chat-ai-header">
                  <BrandLogo size={32} decorative />
                  <span style={{ fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-secondary)' }}>
                    AHUST
                  </span>
                </div>
                {/* AI Text Content */}
                <div className="chat-ai-content">
                  {renderFormattedText(msg.content)}

                  {/* RAG Document Sources Badge */}
                  {msg.sources && msg.sources.length > 0 && (
                    <div style={{
                      marginTop: '14px',
                      paddingTop: '10px',
                      borderTop: '1px dashed var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px'
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        color: 'var(--gold-ink)',
                        fontSize: '0.78rem',
                        fontWeight: '700'
                      }}>
                        <BookOpen size={13} />
                        <span>{language === 'vi' ? 'Nguồn tài liệu trích dẫn:' : 'Cited Documents:'}</span>
                        {msg.model_used && (
                          <span style={{
                            marginLeft: 'auto',
                            fontSize: '0.7rem',
                            color: 'var(--text-muted)',
                            background: 'var(--sidebar-hover)',
                            padding: '2px 7px',
                            borderRadius: '6px',
                            fontFamily: 'monospace'
                          }}>
                            {msg.model_used}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {msg.sources.map((s, idx) => {
                          const rawName = s.source || s.title || 'Quy chế HUST';
                          const cleanName = String(rawName).replace(/\.(md|txt|pdf)$/i, '').replace(/_/g, ' ');
                          const SourceTag = /^https?:\/\//i.test(s.source_url || '') ? 'a' : 'span';
                          return (
                            <SourceTag
                              key={idx}
                              {...(SourceTag === 'a' ? { href: s.source_url, target: '_blank', rel: 'noopener noreferrer' } : {})}
                              title={s.title || cleanName}
                              style={{
                                fontSize: '0.74rem',
                                background: 'var(--gold-soft)',
                                color: 'var(--gold-ink)',
                                border: '1px solid var(--gold-border)',
                                padding: '4px 10px',
                                borderRadius: '999px',
                                fontWeight: '600',
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                            >
                              📜 {cleanName}{s.effective_period ? ` · ${s.effective_period}` : ''}
                            </SourceTag>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Message actions: copy, feedback and retry */}
                <div className={`chat-msg-actions${copiedIndex === index ? ' chat-msg-actions--visible' : ''}`}>
                  <button
                    type="button"
                    className="chat-action-btn"
                    onClick={() => copyToClipboard(msg.content, index)}
                    title={language === 'vi' ? 'Sao chép' : 'Copy'}
                  >
                    {copiedIndex === index ? <Check size={15} color="var(--success)" /> : <Copy size={15} />}
                  </button>

                  <button
                    type="button"
                    className="chat-action-btn"
                    title={language === 'vi' ? 'Phản hồi tốt' : 'Good response'}
                  >
                    <ThumbsUp size={15} />
                  </button>

                  <button
                    type="button"
                    className="chat-action-btn"
                    title={language === 'vi' ? 'Phản hồi chưa tốt' : 'Bad response'}
                  >
                    <ThumbsDown size={15} />
                  </button>

                  {showRegenerate && (
                    <button
                      type="button"
                      className="chat-action-btn"
                      onClick={() => handleSend(prevUserMsg.content)}
                      title={language === 'vi' ? 'Tạo lại câu trả lời' : 'Regenerate'}
                    >
                      <RotateCcw size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {sendError && (
            <div className={messages.length > 0 ? 'chat-status-row' : undefined}>
              <StudentState variant={sendError.variant} role="alert" compact
                title={language === 'vi' ? 'Chưa gửi được câu hỏi' : 'Could not send your question'}
                description={sendError.message}
                actionLabel={language === 'vi' ? 'Thử lại câu hỏi' : 'Retry question'}
                onAction={() => handleSend(sendError.query, true)} />
            </div>
          )}

          {/* Loading Indicator with Apple Siri Fluid Wave */}
          {loading && (
            <div className={`apple-bubble-ai${messages.length > 0 ? ' chat-status-row' : ''}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
              <BrandLogo size={32} />
              <div style={{
                padding: '10px 18px',
                borderRadius: '20px',
                background: 'var(--bg-surface)',
                backdropFilter: 'blur(20px) saturate(180%)',
                WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                color: 'var(--text-secondary)',
                fontSize: '0.85rem',
                boxShadow: 'var(--shadow-sm)'
              }}>
                <div className="apple-siri-indicator">
                  <span className="apple-siri-dot" />
                  <span className="apple-siri-dot" />
                  <span className="apple-siri-dot" />
                </div>
                <span style={{ fontWeight: '500' }}>
                  {language === 'vi'
                    ? 'AI đang đối chiếu CTĐT & quy chế Bách Khoa...'
                    : 'AI is evaluating HUST regulations and student transcript...'}
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Message input */}
      <div style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        background: 'linear-gradient(to top, var(--bg-dark) 70%, transparent 100%)',
        padding: '16px 20px 18px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        zIndex: 20
      }}>
        <div style={{ maxWidth: '820px', width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {renderInputCapsule(false)}

          <div style={{
            textAlign: 'center',
            fontSize: '0.72rem',
            color: 'var(--text-muted)',
            letterSpacing: '0.01em'
          }}>
            {language === 'vi'
              ? 'AHUST có thể đưa ra câu trả lời cần kiểm chứng. Hãy đối chiếu với trang đào tạo CTT Bách Khoa.'
              : 'AHUST may make mistakes. Verify important information with HUST CTT portal.'}
          </div>
        </div>
      </div>
    </div>
  );
}
