import { Helmet } from 'react-helmet-async';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Layers } from 'lucide-react';

interface PlaceholderPageProps {
  title: string;
  description: string;
  badge: string;
  useTickerParam?: boolean;
}

export function PlaceholderPage({
  title,
  description,
  badge,
  useTickerParam = false,
}: PlaceholderPageProps) {
  const { ticker } = useParams<{ ticker: string }>();
  const resolvedTicker = useTickerParam && ticker ? ticker.toUpperCase() : null;
  const pageTitle = resolvedTicker ? `${resolvedTicker} — ${title}` : title;

  return (
    <>
      <Helmet>
        <title>{pageTitle} · AlphaDesk</title>
        <meta name="description" content={description} />
      </Helmet>

      <section className="mx-auto max-w-3xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-card sm:p-10">
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <Layers className="h-3.5 w-3.5" />
              {badge}
            </span>
            {resolvedTicker && (
              <span className="tabular-nums-mono rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-900">
                {resolvedTicker}
              </span>
            )}
          </div>

          <h1 className="mt-6 font-display text-3xl font-bold tracking-tight text-slate-900">
            {pageTitle}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            {description}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-6">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Screener
            </Link>
            <Link
              to="/pricing"
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              View Plans
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
