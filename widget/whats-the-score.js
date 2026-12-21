// What's the Score? — iPhone widget for the Scriptable app (free, App Store).
// Shows the ranking and the latest games from the shared database; tap opens the app.
// Sizes: small, medium, large, and Lock Screen (rectangular, inline, circular).
// Widget "Parameter" (long-press the widget › Edit Widget): your hub's widget key, from the app's
// menu › Hub › iPhone widget › Get key. The key only lets the widget read that hub's ranking and games.
// Install steps: https://pingpong-nine-rho.vercel.app/widget/

const APP = "https://pingpong-nine-rho.vercel.app/";
const RPC = "https://rckddekokaoxlxksnxus.supabase.co/rest/v1/rpc/widget_board";
const KEY = "sb_publishable_WN666Ct3cvnS2ik2VjtFBg_ftEhgHgd"; // publishable key, meant to be public
const WKEY = ((args.widgetParameter || "") + "").trim();

const HEX = { red: "#d7261e", black: "#1b1e24", blue: "#1f5fd1", green: "#12804a",
  purple: "#7a3fd6", orange: "#c2410c", aqua: "#0d7a78", teal: "#0d7a78" };
const GOLD = new Color("#fbbf24"), BG = new Color("#0b0c0f"), CARD = new Color("#1a1c21"),
  INK = Color.white(), MUTED = new Color("#9aa3af");

