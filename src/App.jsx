import { useState, useEffect, useCallback, useRef } from "react";

// ─── Schwab API Configuration ───
// You need to register at https://developer.schwab.com and create an app.
// Set your callback URL to https://127.0.0.1:8182 (or your preferred URL).
// Paste your App Key (Client ID) and App Secret below.

const CONFIG = {
  SCHWAB_AUTH_URL: "https://api.schwabapi.com/v1/oauth/authorize",
  SCHWAB_TOKEN_URL: "https://api.schwabapi.com/v1/oauth/token",
  SCHWAB_ACCOUNTS_URL: "https://api.schwabapi.com/trader/v1/accounts",
  // ⚠️ FILL THESE IN with your Schwab Developer App credentials:
  CLIENT_ID: "YOUR_APP_KEY_HERE",
  CLIENT_SECRET: "YOUR_APP_SECRET_HERE",
  REDIRECT_URI: "https://127.0.0.1:8182",
};

// ─── Helpers ───
function parseOptionSymbol(symbol) {
  // Schwab OCC option symbols: AAPL  251219C00150000
  // Format: SYMBOL + space + YYMMDD + C/P + strike*1000 (8 digits)
  const match = symbol?.match(
    /^([A-Z]+)\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/
  );
  if (!match) return null;
  const [, ticker, yy, mm, dd, type, strikeRaw] = match;
  const year = 2000 + parseInt(yy);
  const month = parseInt(mm);
  const day = parseInt(dd);
  const strike = parseInt(strikeRaw) / 1000;
  const expDate = new Date(year, month - 1, day);
  return {
    ticker,
    expDate,
    expString: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    type: type === "C" ? "CALL" : "PUT",
    strike,
  };
}

function daysUntil(dateStr) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  const diff = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
  return diff;
}

function urgencyColor(days) {
  if (days < 0) return { bg: "#1a0a0a", border: "#6b2020", text: "#ff4444", badge: "#3a1010" };
  if (days <= 3) return { bg: "#1a0f0a", border: "#6b3520", text: "#ff8844", badge: "#3a1f10" };
  if (days <= 7) return { bg: "#1a1a0a", border: "#6b6b20", text: "#ffcc44", badge: "#2a2a10" };
  if (days <= 30) return { bg: "#0a1a0f", border: "#206b35", text: "#44ff88", badge: "#102a1f" };
  return { bg: "#0a0f1a", border: "#203560", text: "#6699cc", badge: "#101a2a" };
}

function formatCurrency(val) {
  if (val == null) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(val);
}

// ─── Demo Data (used when not connected to Schwab) ───
const DEMO_POSITIONS = [
  { symbol: "AAPL  260220C00230000", quantity: 5, averagePrice: 8.50, marketValue: 5250, dayPnl: 125.00, totalPnl: 750.00, currentPrice: 10.50 },
  { symbol: "AAPL  260220P00210000", quantity: -3, averagePrice: 4.20, marketValue: -1050, dayPnl: -45.00, totalPnl: 210.00, currentPrice: 3.50 },
  { symbol: "TSLA  260213C00280000", quantity: 10, averagePrice: 12.30, marketValue: 15600, dayPnl: 890.00, totalPnl: 3300.00, currentPrice: 15.60 },
  { symbol: "TSLA  260213P00240000", quantity: -5, averagePrice: 6.10, marketValue: -2500, dayPnl: -120.00, totalPnl: -550.00, currentPrice: 5.00 },
  { symbol: "NVDA  260306C00950000", quantity: 2, averagePrice: 45.00, marketValue: 11200, dayPnl: 560.00, totalPnl: 2200.00, currentPrice: 56.00 },
  { symbol: "SPY   260410P00580000", quantity: 8, averagePrice: 3.75, marketValue: 3440, dayPnl: -80.00, totalPnl: 440.00, currentPrice: 4.30 },
  { symbol: "MSFT  260515C00450000", quantity: 4, averagePrice: 18.25, marketValue: 8800, dayPnl: 200.00, totalPnl: 1500.00, currentPrice: 22.00 },
  { symbol: "AMZN  260619C00210000", quantity: 6, averagePrice: 9.80, marketValue: 7320, dayPnl: 330.00, totalPnl: 1920.00, currentPrice: 12.20 },
  { symbol: "META  260717P00550000", quantity: -2, averagePrice: 22.00, marketValue: -3800, dayPnl: -150.00, totalPnl: -400.00, currentPrice: 19.00 },
  { symbol: "GOOGL 260821C00190000", quantity: 10, averagePrice: 7.50, marketValue: 9200, dayPnl: 420.00, totalPnl: 1700.00, currentPrice: 9.20 },
  { symbol: "AMD   260918C00180000", quantity: 15, averagePrice: 5.10, marketValue: 10050, dayPnl: 675.00, totalPnl: 2400.00, currentPrice: 6.70 },
  { symbol: "QQQ   261016P00480000", quantity: 4, averagePrice: 11.00, marketValue: 5200, dayPnl: -60.00, totalPnl: 800.00, currentPrice: 13.00 },
];

