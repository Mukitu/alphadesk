import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
} from 'lucide-react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

interface ExportReportMenuProps {
  ticker: string;
  reportRef: RefObject<HTMLDivElement>;
  onCopyLink?: () => Promise<void> | void;
}

const REPORT_WIDTH = 1200;
const REPORT_HEIGHT = 760;

export function ExportReportMenu({
  ticker,
  reportRef,
  onCopyLink,
}: ExportReportMenuProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null);
  const [copiedInside, setCopiedInside] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const captureCanvas = async () => {
    if (!reportRef.current) {
      throw new Error('Report template not ready.');
    }
    if ('fonts' in document) {
      await document.fonts.ready;
    }
    return html2canvas(reportRef.current, {
      scale: 2,
      backgroundColor: '#FFFFFF',
      useCORS: true,
      logging: false,
      width: REPORT_WIDTH,
      height: REPORT_HEIGHT,
      windowWidth: REPORT_WIDTH,
      windowHeight: REPORT_HEIGHT,
    });
  };

  const handleExportPng = async () => {
    setExporting('png');
    setErrorMsg(null);
    try {
      const canvas = await captureCanvas();
      const link = document.createElement('a');
      link.download = `AlphaDesk-${ticker}-Quant-Brief-HD.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PNG export failed.');
    } finally {
      setExporting(null);
      setOpen(false);
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
    setErrorMsg(null);
    try {
      const canvas = await captureCanvas();
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'px',
        format: [REPORT_WIDTH, REPORT_HEIGHT],
      });
      pdf.addImage(imgData, 'PNG', 0, 0, REPORT_WIDTH, REPORT_HEIGHT, undefined, 'FAST');
      pdf.save(`AlphaDesk-${ticker}-Quant-Brief.pdf`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setExporting(null);
      setOpen(false);
    }
  };

  const handleCopyLink = async () => {
    if (onCopyLink) {
      await onCopyLink();
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(window.location.href);
    }
    setCopiedInside(true);
    window.setTimeout(() => {
      setCopiedInside(false);
      setOpen(false);
    }, 900);
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={exporting !== null}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
      >
        {exporting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
        ) : (
          <Download className="h-3.5 w-3.5 text-slate-600" />
        )}
        <span>{exporting ? `Exporting ${exporting.toUpperCase()}...` : 'Export Report'}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <div className="absolute left-0 top-[42px] z-50 w-[min(92vw,260px)] overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-elevated sm:left-auto sm:right-0">
          <button
            type="button"
            onClick={() => void handleExportPng()}
            disabled={exporting !== null}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
          >
            {exporting === 'png' ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            ) : (
              <ImageIcon className="h-4 w-4 text-indigo-600" />
            )}
            <div>
              <p className="font-semibold">Download PNG (HD)</p>
              <p className="text-[10px] text-slate-400">Retina 2x · 2400×1520 with QR</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exporting !== null}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
          >
            {exporting === 'pdf' ? (
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
            ) : (
              <FileText className="h-4 w-4 text-emerald-600" />
            )}
            <div>
              <p className="font-semibold">Download PDF (1-Page)</p>
              <p className="text-[10px] text-slate-400">Print-ready institutional brief</p>
            </div>
          </button>

          <div className="my-1 border-t border-slate-100" />

          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            {copiedInside ? (
              <Check className="h-4 w-4 text-emerald-600" />
            ) : (
              <Link2 className="h-4 w-4 text-slate-500" />
            )}
            <div>
              <p className="font-semibold">
                {copiedInside ? 'Link Copied!' : 'Copy Share Link'}
              </p>
              <p className="text-[10px] text-slate-400">Share live /stock/{ticker}</p>
            </div>
          </button>
        </div>
      )}

      {errorMsg && (
        <p className="mt-1.5 text-[11px] font-medium text-red-600">{errorMsg}</p>
      )}
    </div>
  );
}
