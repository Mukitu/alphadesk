"""AlphaDesk quantitative equity universe — Top 50 liquid US stocks."""

from __future__ import annotations

from typing import TypedDict


class StockMeta(TypedDict):
    ticker: str
    company_name: str
    sector: str
    industry: str


US_STOCK_UNIVERSE: list[StockMeta] = [
    # Technology & Semiconductors (16)
    {
        "ticker": "AAPL",
        "company_name": "Apple Inc.",
        "sector": "Technology",
        "industry": "Consumer Electronics",
    },
    {
        "ticker": "MSFT",
        "company_name": "Microsoft Corporation",
        "sector": "Technology",
        "industry": "Software - Infrastructure",
    },
    {
        "ticker": "NVDA",
        "company_name": "NVIDIA Corporation",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "AVGO",
        "company_name": "Broadcom Inc.",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "AMD",
        "company_name": "Advanced Micro Devices, Inc.",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "ORCL",
        "company_name": "Oracle Corporation",
        "sector": "Technology",
        "industry": "Software - Infrastructure",
    },
    {
        "ticker": "CRM",
        "company_name": "Salesforce, Inc.",
        "sector": "Technology",
        "industry": "Software - Application",
    },
    {
        "ticker": "ADBE",
        "company_name": "Adobe Inc.",
        "sector": "Technology",
        "industry": "Software - Infrastructure",
    },
    {
        "ticker": "QCOM",
        "company_name": "QUALCOMM Incorporated",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "TXN",
        "company_name": "Texas Instruments Incorporated",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "MU",
        "company_name": "Micron Technology, Inc.",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "INTC",
        "company_name": "Intel Corporation",
        "sector": "Technology",
        "industry": "Semiconductors",
    },
    {
        "ticker": "NOW",
        "company_name": "ServiceNow, Inc.",
        "sector": "Technology",
        "industry": "Software - Application",
    },
    {
        "ticker": "PANW",
        "company_name": "Palo Alto Networks, Inc.",
        "sector": "Technology",
        "industry": "Software - Infrastructure",
    },
    {
        "ticker": "CRWD",
        "company_name": "CrowdStrike Holdings, Inc.",
        "sector": "Technology",
        "industry": "Software - Infrastructure",
    },
    {
        "ticker": "PLTR",
        "company_name": "Palantir Technologies Inc.",
        "sector": "Technology",
        "industry": "Software - Infrastructure",
    },
    # Communication Services (5)
    {
        "ticker": "GOOGL",
        "company_name": "Alphabet Inc.",
        "sector": "Communication Services",
        "industry": "Internet Content & Information",
    },
    {
        "ticker": "META",
        "company_name": "Meta Platforms, Inc.",
        "sector": "Communication Services",
        "industry": "Internet Content & Information",
    },
    {
        "ticker": "NFLX",
        "company_name": "Netflix, Inc.",
        "sector": "Communication Services",
        "industry": "Entertainment",
    },
    {
        "ticker": "DIS",
        "company_name": "The Walt Disney Company",
        "sector": "Communication Services",
        "industry": "Entertainment",
    },
    {
        "ticker": "TMUS",
        "company_name": "T-Mobile US, Inc.",
        "sector": "Communication Services",
        "industry": "Telecom Services",
    },
    # Consumer Discretionary (7)
    {
        "ticker": "AMZN",
        "company_name": "Amazon.com, Inc.",
        "sector": "Consumer Discretionary",
        "industry": "Internet Retail",
    },
    {
        "ticker": "TSLA",
        "company_name": "Tesla, Inc.",
        "sector": "Consumer Discretionary",
        "industry": "Auto Manufacturers",
    },
    {
        "ticker": "HD",
        "company_name": "The Home Depot, Inc.",
        "sector": "Consumer Discretionary",
        "industry": "Home Improvement Retail",
    },
    {
        "ticker": "MCD",
        "company_name": "McDonald's Corporation",
        "sector": "Consumer Discretionary",
        "industry": "Restaurants",
    },
    {
        "ticker": "NKE",
        "company_name": "NIKE, Inc.",
        "sector": "Consumer Discretionary",
        "industry": "Footwear & Accessories",
    },
    {
        "ticker": "SBUX",
        "company_name": "Starbucks Corporation",
        "sector": "Consumer Discretionary",
        "industry": "Restaurants",
    },
    {
        "ticker": "BKNG",
        "company_name": "Booking Holdings Inc.",
        "sector": "Consumer Discretionary",
        "industry": "Travel Services",
    },
    # Financials (8)
    {
        "ticker": "JPM",
        "company_name": "JPMorgan Chase & Co.",
        "sector": "Financials",
        "industry": "Banks - Diversified",
    },
    {
        "ticker": "BRK-B",
        "company_name": "Berkshire Hathaway Inc.",
        "sector": "Financials",
        "industry": "Insurance - Diversified",
    },
    {
        "ticker": "V",
        "company_name": "Visa Inc.",
        "sector": "Financials",
        "industry": "Credit Services",
    },
    {
        "ticker": "MA",
        "company_name": "Mastercard Incorporated",
        "sector": "Financials",
        "industry": "Credit Services",
    },
    {
        "ticker": "BAC",
        "company_name": "Bank of America Corporation",
        "sector": "Financials",
        "industry": "Banks - Diversified",
    },
    {
        "ticker": "GS",
        "company_name": "The Goldman Sachs Group, Inc.",
        "sector": "Financials",
        "industry": "Capital Markets",
    },
    {
        "ticker": "MS",
        "company_name": "Morgan Stanley",
        "sector": "Financials",
        "industry": "Capital Markets",
    },
    {
        "ticker": "WFC",
        "company_name": "Wells Fargo & Company",
        "sector": "Financials",
        "industry": "Banks - Diversified",
    },
    # Healthcare (6)
    {
        "ticker": "LLY",
        "company_name": "Eli Lilly and Company",
        "sector": "Healthcare",
        "industry": "Drug Manufacturers - General",
    },
    {
        "ticker": "UNH",
        "company_name": "UnitedHealth Group Incorporated",
        "sector": "Healthcare",
        "industry": "Healthcare Plans",
    },
    {
        "ticker": "JNJ",
        "company_name": "Johnson & Johnson",
        "sector": "Healthcare",
        "industry": "Drug Manufacturers - General",
    },
    {
        "ticker": "ABBV",
        "company_name": "AbbVie Inc.",
        "sector": "Healthcare",
        "industry": "Drug Manufacturers - General",
    },
    {
        "ticker": "MRK",
        "company_name": "Merck & Co., Inc.",
        "sector": "Healthcare",
        "industry": "Drug Manufacturers - General",
    },
    {
        "ticker": "PFE",
        "company_name": "Pfizer Inc.",
        "sector": "Healthcare",
        "industry": "Drug Manufacturers - General",
    },
    # Energy (3)
    {
        "ticker": "XOM",
        "company_name": "Exxon Mobil Corporation",
        "sector": "Energy",
        "industry": "Oil & Gas Integrated",
    },
    {
        "ticker": "CVX",
        "company_name": "Chevron Corporation",
        "sector": "Energy",
        "industry": "Oil & Gas Integrated",
    },
    {
        "ticker": "COP",
        "company_name": "ConocoPhillips",
        "sector": "Energy",
        "industry": "Oil & Gas E&P",
    },
    # Industrials (3)
    {
        "ticker": "CAT",
        "company_name": "Caterpillar Inc.",
        "sector": "Industrials",
        "industry": "Farm & Heavy Construction Machinery",
    },
    {
        "ticker": "BA",
        "company_name": "The Boeing Company",
        "sector": "Industrials",
        "industry": "Aerospace & Defense",
    },
    {
        "ticker": "GE",
        "company_name": "GE Aerospace",
        "sector": "Industrials",
        "industry": "Aerospace & Defense",
    },
    # Consumer Staples (2)
    {
        "ticker": "WMT",
        "company_name": "Walmart Inc.",
        "sector": "Consumer Staples",
        "industry": "Discount Stores",
    },
    {
        "ticker": "COST",
        "company_name": "Costco Wholesale Corporation",
        "sector": "Consumer Staples",
        "industry": "Discount Stores",
    },
]

UNIVERSE_BY_TICKER: dict[str, StockMeta] = {
    item["ticker"]: item for item in US_STOCK_UNIVERSE
}


def get_tickers() -> list[str]:
    """Return all 50 ticker symbols in the AlphaDesk universe."""
    return [item["ticker"] for item in US_STOCK_UNIVERSE]


def get_stock_meta(ticker: str) -> StockMeta | None:
    """Look up company metadata for a ticker symbol (case-insensitive)."""
    normalized = ticker.upper().strip().replace(".", "-")
    return UNIVERSE_BY_TICKER.get(normalized)


def get_sectors() -> list[str]:
    """Return sorted list of unique sectors in the universe."""
    return sorted({item["sector"] for item in US_STOCK_UNIVERSE})