// ─── Main Component ───
export default function SchwabOptionsDashboard() {
  const [appKey, setAppKey] = useState(CONFIG.CLIENT_ID === "YOUR_APP_KEY_HERE" ? "" : CONFIG.CLIENT_ID);
  const [appSecret, setAppSecret] = useState(CONFIG.CLIENT_SECRET === "YOUR_APP_SECRET_HERE" ? "" : CONFIG.CLIENT_SECRET);
  const [accessToken, setAccessToken] = useState(null);
  const [positions, setPositions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [demoMode, setDemoMode] = useState(false);
  const [filter, setFilter] = useState("all"); // all | calls | puts
  const [searchTicker, setSearchTicker] = useState("");
  const [sortDir, setSortDir] = useState("asc"); // asc = soonest first
  const [showSetup, setShowSetup] = useState(true);
  const [hoveredRow, setHoveredRow] = useState(null);
  const [animateIn, setAnimateIn] = useState(false);
  const tickerRef = useRef(null);

  useEffect(() => {
    setTimeout(() => setAnimateIn(true), 100);
  }, []);

  // ─── Load Demo Data ───
  const loadDemo = useCallback(() => {
    setDemoMode(true);
    setShowSetup(false);
    setPositions(DEMO_POSITIONS);
  }, []);

  // ─── Process & Sort Options ───
  const processedOptions = positions
    .map((pos) => {
      const parsed = parseOptionSymbol(pos.symbol);
      if (!parsed) return null;
      return { ...pos, ...parsed, days: daysUntil(parsed.expString) };
    })
    .filter(Boolean)
    .filter((opt) => {
      if (filter === "calls") return opt.type === "CALL";
      if (filter === "puts") return opt.type === "PUT";
      return true;
    })
    .filter((opt) => {
      if (!searchTicker) return true;
      return opt.ticker.toLowerCase().includes(searchTicker.toLowerCase());
    })
    .sort((a, b) => (sortDir === "asc" ? a.days - b.days : b.days - a.days));

  // ─── Summary Stats ───
  const totalValue = processedOptions.reduce((s, o) => s + (o.marketValue || 0), 0);
  const totalDayPnl = processedOptions.reduce((s, o) => s + (o.dayPnl || 0), 0);
  const expiringThisWeek = processedOptions.filter((o) => o.days >= 0 && o.days <= 7).length;
  const totalContracts = processedOptions.reduce((s, o) => s + Math.abs(o.quantity || 0), 0);

  // ─── Auth Flow Instructions ───
  const authUrl = appKey
    ? `${CONFIG.SCHWAB_AUTH_URL}?client_id=${encodeURIComponent(appKey)}&redirect_uri=${encodeURIComponent(CONFIG.REDIRECT_URI)}&response_type=code`
    : null;

  return (
    <div style={{
      minHeight: "100vh",
      background: "#07080c",
      fontFamily: "'JetBrains Mono', 'SF Mono', 'Fira Code', monospace",
      color: "#c8ccd4",
      overflow: "hidden",
    }}>
      {/* Subtle grid background */}
      <div style={{
        position: "fixed", inset: 0, zIndex: 0,
        backgroundImage: `
          linear-gradient(rgba(30,40,60,0.15) 1px, transparent 1px),
          linear-gradient(90deg, rgba(30,40,60,0.15) 1px, transparent 1px)
        `,
        backgroundSize: "40px 40px",
        pointerEvents: "none",
      }} />

      {/* Ambient glow */}
      <div style={{
        position: "fixed", top: "-200px", right: "-200px", zIndex: 0,
        width: "600px", height: "600px", borderRadius: "50%",
        background: "radial-gradient(circle, rgba(40,80,140,0.08) 0%, transparent 70%)",
        pointerEvents: "none",
      }} />

      <div style={{ position: "relative", zIndex: 1, maxWidth: "1280px", margin: "0 auto", padding: "24px 20px" }}>

        {/* ─── Header ─── */}
        <header style={{
          opacity: animateIn ? 1 : 0,
          transform: animateIn ? "translateY(0)" : "translateY(-20px)",
          transition: "all 0.6s cubic-bezier(0.16, 1, 0.3, 1)",
          marginBottom: "32px",
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div style={{
                width: "42px", height: "42px", borderRadius: "10px",
                background: "linear-gradient(135deg, #1a3a5c, #0d1f33)",
                border: "1px solid #1e3a5a",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: "20px", fontWeight: "bold", color: "#4a9eff",
                boxShadow: "0 0 20px rgba(74,158,255,0.1)",
              }}>⧫</div>
              <div>
                <h1 style={{
                  fontSize: "22px", fontWeight: 700, margin: 0,
                  background: "linear-gradient(135deg, #e0e6ef, #8899aa)",
                  WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
                  letterSpacing: "-0.5px",
                }}>Options Terminal</h1>
                <p style={{ fontSize: "11px", color: "#4a5568", margin: "2px 0 0", letterSpacing: "2px", textTransform: "uppercase" }}>
                  Schwab · ThinkorSwim
                </p>
              </div>
            </div>

            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              {demoMode && (
                <span style={{
                  padding: "5px 12px", borderRadius: "6px", fontSize: "10px",
                  background: "#1a1a2e", border: "1px solid #2a2a4e", color: "#8888cc",
                  letterSpacing: "1.5px", textTransform: "uppercase",
                }}>Demo Mode</span>
              )}
              {!demoMode && !accessToken && (
                <button onClick={loadDemo} style={{
                  padding: "8px 16px", borderRadius: "8px", border: "1px solid #1e3a5a",
                  background: "linear-gradient(135deg, #0d1f33, #1a3a5c)",
                  color: "#4a9eff", fontSize: "12px", cursor: "pointer",
                  transition: "all 0.2s", letterSpacing: "0.5px",
                }}
                  onMouseEnter={(e) => { e.target.style.background = "linear-gradient(135deg, #1a3a5c, #2a5a8c)"; e.target.style.boxShadow = "0 0 20px rgba(74,158,255,0.15)"; }}
                  onMouseLeave={(e) => { e.target.style.background = "linear-gradient(135deg, #0d1f33, #1a3a5c)"; e.target.style.boxShadow = "none"; }}
                >
                  ▸ Load Demo
                </button>
              )}
            </div>
          </div>
        </header>

        {/* ─── Setup Panel ─── */}
        {showSetup && !demoMode && (
          <div style={{
            opacity: animateIn ? 1 : 0,
            transform: animateIn ? "translateY(0)" : "translateY(20px)",
            transition: "all 0.6s cubic-bezier(0.16, 1, 0.3, 1) 0.1s",
            background: "#0c0e14",
            border: "1px solid #1a1e2e",
            borderRadius: "12px",
            padding: "28px",
            marginBottom: "28px",
          }}>
            <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#e0e6ef", margin: "0 0 20px", letterSpacing: "-0.3px" }}>
              Connect to Schwab
            </h2>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginBottom: "20px" }}>
              <div>
                <label style={{ fontSize: "10px", color: "#4a5568", letterSpacing: "1.5px", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>App Key (Client ID)</label>
                <input
                  type="text"
                  value={appKey}
                  onChange={(e) => setAppKey(e.target.value)}
                  placeholder="Paste your App Key..."
                  style={{
                    width: "100%", padding: "10px 14px", borderRadius: "8px",
                    border: "1px solid #1a1e2e", background: "#07080c",
                    color: "#c8ccd4", fontSize: "13px", fontFamily: "inherit",
                    outline: "none", boxSizing: "border-box",
                    transition: "border-color 0.2s",
                  }}
                  onFocus={(e) => e.target.style.borderColor = "#2a4a6a"}
                  onBlur={(e) => e.target.style.borderColor = "#1a1e2e"}
                />
              </div>
              <div>
                <label style={{ fontSize: "10px", color: "#4a5568", letterSpacing: "1.5px", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>App Secret</label>
                <input
                  type="password"
                  value={appSecret}
                  onChange={(e) => setAppSecret(e.target.value)}
                  placeholder="Paste your App Secret..."
                  style={{
                    width: "100%", padding: "10px 14px", borderRadius: "8px",
                    border: "1px solid #1a1e2e", background: "#07080c",
                    color: "#c8ccd4", fontSize: "13px", fontFamily: "inherit",
                    outline: "none", boxSizing: "border-box",
                    transition: "border-color 0.2s",
                  }}
                  onFocus={(e) => e.target.style.borderColor = "#2a4a6a"}
                  onBlur={(e) => e.target.style.borderColor = "#1a1e2e"}
                />
              </div>
            </div>

            {/* Steps */}
            <div style={{ background: "#0a0c12", borderRadius: "10px", padding: "20px", border: "1px solid #12141e" }}>
              <p style={{ fontSize: "10px", color: "#4a5568", letterSpacing: "1.5px", textTransform: "uppercase", margin: "0 0 14px" }}>Setup Instructions</p>
              {[
                { n: "01", text: "Register at developer.schwab.com and create an app", detail: "Select 'Accounts and Trading Production'. Set callback URL to https://127.0.0.1:8182" },
                { n: "02", text: "Enter your App Key and Secret above", detail: "Found under Dashboard → Your App → View Details" },
                { n: "03", text: "Authorize via Schwab OAuth", detail: "Click the button below to open the Schwab login. After logging in, you'll be redirected with an auth code." },
                { n: "04", text: "Exchange the auth code for tokens", detail: "The app will exchange the code for access + refresh tokens (access expires in 30min, refresh in 7 days)" },
              ].map((step, i) => (
                <div key={i} style={{ display: "flex", gap: "14px", marginBottom: i < 3 ? "14px" : 0 }}>
                  <span style={{
                    fontSize: "10px", color: "#2a5a8c", fontWeight: 700,
                    minWidth: "24px", lineHeight: "20px",
                  }}>{step.n}</span>
                  <div>
                    <p style={{ fontSize: "13px", color: "#c8ccd4", margin: 0, lineHeight: "20px" }}>{step.text}</p>
                    <p style={{ fontSize: "11px", color: "#3a4558", margin: "3px 0 0", lineHeight: "16px" }}>{step.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: "20px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
              {authUrl && appKey && (
                <a href={authUrl} target="_blank" rel="noopener noreferrer" style={{
                  display: "inline-flex", alignItems: "center", gap: "8px",
                  padding: "10px 20px", borderRadius: "8px",
                  background: "linear-gradient(135deg, #1a3a5c, #2a5a8c)",
                  color: "#e0e6ef", fontSize: "13px", textDecoration: "none",
                  border: "1px solid #2a5a8c", cursor: "pointer",
                  transition: "all 0.2s",
                }}
                  onMouseEnter={(e) => e.target.style.boxShadow = "0 0 24px rgba(74,158,255,0.2)"}
                  onMouseLeave={(e) => e.target.style.boxShadow = "none"}
                >
                  ⧫ Open Schwab Authorization
                </a>
              )}
              <button onClick={loadDemo} style={{
                padding: "10px 20px", borderRadius: "8px",
                border: "1px solid #1a1e2e", background: "transparent",
                color: "#4a5568", fontSize: "13px", cursor: "pointer",
                transition: "all 0.2s",
              }}
                onMouseEnter={(e) => { e.target.style.borderColor = "#2a3a4e"; e.target.style.color = "#8899aa"; }}
                onMouseLeave={(e) => { e.target.style.borderColor = "#1a1e2e"; e.target.style.color = "#4a5568"; }}
              >
                Skip → Use Demo Data
              </button>
            </div>

            {/* Token input for manual flow */}
            <div style={{ marginTop: "20px", paddingTop: "20px", borderTop: "1px solid #12141e" }}>
              <label style={{ fontSize: "10px", color: "#4a5568", letterSpacing: "1.5px", textTransform: "uppercase", display: "block", marginBottom: "6px" }}>
                Access Token (paste if you have one)
              </label>
              <div style={{ display: "flex", gap: "10px" }}>
                <input
                  type="password"
                  placeholder="Paste your access token here..."
                  style={{
                    flex: 1, padding: "10px 14px", borderRadius: "8px",
                    border: "1px solid #1a1e2e", background: "#07080c",
                    color: "#c8ccd4", fontSize: "13px", fontFamily: "inherit",
                    outline: "none", transition: "border-color 0.2s",
                  }}
                  onFocus={(e) => e.target.style.borderColor = "#2a4a6a"}
                  onBlur={(e) => e.target.style.borderColor = "#1a1e2e"}
                  onChange={(e) => {
                    if (e.target.value.length > 20) {
                      setAccessToken(e.target.value);
                    }
                  }}
                />
                {accessToken && (
                  <button
                    onClick={async () => {
                      setLoading(true);
                      setError(null);
                      try {
                        // Fetch account numbers
                        const acctResp = await fetch(`${CONFIG.SCHWAB_ACCOUNTS_URL}/accountNumbers`, {
                          headers: { Authorization: `Bearer ${accessToken}` },
                        });
                        if (!acctResp.ok) throw new Error(`Account fetch failed: ${acctResp.status}`);
                        const accounts = await acctResp.json();

                        // Fetch positions for each account
                        let allPositions = [];
                        for (const acct of accounts) {
                          const posResp = await fetch(
                            `${CONFIG.SCHWAB_ACCOUNTS_URL}/${acct.hashValue}?fields=positions`,
                            { headers: { Authorization: `Bearer ${accessToken}` } }
                          );
                          if (posResp.ok) {
                            const data = await posResp.json();
                            const positions = data?.securitiesAccount?.positions || [];
                            for (const pos of positions) {
                              if (pos.instrument?.assetType === "OPTION") {
                                allPositions.push({
                                  symbol: pos.instrument.symbol,
                                  quantity: pos.longQuantity - pos.shortQuantity,
                                  averagePrice: pos.averagePrice,
                                  marketValue: pos.marketValue,
                                  dayPnl: pos.currentDayProfitLoss,
                                  totalPnl: pos.longOpenProfitLoss || pos.shortOpenProfitLoss || 0,
                                  currentPrice: pos.instrument?.closePrice || pos.marketValue / ((pos.longQuantity || pos.shortQuantity || 1) * 100),
                                });
                              }
                            }
                          }
                        }

                        setPositions(allPositions);
                        setShowSetup(false);
                        if (allPositions.length === 0) {
                          setError("Connected successfully, but no option positions found in your account(s).");
                        }
                      } catch (err) {
                        setError(err.message);
                      } finally {
                        setLoading(false);
                      }
                    }}
                    style={{
                      padding: "10px 20px", borderRadius: "8px",
                      background: "linear-gradient(135deg, #1a4a3c, #2a6a5c)",
                      border: "1px solid #2a6a5c", color: "#44ffaa",
                      fontSize: "13px", cursor: "pointer", whiteSpace: "nowrap",
                    }}
                  >
                    {loading ? "Fetching..." : "⧫ Fetch Options"}
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div style={{
                marginTop: "16px", padding: "12px 16px", borderRadius: "8px",
                background: "#1a0a0a", border: "1px solid #3a1010", color: "#ff6666",
                fontSize: "12px", lineHeight: "18px",
              }}>
                {error}
              </div>
            )}
          </div>
        )}

        {/* ─── Dashboard (shown after setup) ─── */}
        {(demoMode || (!showSetup && positions.length > 0)) && (
          <>
            {/* Summary Cards */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "12px",
              marginBottom: "24px",
              opacity: animateIn ? 1 : 0,
              transform: animateIn ? "translateY(0)" : "translateY(20px)",
              transition: "all 0.6s cubic-bezier(0.16, 1, 0.3, 1) 0.2s",
            }}>
              {[
                { label: "Total Positions", value: processedOptions.length, sub: `${totalContracts} contracts`, color: "#4a9eff" },
                { label: "Market Value", value: formatCurrency(totalValue), sub: totalValue >= 0 ? "net long" : "net short", color: totalValue >= 0 ? "#44cc88" : "#ff6666" },
                { label: "Day P&L", value: formatCurrency(totalDayPnl), sub: totalDayPnl >= 0 ? "▲ gain" : "▼ loss", color: totalDayPnl >= 0 ? "#44cc88" : "#ff6666" },
                { label: "Expiring ≤7d", value: expiringThisWeek, sub: expiringThisWeek > 0 ? "⚠ action needed" : "all clear", color: expiringThisWeek > 0 ? "#ffcc44" : "#44cc88" },
              ].map((card, i) => (
                <div key={i} style={{
                  background: "#0c0e14",
                  border: "1px solid #1a1e2e",
                  borderRadius: "10px",
                  padding: "18px 20px",
                  transition: "all 0.25s",
                }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = "#2a3a4e";
                    e.currentTarget.style.transform = "translateY(-2px)";
                    e.currentTarget.style.boxShadow = "0 8px 24px rgba(0,0,0,0.3)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = "#1a1e2e";
                    e.currentTarget.style.transform = "translateY(0)";
                    e.currentTarget.style.boxShadow = "none";
                  }}
                >
                  <p style={{ fontSize: "10px", color: "#4a5568", letterSpacing: "1.5px", textTransform: "uppercase", margin: "0 0 8px" }}>{card.label}</p>
                  <p style={{ fontSize: "24px", fontWeight: 700, color: card.color, margin: "0 0 4px", letterSpacing: "-1px" }}>{card.value}</p>
                  <p style={{ fontSize: "11px", color: "#3a4558", margin: 0 }}>{card.sub}</p>
                </div>
              ))}
            </div>

            {/* Controls */}
            <div style={{
              display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap",
              marginBottom: "20px",
              opacity: animateIn ? 1 : 0,
              transform: animateIn ? "translateY(0)" : "translateY(20px)",
              transition: "all 0.6s cubic-bezier(0.16, 1, 0.3, 1) 0.3s",
            }}>
              {/* Search */}
              <div style={{ position: "relative", flex: "1 1 200px", maxWidth: "280px" }}>
                <span style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#3a4558", fontSize: "14px" }}>⌕</span>
                <input
                  ref={tickerRef}
                  type="text"
                  value={searchTicker}
                  onChange={(e) => setSearchTicker(e.target.value)}
                  placeholder="Filter by ticker..."
                  style={{
                    width: "100%", padding: "9px 14px 9px 34px", borderRadius: "8px",
                    border: "1px solid #1a1e2e", background: "#0c0e14",
                    color: "#c8ccd4", fontSize: "13px", fontFamily: "inherit",
                    outline: "none", boxSizing: "border-box",
                    transition: "border-color 0.2s",
                  }}
                  onFocus={(e) => e.target.style.borderColor = "#2a4a6a"}
                  onBlur={(e) => e.target.style.borderColor = "#1a1e2e"}
                />
              </div>

              {/* Type Filter */}
              <div style={{ display: "flex", background: "#0c0e14", borderRadius: "8px", border: "1px solid #1a1e2e", overflow: "hidden" }}>
                {[
                  { key: "all", label: "All" },
                  { key: "calls", label: "Calls" },
                  { key: "puts", label: "Puts" },
                ].map((btn) => (
                  <button
                    key={btn.key}
                    onClick={() => setFilter(btn.key)}
                    style={{
                      padding: "8px 16px", border: "none",
                      background: filter === btn.key ? "#1a2a3e" : "transparent",
                      color: filter === btn.key ? "#4a9eff" : "#4a5568",
                      fontSize: "12px", cursor: "pointer", fontFamily: "inherit",
                      transition: "all 0.2s", letterSpacing: "0.5px",
                    }}
                  >{btn.label}</button>
                ))}
              </div>

              {/* Sort Toggle */}
              <button
                onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
                style={{
                  padding: "8px 14px", borderRadius: "8px",
                  border: "1px solid #1a1e2e", background: "#0c0e14",
                  color: "#4a5568", fontSize: "12px", cursor: "pointer",
                  fontFamily: "inherit", transition: "all 0.2s",
                  display: "flex", alignItems: "center", gap: "6px",
                }}
                onMouseEnter={(e) => e.currentTarget.style.borderColor = "#2a3a4e"}
                onMouseLeave={(e) => e.currentTarget.style.borderColor = "#1a1e2e"}
              >
                <span style={{ fontSize: "14px" }}>{sortDir === "asc" ? "↑" : "↓"}</span>
                {sortDir === "asc" ? "Soonest First" : "Latest First"}
              </button>
            </div>

            {/* ─── Options Table ─── */}
            <div style={{
              background: "#0c0e14",
              border: "1px solid #1a1e2e",
              borderRadius: "12px",
              overflow: "hidden",
              opacity: animateIn ? 1 : 0,
              transform: animateIn ? "translateY(0)" : "translateY(20px)",
              transition: "all 0.6s cubic-bezier(0.16, 1, 0.3, 1) 0.4s",
            }}>
              {/* Table Header */}
              <div style={{
                display: "grid",
                gridTemplateColumns: "100px 1fr 80px 80px 100px 100px 100px 110px",
                padding: "14px 20px",
                borderBottom: "1px solid #12141e",
                fontSize: "10px",
                color: "#3a4558",
                letterSpacing: "1.2px",
                textTransform: "uppercase",
                fontWeight: 600,
              }}>
                <span>Ticker</span>
                <span>Expiration</span>
                <span>Type</span>
                <span>Strike</span>
                <span style={{ textAlign: "right" }}>Qty</span>
                <span style={{ textAlign: "right" }}>Mkt Value</span>
                <span style={{ textAlign: "right" }}>Day P&L</span>
                <span style={{ textAlign: "right" }}>Days Left</span>
              </div>

              {/* Table Rows */}
              {processedOptions.length === 0 ? (
                <div style={{ padding: "48px 20px", textAlign: "center", color: "#3a4558", fontSize: "13px" }}>
                  No options match your filters.
                </div>
              ) : (
                processedOptions.map((opt, i) => {
                  const uc = urgencyColor(opt.days);
                  const isHovered = hoveredRow === i;
                  return (
                    <div
                      key={i}
                      onMouseEnter={() => setHoveredRow(i)}
                      onMouseLeave={() => setHoveredRow(null)}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "100px 1fr 80px 80px 100px 100px 100px 110px",
                        padding: "14px 20px",
                        borderBottom: i < processedOptions.length - 1 ? "1px solid #0f1118" : "none",
                        background: isHovered ? "#0e1018" : "transparent",
                        borderLeft: `3px solid ${isHovered ? uc.border : "transparent"}`,
                        transition: "all 0.15s ease-out",
                        cursor: "default",
                        alignItems: "center",
                      }}
                    >
                      {/* Ticker */}
                      <span style={{ fontSize: "14px", fontWeight: 700, color: "#e0e6ef", letterSpacing: "-0.3px" }}>
                        {opt.ticker}
                      </span>

                      {/* Expiration */}
                      <span style={{ fontSize: "13px", color: uc.text }}>
                        {opt.expString}
                      </span>

                      {/* Type */}
                      <span style={{
                        display: "inline-flex", alignItems: "center", justifyContent: "center",
                        padding: "3px 10px", borderRadius: "4px",
                        background: opt.type === "CALL" ? "#0a1a15" : "#1a0a15",
                        border: `1px solid ${opt.type === "CALL" ? "#1a3a2a" : "#3a1a2a"}`,
                        color: opt.type === "CALL" ? "#44cc88" : "#cc4488",
                        fontSize: "10px", fontWeight: 600, letterSpacing: "1px",
                        width: "fit-content",
                      }}>
                        {opt.type}
                      </span>

                      {/* Strike */}
                      <span style={{ fontSize: "13px", color: "#8899aa" }}>
                        ${opt.strike.toFixed(opt.strike % 1 === 0 ? 0 : 2)}
                      </span>

                      {/* Quantity */}
                      <span style={{
                        textAlign: "right", fontSize: "13px", fontWeight: 600,
                        color: opt.quantity > 0 ? "#44cc88" : opt.quantity < 0 ? "#ff6666" : "#8899aa",
                      }}>
                        {opt.quantity > 0 ? "+" : ""}{opt.quantity}
                      </span>

                      {/* Market Value */}
                      <span style={{ textAlign: "right", fontSize: "13px", color: "#c8ccd4" }}>
                        {formatCurrency(opt.marketValue)}
                      </span>

                      {/* Day P&L */}
                      <span style={{
                        textAlign: "right", fontSize: "13px",
                        color: (opt.dayPnl || 0) >= 0 ? "#44cc88" : "#ff6666",
                      }}>
                        {(opt.dayPnl || 0) >= 0 ? "+" : ""}{formatCurrency(opt.dayPnl)}
                      </span>

                      {/* Days Left Badge */}
                      <div style={{ display: "flex", justifyContent: "flex-end" }}>
                        <span style={{
                          display: "inline-flex", alignItems: "center", justifyContent: "center",
                          padding: "4px 12px", borderRadius: "6px",
                          background: uc.badge,
                          border: `1px solid ${uc.border}`,
                          color: uc.text,
                          fontSize: "12px", fontWeight: 700,
                          minWidth: "60px", textAlign: "center",
                          boxShadow: opt.days <= 3 ? `0 0 12px ${uc.border}44` : "none",
                        }}>
                          {opt.days < 0 ? "EXPIRED" : opt.days === 0 ? "TODAY" : `${opt.days}d`}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div style={{
              marginTop: "24px", padding: "16px 0",
              display: "flex", justifyContent: "space-between", alignItems: "center",
              borderTop: "1px solid #0f1118",
              opacity: animateIn ? 1 : 0,
              transition: "all 0.6s cubic-bezier(0.16, 1, 0.3, 1) 0.5s",
            }}>
              <p style={{ fontSize: "11px", color: "#2a3040", margin: 0 }}>
                {demoMode ? "Displaying sample data · " : ""}Options sorted by expiration date · {processedOptions.length} positions shown
              </p>
              {demoMode && (
                <button
                  onClick={() => { setDemoMode(false); setShowSetup(true); setPositions([]); }}
                  style={{
                    padding: "6px 14px", borderRadius: "6px",
                    border: "1px solid #1a1e2e", background: "transparent",
                    color: "#3a4558", fontSize: "11px", cursor: "pointer",
                    fontFamily: "inherit",
                  }}
                >
                  ← Connect Real Account
                </button>
              )}
            </div>
          </>
        )}

        {/* Empty state when no setup and no data */}
        {!showSetup && !demoMode && positions.length === 0 && !loading && (
          <div style={{
            textAlign: "center", padding: "80px 20px",
            opacity: animateIn ? 1 : 0,
            transition: "all 0.6s",
          }}>
            <p style={{ fontSize: "48px", margin: "0 0 16px", opacity: 0.3 }}>⧫</p>
            <p style={{ fontSize: "15px", color: "#4a5568", margin: "0 0 8px" }}>No option positions found</p>
            <p style={{ fontSize: "12px", color: "#2a3040" }}>Your account may not have any open options, or the token may have expired.</p>
            <button
              onClick={() => setShowSetup(true)}
              style={{
                marginTop: "20px", padding: "10px 20px", borderRadius: "8px",
                border: "1px solid #1a1e2e", background: "#0c0e14",
                color: "#4a5568", fontSize: "13px", cursor: "pointer", fontFamily: "inherit",
              }}
            >
              ← Back to Setup
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
