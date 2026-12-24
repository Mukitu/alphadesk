import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, Download, FileText, Image as ImageIcon } from 'lucide-react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

interface ExportReportMenuProps {
  ticker: string;
  reportRef: RefObject<HTMLDivElement>;
}

const REPORT_WIDTH = 1200;
const REPORT_HEIGHT = 760;

export function ExportReportMenu({ ticker, reportRef }: ExportReportMenuProps) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState<'png' | 'pdf' | null>(null);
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
    try {
      const canvas = await captureCanvas();
      const link = document.createElement('a');
      link.download = `AlphaDesk-${ticker}-Quant-Brief.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setExporting(null);
      setOpen(false);
    }
  };

  const handleExportPdf = async () => {
    setExporting('pdf');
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
    } finally {
      setExporting(null);
      setOpen(false);
    }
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
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600" />
        ) : (
          <Download className="h-3.5 w-3.5 text-slate-600" />
        )}
        <span>{exporting ? `Exporting ${exporting.toUpperCase()}...` : 'Export Report'}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </button>

      {open && (
        <div className="absolute right-0 top-[42px] z-30 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-elevated">
          <button
            type="button"
            onClick={() => void handleExportPng()}
            disabled={exporting !== null}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <ImageIcon className="h-4 w-4 text-indigo-600" />
            <div>
              <p className="font-semibold">Download PNG</p>
              <p className="text-[10px] text-slate-400">Retina 2x tearsheet + QR</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exporting !== null}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <FileText className="h-4 w-4 text-emerald-600" />
            <div>
              <p className="font-semibold">Download PDF</p>
              <p className="text-[10px] text-slate-400">Single-page brief + QR</p>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