/* ---------- Data (with a saved copy for when there's no network) ---------- */
const fm = FileManager.local();
/* The saved copy is named after a hash of the key, never the key itself. */
function tag(s) { let h = 5381; for (const c of s) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h.toString(36); }
const cacheFile = fm.joinPath(fm.cacheDirectory(), "wts-" + tag(WKEY) + ".json");
async function load() {
  if (!WKEY) return { nokey: true };
  try {
    const r = new Request(RPC);
    r.method = "POST";
    r.headers = { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" };
    r.body = JSON.stringify({ k: WKEY });
    r.timeoutInterval = 10;
    const b = await r.loadJSON();
    if (b === null) return { badkey: true };
    if (!b || !Array.isArray(b.players) || !Array.isArray(b.games)) throw new Error("bad answer");
    const d = { hub: String(b.hub || ""), players: b.players, games: b.games, at: Date.now() };
    fm.writeString(cacheFile, JSON.stringify(d));
    return d;
  } catch (e) {
    if (fm.fileExists(cacheFile)) { const d = JSON.parse(fm.readString(cacheFile)); d.stale = true; return d; }
    return null;
  }
}

/* Same ranking as the app: lifetime wins, then win rate. Colors: the player's own, else by rank. */
function build(d) {
  const P = {};
  d.players.forEach(p => P[p.id] = { id: p.id, name: String(p.name || "?"), wins: +p.wins || 0, color: HEX[p.color] ? p.color : "", w: 0, l: 0 });
  d.games.forEach(g => {
    const win = g.a > g.b ? g.p1 : g.p2, lose = g.a > g.b ? g.p2 : g.p1;
    if (P[win]) P[win].w++; if (P[lose]) P[lose].l++;
  });
  const rank = Object.values(P).map(p => Object.assign(p, { rate: p.w + p.l ? p.w / (p.w + p.l) : 0 }))
    .sort((x, y) => y.wins - x.wins || y.rate - x.rate || x.name.localeCompare(y.name));
  const col = (id, fb) => HEX[(P[id] && P[id].color) || fb];
  const games = d.games.map(g => {
    const c1 = col(g.p1, "red"); let c2 = col(g.p2, "black");
    if (c2 === c1) c2 = c1 === HEX.black ? HEX.red : HEX.black; // same rule as the court
    return { n1: (P[g.p1] && P[g.p1].name) || g.n1 || "?", n2: (P[g.p2] && P[g.p2].name) || g.n2 || "?", a: +g.a || 0, b: +g.b || 0, t: +g.t || 0, c1, c2 };
  });
  return { rank, games };
}

/* ---------- Drawing helpers ---------- */
function txt(st, s, size, weight, color, opts) {
  const t = st.addText(String(s));
  t.font = weight === "heavy" ? Font.heavySystemFont(size) : weight === "bold" ? Font.boldSystemFont(size)
    : weight === "semi" ? Font.semiboldSystemFont(size) : Font.mediumSystemFont(size);
  t.textColor = color || INK;
  t.lineLimit = 1;
  t.minimumScaleFactor = (opts && opts.shrink) || 0.6;
  return t;
}
function row(parent) { const s = parent.addStack(); s.layoutHorizontally(); s.centerAlignContent(); return s; }
function kicker(st, s) { const t = txt(st, s.toUpperCase(), 10, "heavy", GOLD); return t; }
function dot(st, hex, d) {
  const s = st.addStack(); s.size = new Size(d, d); s.cornerRadius = d / 2;
  s.backgroundColor = new Color(hex || HEX.black);
  if (hex === HEX.black) { s.borderWidth = 1; s.borderColor = new Color("#3a3f4a"); }
  return s;
}
function ago(t) {
  if (!t) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "now"; if (m < 60) return m + "m ago";
  const h = Math.round(m / 60); if (h < 24) return h + "h ago";
  const d = Math.round(h / 24); return d === 1 ? "yesterday" : d + "d ago";
}
function rankRow(parent, p, i, big) {
  const r = row(parent); r.spacing = 7;
  const n = txt(r, String(i + 1), big ? 15 : 13, "heavy", i === 0 ? GOLD : MUTED); n.minimumScaleFactor = 1;
  dot(r, HEX[p.color] || (i % 2 ? HEX.black : HEX.red), big ? 12 : 10);
  txt(r, p.name, big ? 16 : 14, "bold", INK);
  r.addSpacer();
  txt(r, p.wins + (big ? " wins" : "W"), big ? 14 : 12, "semi", i === 0 ? GOLD : MUTED, { shrink: 1 });
}
/* One game: two colored score chips, the winner's bold. */
function gameRow(parent, g, h) {
  const r = row(parent); r.spacing = 6;
  const side = (name, score, hex, won, right) => {
    const s = r.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = 5;
    if (right) { chip(s, score, hex, won); txt(s, name, 13, won ? "bold" : "medium", won ? INK : MUTED); }
    else { txt(s, name, 13, won ? "bold" : "medium", won ? INK : MUTED); chip(s, score, hex, won); }
  };
  const chip = (s, v, hex, won) => {
    const c = s.addStack(); c.size = new Size(h + 6, h); c.cornerRadius = 6; c.backgroundColor = new Color(hex);
    c.centerAlignContent(); c.addSpacer();
    const t = txt(c, String(v), h * 0.62, "heavy", INK, { shrink: 0.5 }); c.addSpacer();
    if (!won) t.textOpacity = 0.75;
  };
  side(g.n1, g.a, g.c1, g.a > g.b, false);
  txt(r, "–", 12, "bold", MUTED);
  side(g.n2, g.b, g.c2, g.b > g.a, true);
  r.addSpacer();
  txt(r, ago(g.t), 11, "medium", MUTED, { shrink: 1 });
}
function header(w, right) {
  const h = row(w); kicker(h, "What’s the Score?"); h.addSpacer();
  if (right) txt(h, right, 10, "semi", MUTED, { shrink: 1 });
}

/* ---------- Sizes ---------- */
function small(w, D) {
  header(w);
  w.addSpacer(6);
  const L = D.rank[0];
  if (L) {
    const r = row(w); r.spacing = 6;
    txt(r, "👑", 14, "bold"); dot(r, HEX[L.color] || HEX.red, 10);
    w.addSpacer(2);
    txt(w, L.name, 24, "heavy", INK, { shrink: 0.5 });
    txt(w, L.wins + " wins · " + Math.round(L.rate * 100) + "%", 12, "semi", GOLD);
  }
  w.addSpacer();
  const g = D.games[0];
  if (g) {
    txt(w, "LAST GAME · " + ago(g.t).toUpperCase(), 9, "heavy", MUTED);
    w.addSpacer(3);
    const r = row(w); r.spacing = 4;
    const s = (n, v, hex, won) => {
      const c = r.addStack(); c.size = new Size(26, 22); c.cornerRadius = 5; c.backgroundColor = new Color(hex);
      c.centerAlignContent(); c.addSpacer(); const t = txt(c, v, 14, "heavy"); if (!won) t.textOpacity = 0.75; c.addSpacer();
    };
    s(g.n1, g.a, g.c1, g.a > g.b); s(g.n2, g.b, g.c2, g.b > g.a);
    r.addSpacer(4);
    const win = g.a > g.b ? g.n1 : g.n2;
    txt(r, win + " won", 12, "bold", INK);
  }
}
function medium(w, D) {
  header(w, D.stale ? "offline" : "");
  w.addSpacer(8);
  const body = row(w); body.topAlignContent(); body.spacing = 14;
  const left = body.addStack(); left.layoutVertically(); left.spacing = 5;
  txt(left, "RANKING", 9, "heavy", MUTED);
  D.rank.slice(0, 3).forEach((p, i) => rankRow(left, p, i, false));
  const right = body.addStack(); right.layoutVertically(); right.spacing = 6;
  txt(right, "LAST GAMES", 9, "heavy", MUTED);
  /* "Or 11–9 Ben": the winner first, in bold, with their color. */
  D.games.slice(0, 3).forEach(g => {
    const r = row(right); r.spacing = 4;
    const won = g.a > g.b, wn = won ? g.n1 : g.n2, ln = won ? g.n2 : g.n1;
    dot(r, won ? g.c1 : g.c2, 8);
    txt(r, wn, 12, "bold", INK);
    txt(r, Math.max(g.a, g.b) + "–" + Math.min(g.a, g.b), 12, "heavy", GOLD, { shrink: 1 });
    txt(r, ln, 12, "medium", MUTED);
  });
  w.addSpacer();
}
function large(w, D) {
  header(w, D.stale ? "offline" : "");
  w.addSpacer(10);
  txt(w, "RANKING", 10, "heavy", MUTED);
  w.addSpacer(6);
  const box = w.addStack(); box.layoutVertically(); box.spacing = 8;
  box.backgroundColor = CARD; box.cornerRadius = 14; box.setPadding(10, 12, 10, 12);
  D.rank.slice(0, 5).forEach((p, i) => rankRow(box, p, i, true));
  w.addSpacer(12);
  txt(w, "LATEST GAMES", 10, "heavy", MUTED);
  w.addSpacer(6);
  const gs = w.addStack(); gs.layoutVertically(); gs.spacing = 7;
  D.games.slice(0, 5).forEach(g => gameRow(gs, g, 20));
  w.addSpacer();
}
function lockRect(w, D) {
  const L = D.rank[0], g = D.games[0];
  txt(w, "WHAT’S THE SCORE?", 11, "heavy");
  if (L) txt(w, "👑 " + L.name + " · " + L.wins + " wins", 13, "semi");
  if (g) txt(w, "Last: " + g.n1 + " " + g.a + "–" + g.b + " " + g.n2, 13, "medium");
}

/* ---------- Main ---------- */
const w = new ListWidget();
w.url = APP;
w.backgroundColor = BG;
w.setPadding(14, 14, 14, 14);
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
const fam = config.widgetFamily || "medium";
const raw = await load();
if (!raw || raw.nokey || raw.badkey) {
  header(w); w.addSpacer();
  if (!raw) { txt(w, "Can’t reach the database", 14, "bold"); txt(w, "Check the connection", 12, "medium", MUTED); }
  else {
    txt(w, raw.nokey ? "Add your widget key" : "This widget key was replaced", 14, "bold");
    txt(w, "App menu › Hub › iPhone widget › Get key, then paste it as this widget’s Parameter", 11, "medium", MUTED);
  }
} else {
  const D = build(raw); D.stale = !!raw.stale;
  if (!D.rank.length) { header(w); w.addSpacer(); txt(w, "No players yet in “" + raw.hub + "”", 13, "bold"); }
  else if (fam === "small") small(w, D);
  else if (fam === "large" || fam === "extraLarge") large(w, D);
  else if (fam === "accessoryRectangular") { w.backgroundColor = Color.clear(); w.setPadding(0, 0, 0, 0); lockRect(w, D); }
  else if (fam === "accessoryInline") { w.setPadding(0, 0, 0, 0); const L = D.rank[0]; txt(w, "👑 " + L.name + " · " + L.wins + " wins", 12, "semi"); }
  else if (fam === "accessoryCircular") {
    w.backgroundColor = Color.clear(); w.setPadding(0, 0, 0, 0);
    const L = D.rank[0]; w.addSpacer(); const t = txt(w, "👑", 12, "bold"); t.centerAlignText();
    const n = txt(w, L.name.slice(0, 6), 12, "heavy"); n.centerAlignText();
    const c = txt(w, String(L.wins), 14, "heavy"); c.centerAlignText(); w.addSpacer();
  }
  else medium(w, D);
}
if (config.runsInWidget) Script.setWidget(w);
else if (fam === "small") await w.presentSmall();
else if (fam === "large") await w.presentLarge();
else await w.presentMedium();
Script.complete();
