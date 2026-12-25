import { forwardRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { formatPercent, formatPrice, formatProbability } from '../../lib/format';
import type { AiBriefResponse, StockDetailResponse } from '../../types/stock';

interface ShareableReportCardProps {
  stock: StockDetailResponse;
  aiBrief?: AiBriefResponse | null;
}

type Bias = 'Bullish' | 'Neutral' | 'Bearish';

function pillStyle(bias: Bias) {
  if (bias === 'Bullish') return { bg: '#ECFDF5', text: '#047857', border: '#A7F3D0' };
  if (bias === 'Bearish') return { bg: '#FEF2F2', text: '#B91C1C', border: '#FECACA' };
  return { bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' };
}

/**
 * Ultra-premium 1200x760 actionable equity research tearsheet captured by html2canvas / jsPDF.
 * Features unmistakable verdict banner, Tactical Action Zone bar, Groq AI headline,
 * Confluence ring, key levels, top 8 indicators, and scannable QR code.
 */
export const ShareableReportCard = forwardRef<HTMLDivElement, ShareableReportCardProps>(
  function ShareableReportCard({ stock, aiBrief }, ref) {
    const domain = (import.meta.env.VITE_APP_DOMAIN || 'alpha.mukisoft.tech').replace(
      /^https?:\/\//,
      '',
    );
    const liveUrl = `https://${domain}/stock/${encodeURIComponent(stock.ticker)}`;
    const isUp = stock.change_percent >= 0;
    const ind = stock.indicators;
    const price = stock.current_price;

    const rawVerdict = (aiBrief?.verdict || stock.signal_label || 'HOLD').toUpperCase();
    const displayVerdict = rawVerdict === 'HOLD' ? 'HOLD / WAIT' : rawVerdict;
    const isBull = displayVerdict.includes('BUY');
    const isHold = displayVerdict.includes('HOLD');

    const verdictBanner = isBull
      ? {
          strip: 'linear-gradient(90deg, #059669 0%, #10B981 55%, #0F172A 100%)',
          badgeBg: '#059669',
          badgeBorder: '#047857',
          badgeText: '#FFFFFF',
          accentText: '#047857',
          accentSoft: '#ECFDF5',
          accentSoftBorder: '#A7F3D0',
        }
      : isHold
        ? {
            strip: 'linear-gradient(90deg, #D97706 0%, #F59E0B 55%, #0F172A 100%)',
            badgeBg: '#D97706',
            badgeBorder: '#B45309',
            badgeText: '#FFFFFF',
            accentText: '#B45309',
            accentSoft: '#FFFBEB',
            accentSoftBorder: '#FDE68A',
          }
        : {
            strip: 'linear-gradient(90deg, #DC2626 0%, #E11D48 55%, #0F172A 100%)',
            badgeBg: '#DC2626',
            badgeBorder: '#B91C1C',
            badgeText: '#FFFFFF',
            accentText: '#B91C1C',
            accentSoft: '#FEF2F2',
            accentSoftBorder: '#FECACA',
          };

    // Confluence circular ring geometry
    const score = Math.max(0, Math.min(100, stock.confluence_score));
    const ringR = 42;
    const ringCirc = 2 * Math.PI * ringR;
    const ringDash = (score / 100) * ringCirc;
    const ringColor = score >= 65 ? '#059669' : score >= 45 ? '#4F46E5' : '#DC2626';

    const levels = [
      { code: 'R2', label: 'Resistance R2', price: stock.levels.resistance_r2, color: '#DC2626' },
      { code: 'R1', label: 'Resistance R1', price: stock.levels.resistance_r1, color: '#EF4444' },
      { code: 'PP', label: 'Pivot Point', price: stock.levels.pivot_point, color: '#0F172A' },
      { code: 'S1', label: 'Support S1', price: stock.levels.support_s1, color: '#059669' },
      { code: 'S2', label: 'Support S2', price: stock.levels.support_s2, color: '#047857' },
    ];

    const entryZone =
      aiBrief?.entry_zone ||
      `${formatPrice(Math.min(stock.levels.support_s1, price))} – ${formatPrice(price)}`;
    const stopLoss = aiBrief?.stop_loss || formatPrice(stock.levels.support_s1);
    const target1 = aiBrief?.target_1 || formatPrice(stock.levels.resistance_r1);
    const target2 = aiBrief?.target_2 || formatPrice(stock.levels.resistance_r2);
    const headline =
      aiBrief?.action_headline ||
      (isBull
        ? `Constructive trend — monitor pullback near ${formatPrice(stock.levels.support_s1)} (S1)`
        : isHold
          ? `Range-bound near Pivot ${formatPrice(stock.levels.pivot_point)} — await breakout confirmation`
          : `Defensive setup — resistance capped near ${formatPrice(stock.levels.resistance_r1)} (R1)`);

    const rsi = ind.rsi_14 ?? 50;
    const macd = ind.macd ?? 0;
    const macdSig = ind.macd_signal ?? 0;
    const adx = ind.adx_14 ?? 0;
    const plusDi = ind.plus_di_14 ?? 0;
    const minusDi = ind.minus_di_14 ?? 0;
    const ema20 = ind.ema_20 ?? price;
    const ema50 = ind.ema_50 ?? price;
    const ema200 = ind.ema_200 ?? price;
    const atr = ind.atr_14 ?? 0;
    const volRatio = ind.volume_ratio ?? 1;

    const top8Indicators: Array<{ label: string; value: string; bias: Bias }> = [
      {
        label: 'RSI (14)',
        value: rsi.toFixed(1),
        bias: rsi >= 70 ? 'Bearish' : rsi >= 50 || rsi <= 30 ? 'Bullish' : 'Neutral',
      },
      { label: 'MACD', value: macd.toFixed(2), bias: macd >= macdSig ? 'Bullish' : 'Bearish' },
      {
        label: 'ADX (14)',
        value: adx.toFixed(1),
        bias: adx >= 25 ? (plusDi >= minusDi ? 'Bullish' : 'Bearish') : 'Neutral',
      },
      { label: 'EMA 20', value: formatPrice(ema20), bias: price >= ema20 ? 'Bullish' : 'Bearish' },
      { label: 'EMA 50', value: formatPrice(ema50), bias: price >= ema50 ? 'Bullish' : 'Bearish' },
      {
        label: 'EMA 200',
        value: formatPrice(ema200),
        bias: price >= ema200 ? 'Bullish' : 'Bearish',
      },
      { label: 'ATR (14)', value: formatPrice(atr), bias: 'Neutral' },
      {
        label: 'Vol Ratio',
        value: `${volRatio.toFixed(2)}x`,
        bias: volRatio >= 1.25 ? 'Bullish' : 'Neutral',
      },
    ];

    const dateLabel = new Date(stock.updated_at || Date.now()).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

    const summaryBody = aiBrief?.ai_summary || stock.executive_summary;

    const breakdownItems = [
      { label: 'Trend', val: stock.confluence_breakdown?.trend ?? 0, max: 30 },
      { label: 'Momentum', val: stock.confluence_breakdown?.momentum ?? 0, max: 25 },
      { label: 'Structure', val: stock.confluence_breakdown?.structure ?? 0, max: 20 },
      { label: 'Strength', val: stock.confluence_breakdown?.strength ?? 0, max: 15 },
      { label: 'Volume', val: stock.confluence_breakdown?.volume ?? 0, max: 10 },
    ];

    return (
      <div
        ref={ref}
        style={{
          width: '1200px',
          height: '760px',
          backgroundColor: '#FFFFFF',
          color: '#0F172A',
          fontFamily: 'Inter, system-ui, sans-serif',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '34px 44px 26px',
          boxSizing: 'border-box',
          border: '1px solid #E2E8F0',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Color-coded Verdict Top Banner Strip */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: '8px',
            background: verdictBanner.strip,
          }}
        />

        {/* TOP HEADER WITH HUGE UNMISTAKABLE VERDICT BADGE */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: '16px',
            borderBottom: '1px solid #E2E8F0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  backgroundColor: '#0F172A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M4 17.5L9.5 11.5L13.5 14.5L20 6.5"
                    stroke="#FFFFFF"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M15.5 6.5H20V11"
                    stroke="#818CF8"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div>
                <div
                  style={{
                    fontFamily: '"Plus Jakarta Sans", Inter, sans-serif',
                    fontSize: '20px',
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                    lineHeight: 1.1,
                  }}
                >
                  Alpha<span style={{ color: '#4F46E5' }}>Desk</span>
                </div>
                <div
                  style={{
                    fontSize: '9.5px',
                    fontWeight: 700,
                    letterSpacing: '0.12em',
                    color: '#64748B',
                    marginTop: '2px',
                  }}
                >
                  QUANTITATIVE EQUITY BRIEF
                </div>
              </div>
            </div>

            <div style={{ width: '1px', height: '42px', backgroundColor: '#E2E8F0' }} />

            <div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
                <span
                  style={{
                    fontFamily: '"JetBrains Mono", monospace',
                    fontSize: '30px',
                    fontWeight: 800,
                    lineHeight: 1,
                  }}
                >
                  {stock.ticker}
                </span>
                <span style={{ fontSize: '18px', fontWeight: 600, color: '#334155' }}>
                  {stock.company_name}
                </span>
              </div>
              <div style={{ fontSize: '12px', color: '#64748B', marginTop: '4px' }}>
                {stock.sector} · {dateLabel} · Spot{' '}
                <strong style={{ fontFamily: '"JetBrains Mono", monospace', color: '#0F172A' }}>
                  {formatPrice(price)}
                </strong>{' '}
                <strong
                  style={{
                    fontFamily: '"JetBrains Mono", monospace',
                    color: isUp ? '#059669' : '#DC2626',
                  }}
                >
                  ({formatPercent(stock.change_percent)})
                </strong>
              </div>
            </div>
          </div>

          {/* HUGE UNMISTAKABLE DECISION BADGE */}
          <div
            style={{
              backgroundColor: verdictBanner.badgeBg,
              border: `2px solid ${verdictBanner.badgeBorder}`,
              color: verdictBanner.badgeText,
              borderRadius: '14px',
              padding: '10px 24px',
              textAlign: 'center',
              minWidth: '185px',
            }}
          >
            <div
              style={{
                fontSize: '9.5px',
                fontWeight: 700,
                letterSpacing: '0.14em',
                opacity: 0.9,
              }}
            >
              QUANT VERDICT
            </div>
            <div
              style={{
                fontFamily: '"Plus Jakarta Sans", Inter, sans-serif',
                fontSize: '26px',
                fontWeight: 800,
                letterSpacing: '0.02em',
                lineHeight: 1.15,
                marginTop: '2px',
              }}
            >
              {displayVerdict}
            </div>
          </div>
        </div>

        {/* TACTICAL ACTION ZONE BAR */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.25fr 1fr 1fr 1fr',
            gap: '12px',
            marginTop: '14px',
          }}
        >
          {[
            { label: 'ENTRY ZONE', value: entryZone, bg: '#EEF2FF', border: '#C7D2FE', labelColor: '#4F46E5', valColor: '#1E1B4B' },
            { label: 'STOP-LOSS (S1)', value: stopLoss, bg: '#FEF2F2', border: '#FECACA', labelColor: '#DC2626', valColor: '#991B1B' },
            { label: 'TARGET R1', value: target1, bg: '#ECFDF5', border: '#A7F3D0', labelColor: '#059669', valColor: '#065F46' },
            { label: 'TARGET R2', value: target2, bg: '#ECFDF5', border: '#6EE7B7', labelColor: '#047857', valColor: '#064E3B' },
          ].map((zone) => (
            <div
              key={zone.label}
              style={{
                backgroundColor: zone.bg,
                border: `1px solid ${zone.border}`,
                borderRadius: '10px',
                padding: '9px 14px',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <span style={{ fontSize: '9.5px', fontWeight: 800, letterSpacing: '0.09em', color: zone.labelColor }}>
                {zone.label}
              </span>
              <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '16px', fontWeight: 800, color: zone.valColor, marginTop: '3px' }}>
                {zone.value}
              </span>
            </div>
          ))}
        </div>

        {/* MAIN 3-COLUMN TEARSHEET GRID */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.05fr 0.92fr 1.28fr',
            gap: '14px',
            marginTop: '14px',
          }}
        >
          {/* Col 1: Confluence Ring + ML Breakout + Breakdown */}
          <div
            style={{
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '14px',
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <div style={{ position: 'relative', width: '98px', height: '98px', flexShrink: 0 }}>
                <svg viewBox="0 0 98 98" width="98" height="98">
                  <circle cx="49" cy="49" r={ringR} fill="none" stroke="#E2E8F0" strokeWidth="8.5" />
                  <circle
                    cx="49"
                    cy="49"
                    r={ringR}
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="8.5"
                    strokeLinecap="round"
                    strokeDasharray={`${ringDash} ${ringCirc}`}
                    transform="rotate(-90 49 49)"
                  />
                </svg>
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '25px', fontWeight: 800, color: ringColor, lineHeight: 1 }}>
                    {score}
                  </span>
                  <span style={{ fontSize: '9.5px', color: '#64748B', fontWeight: 700, marginTop: '2px' }}>
                    / 100
                  </span>
                </div>
              </div>

              <div>
                <div style={{ fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B' }}>
                  Confluence Score
                </div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', marginTop: '1px' }}>
                  20-Indicator Composite
                </div>
                <div
                  style={{
                    marginTop: '8px',
                    padding: '5px 9px',
                    borderRadius: '8px',
                    backgroundColor: '#EEF2FF',
                    border: '1px solid #C7D2FE',
                  }}
                >
                  <div style={{ fontSize: '9px', fontWeight: 700, color: '#4F46E5', letterSpacing: '0.06em' }}>
                    ML 5D +3% BREAKOUT
                  </div>
                  <div style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '18px', fontWeight: 800, color: '#3730A3', marginTop: '1px' }}>
                    {stock.ml_bullish_prob !== null && Number.isFinite(stock.ml_bullish_prob)
                      ? formatProbability(stock.ml_bullish_prob)
                      : 'N/A'}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {breakdownItems.map((b) => {
                const pct = Math.max(0, Math.min(100, (b.val / b.max) * 100));
                return (
                  <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ width: '62px', fontSize: '10.5px', fontWeight: 600, color: '#475569' }}>
                      {b.label}
                    </span>
                    <div style={{ flex: 1, height: '6px', backgroundColor: '#E2E8F0', borderRadius: '99px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          backgroundColor: pct >= 66 ? '#059669' : pct >= 45 ? '#4F46E5' : '#DC2626',
                        }}
                      />
                    </div>
                    <span style={{ width: '38px', textAlign: 'right', fontFamily: '"JetBrains Mono", monospace', fontSize: '10px', fontWeight: 600, color: '#334155' }}>
                      {b.val.toFixed(0)}/{b.max}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Col 2: Key Price Levels */}
          <div
            style={{
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '14px',
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B', paddingBottom: '8px', borderBottom: '1px solid #E2E8F0' }}>
              Key Price Levels
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1, marginTop: '8px' }}>
              {levels.map((lvl) => {
                const dist = price > 0 ? ((lvl.price - price) / price) * 100 : 0;
                const isPivot = lvl.code === 'PP';
                return (
                  <div
                    key={lvl.code}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: isPivot ? '6px 9px' : '4px 2px',
                      borderRadius: isPivot ? '8px' : '0',
                      backgroundColor: isPivot ? '#FFFFFF' : 'transparent',
                      border: isPivot ? '1px solid #CBD5E1' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <span
                        style={{
                          fontFamily: '"JetBrains Mono", monospace',
                          fontSize: '9.5px',
                          fontWeight: 800,
                          width: '26px',
                          textAlign: 'center',
                          padding: '2px 0',
                          borderRadius: '5px',
                          color: lvl.color,
                          backgroundColor: isPivot ? '#F1F5F9' : lvl.code.startsWith('R') ? '#FEF2F2' : '#ECFDF5',
                        }}
                      >
                        {lvl.code}
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: isPivot ? 700 : 500, color: '#334155' }}>
                        {lvl.label}
                      </span>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
                        {formatPrice(lvl.price)}
                      </span>
                      <span style={{ marginLeft: '7px', fontFamily: '"JetBrains Mono", monospace', fontSize: '10px', fontWeight: 600, color: dist >= 0 ? '#059669' : '#DC2626' }}>
                        {dist >= 0 ? '+' : ''}{dist.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Col 3: Top 8 Indicators */}
          <div
            style={{
              backgroundColor: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '14px',
              padding: '16px 18px',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#64748B', paddingBottom: '8px', borderBottom: '1px solid #E2E8F0' }}>
              Top 8 Technical Indicators
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 10px', marginTop: '10px' }}>
              {top8Indicators.map((item) => {
                const st = pillStyle(item.bias);
                return (
                  <div
                    key={item.label}
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '7px 9px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '5px',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '9.5px', fontWeight: 600, color: '#64748B' }}>
                        {item.label}
                      </div>
                      <div style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '12.5px', fontWeight: 700, color: '#0F172A', marginTop: '1px' }}>
                        {item.value}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: '9px',
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: '999px',
                        backgroundColor: st.bg,
                        color: st.text,
                        border: `1px solid ${st.border}`,
                      }}
                    >
                      {item.bias}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* EXECUTIVE SUMMARY WITH GROQ AI VERDICT HEADLINE */}
        <div
          style={{
            marginTop: '14px',
            borderRadius: '12px',
            border: `1px solid ${verdictBanner.accentSoftBorder}`,
            backgroundColor: '#FFFFFF',
            padding: '13px 18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <span style={{ fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: '#4F46E5' }}>
              {aiBrief?.source === 'groq' ? 'Groq AI Executive Verdict' : 'Executive Quantitative Summary'}
            </span>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                color: verdictBanner.accentText,
                backgroundColor: verdictBanner.accentSoft,
                border: `1px solid ${verdictBanner.accentSoftBorder}`,
                borderRadius: '6px',
                padding: '2px 8px',
              }}
            >
              {headline}
            </span>
          </div>
          <p style={{ marginTop: '7px', fontSize: '12px', lineHeight: 1.5, color: '#334155' }}>
            {summaryBody}
          </p>
        </div>

        {/* FOOTER WITH WATERMARK & SCANNABLE QR */}
        <div
          style={{
            marginTop: '12px',
            paddingTop: '12px',
            borderTop: '1px solid #E2E8F0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '20px',
          }}
        >
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>
              Analyzed by AlphaDesk • {domain}/stock/{stock.ticker} • Educational purposes only
            </div>
            <div style={{ fontSize: '10.5px', color: '#64748B', marginTop: '2px' }}>
              {aiBrief?.risk_note ||
                'Quantitative signals & ML probabilities are analytical tools only and do not constitute investment advice.'}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '5px 9px 5px 12px',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              backgroundColor: '#F8FAFC',
              flexShrink: 0,
            }}
          >
            <div style={{ textAlign: 'right' }}>
              <div
                style={{
                  display: 'inline-block',
                  fontSize: '9px',
                  fontWeight: 800,
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase',
                  color: '#4F46E5',
                  backgroundColor: '#EEF2FF',
                  border: '1px solid #C7D2FE',
                  borderRadius: '999px',
                  padding: '2px 8px',
                  marginBottom: '4px',
                }}
              >
                Free Live Terminal
              </div>
              <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#0F172A' }}>
                Scan to Unlock Live AI Verdict & 20 Indicators
              </div>
              <div style={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '9.5px', color: '#4F46E5', marginTop: '2px' }}>
                {domain}/stock/{stock.ticker}
              </div>
            </div>
            <div style={{ padding: '4px', backgroundColor: '#FFFFFF', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
              <QRCodeSVG value={liveUrl} size={54} level="M" fgColor="#0F172A" bgColor="#FFFFFF" />
            </div>
          </div>
        </div>
      </div>
    );
  },
);
