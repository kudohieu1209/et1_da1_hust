import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Send, 
  Sparkles, 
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
import { apiFetch, apiUrl, readError } from '../api';
import BrandLogo from './BrandLogo';
import StudentWelcome from './StudentWelcome';
import StudentState from './StudentState';
import './ChatTab.css';

const CAPSULE_MAX_HEIGHT_PX = 160;

function resizeTextarea(el, hasValue = Boolean(el?.value)) {
  if (!el) return;
  if (!hasValue) {
    el.style.height = '';
    el.style.overflowY = 'hidden';
    return;
  }
  el.style.height = 'auto';
  const scrollH = el.scrollHeight;
  el.style.height = `${Math.min(scrollH, CAPSULE_MAX_HEIGHT_PX)}px`;
  el.style.overflowY = scrollH > CAPSULE_MAX_HEIGHT_PX ? 'auto' : 'hidden';
}

export default function ChatTab({ 
  onOpenImport,
  onShowToast,
  studentId,
  conversationId,
  onConversationCreated,
  onConversationUpdated,
  language = 'vi'
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [historyError, setHistoryError] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [feedbackByIndex, setFeedbackByIndex] = useState({});
  const [isListening, setIsListening] = useState(false);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const textareaRef = useRef(null);
  const sendAbortRef = useRef(null);
  const isMountedRef = useRef(true);
  const busy = isLoadingHistory || isThinking;

  // Auto-resize textarea dynamically based on content (up to 160px)
  useEffect(() => {
    resizeTextarea(textareaRef.current, Boolean(input));
  }, [input]);

  // Load the selected conversation from the API. A new chat has no ID until
  // its first message is accepted by the backend.
  useEffect(() => {
    let cancelled = false;
    setSendError(null);
    setHistoryError(false);
    setFeedbackByIndex({});
    if (!conversationId) {
      setMessages([]);
      setIsLoadingHistory(false);
      return undefined;
    }

    setIsLoadingHistory(true);
    apiFetch(apiUrl(`/api/conversations/${conversationId}`))
      .then(res => res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`)))
      .then(data => {
        if (cancelled) return;
        setMessages((data.messages || []).map(message => ({
          role: message.role,
          content: message.content,
          data_context: message.data_context,
          sources: message.sources || [],
          model_used: message.model_used
        })));
      })
      .catch(err => {
        if (!cancelled) {
          console.error('Lỗi tải đoạn chat:', err);
          setMessages([]);
          setHistoryError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingHistory(false);
      });

    return () => { cancelled = true; };
  }, [conversationId, studentId, historyRetry]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      sendAbortRef.current?.abort();
      try {
        recognitionRef.current?.abort?.();
      } catch {
        // Ignore cleanup errors from inactive recognition instances.
      }
    };
  }, []);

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
      onShowToast?.(language === 'vi'
        ? 'Thiết bị chưa hỗ trợ nhập giọng nói trực tiếp; hãy dùng micro trên bàn phím.'
        : 'Voice input is not supported in this browser; please use your keyboard microphone.');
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
        const message = event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? (language === 'vi' ? 'Chưa được cấp quyền micro.' : 'Microphone permission was denied.')
          : event.error === 'no-speech'
            ? (language === 'vi' ? 'Không nghe thấy giọng nói. Hãy thử lại.' : 'No speech detected. Please try again.')
            : (language === 'vi' ? 'Không thể nhận diện giọng nói lúc này.' : 'Could not recognize speech right now.');
        onShowToast?.(message);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error('Lỗi khởi tạo Microphone:', err);
      setIsListening(false);
      onShowToast?.(language === 'vi' ? 'Không khởi động được micro.' : 'Could not start microphone.');
    }
  };



  const scrollToBottom = () => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    messagesEndRef.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, busy, sendError]);

  const handleSend = async (textToSend, isRetry = false) => {
    const query = typeof textToSend === 'string' ? textToSend.trim() : input.trim();
    if (!query || busy) return;

    // Guaranteed instant functional state update: Appends user question bubble immediately
    const userMsg = { role: 'user', content: query };
    if (!isRetry) {
      setMessages(prev => [...prev, userMsg]);
      setInput('');
    }
    setSendError(null);
    resizeTextarea(textareaRef.current, false);
    setIsThinking(true);

    sendAbortRef.current?.abort();
    const controller = new AbortController();
    sendAbortRef.current = controller;

    try {
      const res = await apiFetch(apiUrl('/api/chat'), {
        method: 'POST',
        // Backend xác định sinh viên qua cookie phiên đăng nhập.
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          conversation_id: conversationId || null
        }),
        signal: controller.signal
      });

      if (!res.ok) {
        const detail = res.status === 401
          ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          : await readError(res, `Máy chủ báo lỗi (HTTP ${res.status}). Vui lòng thử lại.`);
        throw Object.assign(new Error(detail), { isHttpError: true, status: res.status });
      }

      const data = await res.json();
      if (!isMountedRef.current || controller.signal.aborted) return;
      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          content: data.reply,
          data_context: data.data_context,
          sources: data.sources || [],
          model_used: data.model_used
        }
      ]);
      if (data.conversation_id && !conversationId && onConversationCreated) {
        onConversationCreated(data.conversation_id, studentId);
      } else if (onConversationUpdated) {
        onConversationUpdated();
      }
    } catch (err) {
      if (err.name === 'AbortError' || !isMountedRef.current) return;
      console.error('Chat error:', err);
      setSendError({
        query,
        variant: err.isHttpError && err.status < 500 ? 'error' : 'offline',
        message: err.isHttpError ? err.message : (language === 'vi'
          ? 'Chưa kết nối được máy chủ. Câu hỏi của bạn vẫn được giữ ở đây; hãy kiểm tra mạng rồi thử lại.'
          : 'The server could not be reached. Your question is still here; check your connection and retry.'),
      });
    } finally {
      if (isMountedRef.current && sendAbortRef.current === controller) {
        setIsThinking(false);
      }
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

  const toggleFeedback = (index, value) => {
    setFeedbackByIndex(prev => {
      const nextValue = prev[index] === value ? undefined : value;
      const next = { ...prev };
      if (nextValue) {
        next[index] = nextValue;
        onShowToast?.(
          nextValue === 'up'
            ? (language === 'vi' ? 'Cảm ơn phản hồi tích cực của bạn!' : 'Thanks for your feedback!')
            : (language === 'vi' ? 'Đã ghi nhận phản hồi để cải thiện câu trả lời.' : 'Feedback noted to help improve answers.')
        );
      } else {
        delete next[index];
      }
      return next;
    });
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
            background: 'rgba(213, 19, 42, 0.12)',
            padding: '2px 6px',
            borderRadius: '4px',
            color: 'var(--brand-accent)',
            fontSize: '0.88em',
            fontFamily: 'monospace',
            border: '1px solid rgba(213, 19, 42, 0.2)'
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
    const lines = text.split('\n');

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

  // Thanh chat nổi đè lên vùng tin nhắn: đo chiều cao thật (textarea tự giãn) để
  // chừa khoảng trống cuối danh sách và đặt vùng mờ đúng ngay dưới mép thanh.
  const dockObserverRef = useRef(null);
  const attachDock = useCallback(node => {
    dockObserverRef.current?.disconnect();
    dockObserverRef.current = null;
    if (!node?.parentElement) return;
    const host = node.parentElement;
    const update = () => host.style.setProperty('--chat-dock-h', `${node.offsetHeight}px`);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    dockObserverRef.current = observer;
  }, []);

  const renderInputCapsule = (isCentered = false) => {
    const canSend = Boolean(input.trim() && !busy);
    return (
      <div className={`chat-capsule${isCentered ? ' chat-capsule--centered' : ''}`}>
        {/* Import / attach HUST CTT transcript button */}
        <button
          onClick={onOpenImport}
          type="button"
          className="chat-capsule__btn"
          title={language === 'vi' ? 'Dán / Nhập bảng điểm CTT Bách Khoa' : 'Attach / Paste HUST CTT Transcript'}
          aria-label={language === 'vi' ? 'Nhập bảng điểm CTT' : 'Import HUST CTT transcript'}
        >
          <Plus size={18} aria-hidden="true" />
        </button>

        {/* Auto-expanding Textarea (up to 160px height) */}
        <textarea
          ref={textareaRef}
          rows={1}
          aria-label={language === 'vi' ? 'Nhắn tin cho AHUST' : 'Message AHUST'}
          autoFocus={isCentered && typeof window !== 'undefined' && window.innerWidth > 768}
          className={`chat-capsule__input${isListening ? ' chat-capsule__input--listening' : ''}`}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            resizeTextarea(e.target, Boolean(e.target.value));
          }}
          onKeyDown={handleKeyDown}
          placeholder={isListening
            ? (language === 'vi' ? 'Đang lắng nghe... Hãy nói câu hỏi của bạn' : 'Listening... Speak now')
            : 'Ask AHUST'}
        />

        {/* Voice input button */}
        <button
          onClick={toggleListening}
          type="button"
          className={`chat-capsule__btn${isListening ? ' chat-capsule__btn--listening' : ''}`}
          title={isListening
            ? (language === 'vi' ? 'Dừng ghi âm' : 'Stop recording')
            : (language === 'vi' ? 'Dùng Giọng nói' : 'Voice input')}
          aria-label={isListening
            ? (language === 'vi' ? 'Dừng ghi âm' : 'Stop recording')
            : (language === 'vi' ? 'Dùng Giọng nói' : 'Voice input')}
        >
          {isListening ? <MicOff size={18} /> : <Mic size={18} />}
        </button>

        {/* Circular Send Button */}
        <button
          onClick={() => handleSend()}
          disabled={!canSend}
          type="button"
          className={`chat-capsule__send${canSend ? ' chat-capsule__send--active' : ''}`}
          title={language === 'vi' ? 'Gửi tin nhắn (Enter)' : 'Send message (Enter)'}
          aria-label={language === 'vi' ? 'Gửi tin nhắn' : 'Send message'}
        >
          <Send size={16} />
        </button>
      </div>
    );
  };

  if (historyError) {
    return <div style={{ maxWidth: '700px', margin: '0 auto', padding: 'calc(var(--app-header-height) + 24px) 20px 32px' }}>
      <StudentState variant="offline" role="alert"
        title={language === 'vi' ? 'Chưa tải được cuộc trò chuyện' : 'Could not load this conversation'}
        description={language === 'vi' ? 'Lịch sử chưa tải được từ máy chủ. Hãy thử kết nối lại để tiếp tục đoạn chat này.' : 'The server could not load the history. Retry to continue this conversation.'}
        actionLabel={language === 'vi' ? 'Thử lại' : 'Retry'} onAction={() => setHistoryRetry(current => current + 1)} />
    </div>;
  }

  if (isLoadingHistory && !hasChatStarted) {
    return <p role="status" style={{ padding: 'calc(var(--app-header-height) + 32px) 32px 32px', textAlign: 'center', color: 'var(--text-secondary)' }}>
      {language === 'vi' ? 'Đang tải cuộc trò chuyện…' : 'Loading conversation…'}
    </p>;
  }

  // New conversation: mascot and input
  if (!hasChatStarted) {
    return (
      <div className="chat-empty">
        <div className="chat-empty__stage">
          <StudentWelcome language={language} />
        </div>
        <div className="chat-empty__composer">
          {renderInputCapsule(true)}
        </div>
      </div>
    );
  }

  // 🌟 Active Chat View (Messages Stream + Bottom Docked Capsule)
  return (
    <div className="chat-active">
      {/* Tin nhắn cuộn xuống tận đáy, nằm dưới thanh chat nổi và mờ dần ở mép dưới. */}
      <div className="chat-scroll">
        <div style={{ maxWidth: '820px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Chat Message Stream */}
          {messages.map((msg, index) => {
            const isUser = msg.role === 'user';
            
            if (isUser) {
              return (
                <div 
                  key={index} 
                  className="apple-bubble-user"
                  style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    width: '100%',
                    margin: '6px 0 12px 0'
                  }}
                >
                  <div style={{
                    maxWidth: 'min(88%, 680px)',
                    padding: '11px 18px',
                    borderRadius: '20px',
                    background: 'var(--chat-user-bubble)',
                    border: '1px solid var(--chat-user-bubble-border)',
                    color: 'var(--text-primary)',
                    fontSize: '1rem',
                    fontWeight: '500',
                    lineHeight: '1.55',
                    wordBreak: 'break-word',
                    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)'
                  }}>
                    {msg.content}
                  </div>
                </div>
              );
            }

            // 🌟 AI Assistant Response: Apple-style fluid entrance
            return (
              <div 
                key={index} 
                className="apple-bubble-ai"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  width: '100%',
                  margin: '6px 0 18px 0'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                  <BrandLogo size={32} decorative />
                  <span style={{ fontSize: '0.8rem', fontWeight: '600', color: 'var(--text-secondary)' }}>
                    AHUST
                  </span>
                </div>
                {/* AI Text Content */}
                <div style={{
                  width: '100%',
                  color: 'var(--text-primary)',
                  fontSize: '0.95rem',
                  lineHeight: '1.65',
                  wordBreak: 'break-word'
                }}>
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
                        color: 'var(--brand-accent)',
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
                            padding: '2px 6px',
                            borderRadius: '4px',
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
                              className="gemini-pill"
                              style={{
                                fontSize: '0.74rem',
                                background: 'rgba(213, 19, 42, 0.08)',
                                color: 'var(--text-secondary)',
                                border: '1px solid rgba(213, 19, 42, 0.2)',
                                padding: '4px 10px',
                                borderRadius: 'var(--radius-full)',
                                display: 'flex',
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
                <div className="chat-msg-actions">
                  <button
                    type="button"
                    className="chat-msg-action"
                    onClick={() => copyToClipboard(msg.content, index)}
                    aria-label={language === 'vi' ? 'Sao chép câu trả lời' : 'Copy response'}
                    title={language === 'vi' ? 'Sao chép' : 'Copy'}
                  >
                    {copiedIndex === index ? <Check size={15} color="var(--success)" /> : <Copy size={15} />}
                  </button>

                  <button
                    type="button"
                    className={`chat-msg-action${feedbackByIndex[index] === 'up' ? ' is-active-up' : ''}`}
                    aria-pressed={feedbackByIndex[index] === 'up'}
                    aria-label={language === 'vi' ? 'Phản hồi tốt' : 'Good response'}
                    title={language === 'vi' ? 'Phản hồi tốt' : 'Good response'}
                    onClick={() => toggleFeedback(index, 'up')}
                  >
                    <ThumbsUp size={15} />
                  </button>

                  <button
                    type="button"
                    className={`chat-msg-action${feedbackByIndex[index] === 'down' ? ' is-active-down' : ''}`}
                    aria-pressed={feedbackByIndex[index] === 'down'}
                    aria-label={language === 'vi' ? 'Phản hồi chưa tốt' : 'Bad response'}
                    title={language === 'vi' ? 'Phản hồi chưa tốt' : 'Bad response'}
                    onClick={() => toggleFeedback(index, 'down')}
                  >
                    <ThumbsDown size={15} />
                  </button>

                  <button
                    type="button"
                    className="chat-msg-action"
                    onClick={() => {
                      const prevUserMsg = messages.slice(0, index).reverse().find(m => m.role === 'user');
                      if (prevUserMsg) handleSend(prevUserMsg.content);
                    }}
                    aria-label={language === 'vi' ? 'Tạo lại câu trả lời' : 'Regenerate response'}
                    title={language === 'vi' ? 'Tạo lại câu trả lời' : 'Regenerate'}
                  >
                    <RotateCcw size={15} />
                  </button>
                </div>
              </div>
            );
          })}

          {sendError && <StudentState variant={sendError.variant} role="alert" compact
            title={language === 'vi' ? 'Chưa gửi được câu hỏi' : 'Could not send your question'}
            description={sendError.message}
            actionLabel={language === 'vi' ? 'Thử lại câu hỏi' : 'Retry question'}
            onAction={() => handleSend(sendError.query, true)} />}

          <div ref={messagesEndRef} role="status">
            {isThinking && (
              <div className="chat-thinking">
                <span className="chat-thinking__icon" aria-hidden="true">
                  <Sparkles size={17} />
                </span>
                <span className="chat-thinking__label">
                  {language === 'vi' ? 'AHUST đang suy nghĩ…' : 'AHUST is thinking…'}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Message input */}
      <div className="chat-dock" ref={attachDock}>
        <div className="chat-dock__inner">
          {renderInputCapsule(false)}
        </div>
      </div>
    </div>
  );
}
