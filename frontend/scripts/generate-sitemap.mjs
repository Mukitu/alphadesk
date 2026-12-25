/**
 * Generates /frontend/public/sitemap.xml with static pages and all 100 US stock URLs.
 * Reads VITE_APP_URL from process.env or frontend/.env (defaults to https://alpha.mukisoft.tech).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(FRONTEND_DIR, '.env');
const OUTPUT_PATH = path.join(FRONTEND_DIR, 'public', 'sitemap.xml');

const TICKERS = [
  'AAPL', 'MSFT', 'NVDA', 'AVGO', 'AMD', 'ORCL', 'CRM', 'ADBE', 'QCOM', 'TXN',
  'MU', 'INTC', 'NOW', 'PANW', 'CRWD', 'PLTR', 'IBM', 'CSCO', 'INTU', 'AMAT',
  'LRCX', 'KLAC', 'SNPS', 'CDNS', 'ADI', 'MRVL', 'FTNT', 'SNOW', 'SHOP', 'NET',
  'GOOGL', 'META', 'NFLX', 'DIS', 'TMUS', 'VZ', 'T', 'CMCSA', 'SPOT', 'AMZN',
  'TSLA', 'HD', 'MCD', 'NKE', 'SBUX', 'BKNG', 'LOW', 'TJX', 'ABNB', 'UBER',
  'CMG', 'MAR', 'JPM', 'BRK-B', 'V', 'MA', 'BAC', 'GS', 'MS', 'WFC',
  'C', 'BLK', 'SCHW', 'AXP', 'PYPL', 'SPGI', 'COIN', 'LLY', 'UNH', 'JNJ',
  'ABBV', 'MRK', 'PFE', 'TMO', 'ABT', 'DHR', 'ISRG', 'AMGN', 'GILD', 'VRTX',
  'XOM', 'CVX', 'COP', 'SLB', 'EOG', 'OXY', 'CAT', 'BA', 'GE', 'HON',
  'UNP', 'RTX', 'LMT', 'DE', 'WMT', 'COST', 'PG', 'KO', 'PEP', 'PM',
];

function readAppUrl() {
  if (process.env.VITE_APP_URL) {
    return process.env.VITE_APP_URL.trim().replace(/\/+$/, '');
  }
  if (fs.existsSync(ENV_PATH)) {
    const lines = fs.readFileSync(ENV_PATH, 'utf-8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('VITE_APP_URL=')) {
        const val = trimmed.slice('VITE_APP_URL='.length).trim().replace(/^["']|["']$/g, '');
        if (val) return val.replace(/\/+$/, '');
      }
    }
  }
  return 'https://alpha.mukisoft.tech';
}

const baseUrl = readAppUrl();
const lastmod = new Date().toISOString().slice(0, 10);

const staticRoutes = [
  { loc: '/', changefreq: 'hourly', priority: '1.0' },
  { loc: '/pricing', changefreq: 'weekly', priority: '0.9' },
  { loc: '/terms', changefreq: 'monthly', priority: '0.4' },
  { loc: '/privacy', changefreq: 'monthly', priority: '0.4' },
  { loc: '/refund', changefreq: 'monthly', priority: '0.4' },
];

const stockRoutes = TICKERS.map((ticker) => ({
  loc: `/stock/${ticker}`,
  changefreq: 'daily',
  priority: '0.8',
}));

const urls = [...staticRoutes, ...stockRoutes];
const xmlEntries = urls
  .map(
    (entry) => `  <url>
    <loc>${baseUrl}${entry.loc}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`,
  )
  .join('\n');

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${xmlEntries}
</urlset>
`;

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, xml, 'utf-8');
console.log(`Generated sitemap.xml with ${urls.length} URLs for ${baseUrl} -> ${OUTPUT_PATH}`);
