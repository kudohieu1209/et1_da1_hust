import React, { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ExternalLink } from 'lucide-react';

const displayName = (source) =>
  String(source.source || source.title || 'Quy chế HUST').replace(/\.(md|txt|pdf)$/i, '').replace(/_/g, ' ');

const isLink = (url) => /^https?:\/\//i.test(url || '');

/**
 * Nguồn trích dẫn kiểu ChatGPT: một viên nhỏ ghi nguồn đầu tiên kèm "+N",
 * bấm vào mở danh sách đầy đủ (tên văn bản, mục trích, hiệu lực, liên kết gốc).
 */
export default function SourceChip({ sources, language = 'vi' }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  if (!sources?.length) return null;
  const [first, ...rest] = sources;

  return (
    <span ref={rootRef} className="source-chip">
      <button
        type="button"
        className="source-chip__button"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={t(`Nguồn trích dẫn: ${sources.map(displayName).join(', ')}`, `Sources: ${sources.map(displayName).join(', ')}`)}
        onClick={() => setOpen((value) => !value)}
      >
        <BookOpen size={12} aria-hidden="true" />
        <span className="source-chip__name">{displayName(first)}</span>
        {rest.length > 0 && <span className="source-chip__more">+{rest.length}</span>}
      </button>

      {open && (
        <span id={popoverId} className="source-chip__popover" role="dialog" aria-label={t('Nguồn trích dẫn', 'Sources')}>
          <span className="source-chip__heading">{t('Nguồn trích dẫn', 'Sources')}</span>
          {sources.map((source) => {
            const name = displayName(source);
            const details = [source.title && source.title !== name ? source.title : '', source.effective_period]
              .filter(Boolean)
              .join(' · ');
            const Tag = isLink(source.source_url) ? 'a' : 'span';
            return (
              <Tag
                key={name}
                className="source-chip__item"
                {...(Tag === 'a' ? { href: source.source_url, target: '_blank', rel: 'noopener noreferrer' } : {})}
              >
                <span className="source-chip__item-name">
                  {name}
                  {Tag === 'a' && <ExternalLink size={12} aria-hidden="true" />}
                </span>
                {details && <span className="source-chip__item-detail">{details}</span>}
              </Tag>
            );
          })}
        </span>
      )}
    </span>
  );
}
