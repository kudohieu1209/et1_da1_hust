import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../../api';
import { SettingsGroup, SettingsRow } from './SettingsControls';
import ConfirmDialog from './ConfirmDialog';

export default function DataControls({ language, onConversationsChanged, onShowToast }) {
  const t = (vi, en) => language === 'vi' ? vi : en;
  const [archived, setArchived] = useState([]);
  const [status, setStatus] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const mutationPending = useRef(false);
  const load = useCallback(async (signal) => {
    setStatus('loading');
    try {
      const response = await apiFetch(apiUrl('/api/conversations?include_archived=true'), { signal });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (signal?.aborted) return;
      setArchived((data.conversations || []).filter(item => item.is_archived));
      setStatus('ready');
    } catch {
      if (!signal?.aborted) setStatus('error');
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const mutate = async (action, chat) => {
    if (mutationPending.current) return;
    mutationPending.current = true;
    setBusy(true);
    setError('');
    const restore = action === 'restore';
    const archiveAll = action === 'archive-all';
    const path = chat ? `/api/conversations/${encodeURIComponent(chat.id)}` : `/api/conversations${archiveAll ? '/archive-all' : ''}`;
    try {
      const response = await apiFetch(apiUrl(path), {
        method: restore ? 'PATCH' : archiveAll ? 'POST' : 'DELETE',
        ...(restore ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_archived: false }) } : {}),
      });
      if (!response.ok) throw new Error(await readError(response, t('Không thể cập nhật đoạn chat. Hãy thử lại.', 'Could not update chats. Please retry.')));
      setConfirmation(null);
      await Promise.all([load(), onConversationsChanged?.()]);
      onShowToast?.(restore ? t('Đã khôi phục đoạn chat', 'Chat restored') : archiveAll ? t('Đã lưu trữ tất cả đoạn chat', 'All chats archived') : t('Đã xóa đoạn chat', 'Chats deleted'));
    } catch (err) {
      setError(err.message || t('Không thể kết nối máy chủ.', 'Cannot connect to server.'));
    } finally {
      mutationPending.current = false;
      setBusy(false);
    }
  };
  const ask = (action, chat) => { setError(''); setConfirmation({ action, chat }); };

  return <>
    <SettingsGroup title={t('Đoạn chat đã lưu trữ', 'Archived chats')}>
      <div aria-live="polite">
        {status === 'loading' && <p className="settings-empty" role="status">{t('Đang tải đoạn chat…', 'Loading chats…')}</p>}
        {status === 'error' && <div className="settings-empty"><p role="alert">{t('Không tải được đoạn chat đã lưu trữ.', 'Could not load archived chats.')}</p><button className="settings-button" onClick={() => load()}>{t('Thử lại', 'Retry')}</button></div>}
        {status === 'ready' && !archived.length && <div className="settings-empty"><Archive size={28} aria-hidden="true" /><p>{t('Chưa có đoạn chat đã lưu trữ', 'No archived chats yet')}</p><small>{t('Các đoạn chat bạn lưu trữ sẽ xuất hiện ở đây.', 'Chats you archive will appear here.')}</small></div>}
      </div>
      {status === 'ready' && archived.map(chat => <SettingsRow key={chat.id} label={chat.title} description={chat.last_message_preview || t('Chưa có tin nhắn', 'No messages')}>
        <button type="button" className="settings-button" disabled={busy} onClick={() => mutate('restore', chat)} aria-label={`${t('Khôi phục', 'Restore')}: ${chat.title}`}><ArchiveRestore size={16} />{t('Khôi phục', 'Restore')}</button>
        <button type="button" className="settings-close settings-text-danger" disabled={busy} onClick={() => ask('delete', chat)} aria-label={`${t('Xóa', 'Delete')}: ${chat.title}`}><Trash2 size={18} /></button>
      </SettingsRow>)}
    </SettingsGroup>
    <SettingsGroup><SettingsRow label={t('Lưu trữ tất cả đoạn chat', 'Archive all chats')} description={t('Ẩn khỏi thanh bên. Bạn có thể khôi phục bất cứ lúc nào.', 'Hide chats from the sidebar. Restore them at any time.')}><button type="button" className="settings-button" disabled={busy} onClick={() => ask('archive-all')}><Archive size={16} />{t('Lưu trữ tất cả', 'Archive all')}</button></SettingsRow></SettingsGroup>
    <SettingsGroup danger title={t('Xóa dữ liệu', 'Delete data')}><SettingsRow label={t('Xóa tất cả đoạn chat', 'Delete all chats')} description={t('Xóa vĩnh viễn mọi đoạn chat và tin nhắn, kể cả chat đã lưu trữ.', 'Permanently delete all chats and messages, including archived chats.')}><button type="button" className="settings-button settings-button--danger" disabled={busy} onClick={() => ask('delete-all')}><Trash2 size={16} />{t('Xóa tất cả', 'Delete all')}</button></SettingsRow></SettingsGroup>
    {error && !confirmation && <p className="settings-status is-error" role="alert">{error}</p>}
    {confirmation && <ConfirmDialog
      title={confirmation.action === 'archive-all' ? t('Lưu trữ tất cả đoạn chat?', 'Archive all chats?') : confirmation.chat ? t('Xóa đoạn chat này?', 'Delete this chat?') : t('Xóa tất cả đoạn chat?', 'Delete all chats?')}
      description={confirmation.action === 'archive-all' ? t('Bạn có thể khôi phục các đoạn chat trong mục này.', 'You can restore chats from this section.') : confirmation.chat ? `${confirmation.chat.title} — ${t('Không thể hoàn tác sau khi xóa.', 'Deletion cannot be undone.')}` : t('Tất cả đoạn chat và tin nhắn của bạn sẽ bị xóa vĩnh viễn. Không thể hoàn tác.', 'All your chats and messages will be permanently deleted. This cannot be undone.')}
      confirmLabel={busy ? t('Đang xử lý…', 'Working…') : confirmation.action === 'archive-all' ? t('Lưu trữ tất cả', 'Archive all') : t('Xóa vĩnh viễn', 'Delete permanently')}
      cancelLabel={t('Hủy', 'Cancel')} busy={busy} error={error} onCancel={() => setConfirmation(null)} onConfirm={() => mutate(confirmation.action, confirmation.chat)}
    />}
  </>;
}
