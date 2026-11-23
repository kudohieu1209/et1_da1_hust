import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Maximize2, X } from 'lucide-react';
import useDialogFocus from '../../settings/useDialogFocus';

function BarcodeSvg({ value, height = 56, fontSize = 13 }) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, String(value), {
        format: 'CODE128',
        displayValue: true,
        fontSize,
        margin: 8,
        height,
        background: '#ffffff',
        lineColor: '#000000',
      });
    } catch {
      // Ignore invalid barcode characters
    }
  }, [value, height, fontSize]);

  return <svg ref={svgRef} className="profile-code-barcode-svg" aria-hidden="true" />;
}

export default function StudentCodes({ studentId, language }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [qrSvg, setQrSvg] = useState('');
  const [zoomed, setZoomed] = useState(null); // 'qr' | 'barcode' | null
  const dialogRef = useRef(null);

  useDialogFocus(dialogRef, () => setZoomed(null), Boolean(zoomed));

  useEffect(() => {
    let cancelled = false;
    if (!studentId) {
      setQrSvg('');
      return undefined;
    }
    QRCode.toString(String(studentId), {
      type: 'svg',
      margin: 1,
      width: 160,
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {
        if (!cancelled) setQrSvg('');
      });
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  if (!studentId) return null;

  return (
    <>
      <section className="profile-codes-grid" aria-label={t('Mã sinh viên QR và mã vạch', 'Student QR and barcode')}>
        <button
          type="button"
          className="profile-code-card"
          onClick={() => setZoomed('qr')}
          aria-label={t(`Phóng to mã QR của MSSV ${studentId}`, `Zoom QR code for student ID ${studentId}`)}
        >
          <div className="profile-code-card__head">
            <span>QR Code</span>
            <Maximize2 size={14} aria-hidden="true" />
          </div>
          <div
            className="profile-code-surface profile-code-surface--qr"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
        </button>

        <button
          type="button"
          className="profile-code-card"
          onClick={() => setZoomed('barcode')}
          aria-label={t(`Phóng to mã vạch của MSSV ${studentId}`, `Zoom barcode for student ID ${studentId}`)}
        >
          <div className="profile-code-card__head">
            <span>Bar Code</span>
            <Maximize2 size={14} aria-hidden="true" />
          </div>
          <div className="profile-code-surface profile-code-surface--barcode">
            <BarcodeSvg value={studentId} height={54} fontSize={13} />
          </div>
        </button>
      </section>

      {zoomed && (
        <div
          className="settings-confirm-backdrop"
          onClick={() => setZoomed(null)}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="profile-code-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={
              zoomed === 'qr'
                ? t(`Mã QR sinh viên ${studentId}`, `Student QR code ${studentId}`)
                : t(`Mã vạch sinh viên ${studentId}`, `Student barcode ${studentId}`)
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="profile-code-dialog__header">
              <h3>{zoomed === 'qr' ? 'QR Code' : 'Bar Code'} · #{studentId}</h3>
              <button
                data-autofocus
                type="button"
                className="settings-close"
                aria-label={t('Đóng mã phóng to', 'Close zoomed code')}
                onClick={() => setZoomed(null)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="profile-code-dialog__surface">
              {zoomed === 'qr' ? (
                <div
                  className="profile-code-dialog__qr"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : (
                <BarcodeSvg value={studentId} height={96} fontSize={16} />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
