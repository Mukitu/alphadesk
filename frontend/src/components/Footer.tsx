import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <BrandLogo />
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-500">
              Institutional-grade US equity quantitative intelligence. Multi-indicator
              confluence scoring, support/resistance mapping, and AlphaDesk ML breakout
              probabilities delivered on a clean, distraction-free terminal.
            </p>
            <p className="mt-4 font-mono text-xs text-slate-400">
              {import.meta.env.VITE_APP_DOMAIN || 'alpha.mukisoft.tech'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                Platform
              </h3>
              <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
                <li>
                  <Link to="/" className="hover:text-slate-900">
                    Markets
                  </Link>
                </li>
                <li>
                  <Link to="/pricing" className="hover:text-slate-900">
                    Pricing
                  </Link>
                </li>
                <li>
                  <Link to="/dashboard" className="hover:text-slate-900">
                    Dashboard
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                Account
              </h3>
              <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
                <li>
                  <Link to="/login" className="hover:text-slate-900">
                    Sign In
                  </Link>
                </li>
                <li>
                  <Link to="/admin" className="hover:text-slate-900">
                    Admin Console
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900">
                Compliance
              </h3>
              <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
                <li>
                  <Link to="/terms" className="hover:text-slate-900">
                    Terms of Service
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-slate-900">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/refund" className="hover:text-slate-900">
                    Refund Policy
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t border-slate-200/80 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span>For educational and analytical purposes only. Not financial advice.</span>
          </div>
          <p className="text-xs text-slate-400">
            © {year} AlphaDesk. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
