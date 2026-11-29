import { mkdir, writeFile } from "node:fs/promises";

const UA = "NEXUS-display GitHub Action (personal; +https://github.com/michaelemington-commits/nexus-display)";
const headers = { Accept: "*/*", "User-Agent": UA };

async function getText(url) {
  const response = await fetch(url, { headers, redirect: "follow" });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(url + " " + response.status);
    error.status = response.status;
    error.body = text.slice(0, 180);
    throw error;
  }
  return text;
}

function decode(raw) {
  let text = String(raw || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: "\"", ldquo: "\"", ndash: "-", mdash: "-", hellip: "..." };
  text = text.replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) { return String.fromCodePoint(parseInt(hex, 16)); });
  text = text.replace(/&#(\d+);/g, function (_, num) { return String.fromCodePoint(parseInt(num, 10)); });
  text = text.replace(/&([a-z]+);/g, function (all, name) { return Object.prototype.hasOwnProperty.call(named, name) ? named[name] : all; });
  text = text.replace(/&([a-z]+);/g, function (all, name) { return Object.prototype.hasOwnProperty.call(named, name) ? named[name] : all; });
  text = text.replace(/<[^>]+>/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

function toIso(value) {
  if (!value) return "";
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : "";
}

function atomLink(chunk) {
  const tags = chunk.match(/<link\b[^>]*>/gi) || [];
  let fallback = "";
  for (const tag of tags) {
    const href = (tag.match(/href="([^"]+)"/i) || [])[1] || "";
    if (!/^https?:/i.test(href)) continue;
    if (/rel="alternate"/i.test(tag)) return href;
    if (!fallback) fallback = href;
  }
  const inner = decode((chunk.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || "");
  return /^https?:/i.test(inner) ? inner : fallback;
}

function trendItems(xml, limit) {
  const chunks = String(xml || "").split(/<item\b/i).slice(1);
  const items = [];
  for (const chunk of chunks) {
    const title = decode((chunk.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
    const traffic = decode((chunk.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/i) || [])[1] || "");
    const newsTitle = decode((chunk.match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/i) || [])[1] || "");
    const newsUrl = ((chunk.match(/<ht:news_item_url>([\s\S]*?)<\/ht:news_item_url>/i) || [])[1] || "").trim();
    const published = toIso(decode((chunk.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1] || ""));
    if (!title) continue;
    items.push({
      title: title.slice(0, 240),
      summary: ((traffic ? traffic + " searches. " : "") + newsTitle).slice(0, 500),
      link: /^https?:/i.test(newsUrl) ? newsUrl : "https://trends.google.com/trending?geo=US",
      published,
      dated: !!published
    });
    if (items.length >= limit) break;
  }
  return items;
}

function rssItems(xml, limit) {
  const chunks = String(xml || "").split(/<item\b|<entry\b/i).slice(1);
  const items = [];
  for (const chunk of chunks) {
    const title = decode((chunk.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
    const summary = decode((chunk.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || chunk.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i) || [])[1] || "");
    const published = toIso(decode((chunk.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || chunk.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i) || chunk.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i) || [])[1] || ""));
    const link = atomLink(chunk);
    if (!title || /google news$/i.test(title)) continue;
    items.push({
      title: title.slice(0, 240),
      summary: summary.slice(0, 500),
      link: link.slice(0, 700),
      published,
      dated: !!published
    });
    if (items.length >= limit) break;
  }
  return items;
}

function hash(text) {
  let value = 0;
  const s = String(text || "");
  for (let i = 0; i < s.length; i++) value = (value * 33 + s.charCodeAt(i)) >>> 0;
  return value.toString(36);
}

const items = [];
const notes = [];

function addNote(source, status, detail) {
  notes.push({ source, status, detail });
  console.log(status.toUpperCase(), source, "-", detail);
}

function addItems(rows, meta) {
  rows.forEach(function (row, index) {
    if (!row || !row.title) return;
    items.push({
      id: meta.group + "-" + hash(row.title + (row.link || index)),
      source: meta.source,
      short: meta.short,
      section: meta.section,
      group: meta.group,
      title: row.title,
      summary: row.summary || "",
      link: row.link || "",
      published: row.published || "",
      dated: !!row.dated,
      live: false
    });
  });
}

async function loadRss(meta, url, limit) {
  try {
    const xml = await getText(url);
    const rows = meta.group === "trends" ? trendItems(xml, limit) : rssItems(xml, limit);
    if (!rows.length) throw new Error("no items");
    addItems(rows, meta);
    addNote(meta.source, "cached", meta.note + " " + rows.length + " items.");
  } catch (error) {
    addNote(meta.source, "unavailable", meta.note + " " + error.message);
  }
}

function parse910(html) {
  const found = [];
  const seen = new Set();
  const re = /<a href="(\/20\d\d\/\d\d\/\d\d\/[^"]+)"[^>]*>([^<]{20,180})<\/a>/g;
  let match;
  while ((match = re.exec(html))) {
    const path = match[1];
    const title = decode(match[2]);
    if (seen.has(path) || title.length < 20) continue;
    seen.add(path);
    found.push({
      title,
      link: "https://www.9and10news.com" + path,
      summary: "",
      published: "",
      dated: false
    });
    if (found.length >= 6) break;
  }
  return found;
}

function publisher(title) {
  const parts = String(title || "").split(" - ");
  if (parts.length < 2) return { title: title, outlet: "" };
  return { title: parts.slice(0, -1).join(" - ").trim(), outlet: parts[parts.length - 1].trim() };
}

async function loadGoogle(meta, url, limit, accept) {
  try {
    const xml = await getText(url);
    const rows = rssItems(xml, 20).map(function (row) {
      const split = publisher(row.title);
      return Object.assign({}, row, { title: split.title || row.title, outlet: split.outlet });
    }).filter(function (row) {
      return !accept || accept(row);
    }).slice(0, limit);
    if (!rows.length) throw new Error("no matching items");
    addItems(rows, meta);
    addNote(meta.source, "cached", meta.note + " " + rows.length + " items.");
  } catch (error) {
    addNote(meta.source, "unavailable", meta.note + " " + error.message);
  }
}

async function loadReddit(sub, short) {
  const before = Math.floor(Date.now() / 1000) - 6 * 3600;
  const after = before - 24 * 3600;
  const url = "https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=" + sub +
    "&limit=80&sort=desc&after=" + after + "&before=" + before;
  try {
    const data = JSON.parse(await getText(url));
    const rows = (data.data || []).filter(function (row) {
      return row && row.title && row.selftext !== "[removed]" && row.removed_by_category == null;
    }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 4).map(function (row) {
      const published = row.created_utc ? new Date(row.created_utc * 1000).toISOString() : "";
      return {
        title: String(row.title).slice(0, 240),
        summary: String(row.selftext || "").replace(/\s+/g, " ").trim().slice(0, 500),
        link: row.permalink ? "https://www.reddit.com" + row.permalink : (row.url || ""),
        published,
        dated: !!published
      };
    });
    if (!rows.length) throw new Error("no posts");
    addItems(rows, {
      source: "r/" + sub + " via Arctic Shift",
      short: short,
      section: "social",
      group: "reddit-" + sub,
      note: ""
    });
    addNote("r/" + sub, "cached", "Reddit's own JSON is blocked from this network. Arctic Shift returned " + rows.length + " higher-score posts from the previous day, not Reddit's official Top list.");
  } catch (error) {
    addNote("r/" + sub, "unavailable", "Reddit JSON is blocked here, and the Arctic Shift fallback failed. " + error.message);
  }
}

async function loadBluesky() {
  const feed = "at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot";
  const url = "https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?limit=6&feed=" + encodeURIComponent(feed);
  try {
    const data = JSON.parse(await getText(url));
    const rows = (data.feed || []).map(function (entry) {
      const post = entry && entry.post;
      const record = post && post.record;
      if (!post || !record || !record.text) return null;
      const author = post.author || {};
      const id = String(post.uri || "").split("/").pop();
      return {
        title: String(record.text).replace(/\s+/g, " ").trim().slice(0, 240),
        summary: (author.displayName || author.handle || "Bluesky") + (author.handle ? " @" + author.handle : ""),
        link: author.handle && id ? "https://bsky.app/profile/" + author.handle + "/post/" + id : "https://bsky.app",
        published: toIso(record.createdAt),
        dated: !!record.createdAt
      };
    }).filter(Boolean);
    if (!rows.length) throw new Error("no posts");
    addItems(rows, { source: "Bluesky What's Hot", short: "Bluesky", section: "social", group: "bluesky" });
    addNote("Bluesky", "cached", "Public What's Hot feed, no login. The page also refreshes this live because the API allows browser reads.");
  } catch (error) {
    addNote("Bluesky", "unavailable", "Public What's Hot feed failed. " + error.message);
  }
}

function num(value) {
  const n = Number(String(value || "").replace(/[^0-9.+-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

async function loadQuotes() {
  const fetchedAt = new Date().toISOString();
  const quotes = { fetchedAt, stocks: null, crypto: null };
  try {
    const data = JSON.parse(await getText("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=SPY%7CDIA%7CQQQ%7CTSLA&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1"));
    const rows = (((data || {}).FormattedQuoteResult || {}).FormattedQuote || []).map(function (row) {
      const price = num(row.last);
      const changePct = num(row.change_pct);
      if (!row.symbol || price == null || changePct == null) return null;
      return { symbol: row.symbol, price, changePct };
    }).filter(Boolean);
    const order = ["SPY", "DIA", "QQQ", "TSLA"];
    rows.sort(function (a, b) { return order.indexOf(a.symbol) - order.indexOf(b.symbol); });
    if (rows.length < 4) throw new Error("only " + rows.length + " symbols");
    const asOf = String((data.FormattedQuoteResult.FormattedQuote[0] || {}).last_timedate || "");
    quotes.stocks = {
      source: "CNBC public quote",
      delayed: true,
      asOf,
      items: rows
    };
    addNote("Stocks", "cached", "CNBC public quote, delayed. Stooq now answers with a bot check, and Yahoo's quote API returned 401. As of " + asOf + ".");
  } catch (error) {
    try {
      const symbols = ["SPY", "DIA", "QQQ", "TSLA"];
      const items = [];
      for (const symbol of symbols) {
        const data = JSON.parse(await getText("https://query1.finance.yahoo.com/v8/finance/chart/" + symbol + "?range=5d&interval=1d"));
        const meta = data.chart.result[0].meta;
        const price = num(meta.regularMarketPrice);
        const changePct = num(meta.regularMarketChangePercent);
        if (price == null || changePct == null) throw new Error(symbol + " missing price");
        items.push({ symbol, price, changePct });
      }
      quotes.stocks = {
        source: "Yahoo Finance chart",
        delayed: true,
        asOf: fetchedAt,
        items
      };
      addNote("Stocks", "cached", "CNBC failed (" + error.message + "). Fell back to the Yahoo chart endpoint, which has no browser CORS. Delayed.");
    } catch (fallback) {
      addNote("Stocks", "unavailable", error.message + " Yahoo fallback: " + fallback.message);
    }
  }
  try {
    const data = JSON.parse(await getText("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true"));
    const items = [
      { symbol: "BTC", price: num(data.bitcoin && data.bitcoin.usd), changePct: num(data.bitcoin && data.bitcoin.usd_24h_change) },
      { symbol: "ETH", price: num(data.ethereum && data.ethereum.usd), changePct: num(data.ethereum && data.ethereum.usd_24h_change) }
    ].filter(function (row) { return row.price != null && row.changePct != null; });
    if (items.length < 2) throw new Error("incomplete crypto");
    quotes.crypto = { source: "CoinGecko", delayed: false, window: "24h", items };
    addNote("Crypto", "cached", "CoinGecko public price. The page also reads this live. Change is 24 hours, not the stock-session change.");
  } catch (error) {
    addNote("Crypto", "unavailable", error.message);
  }
  return quotes;
}

const quotes = await loadQuotes();

await loadRss({
  source: "BBC World", short: "BBC", section: "world", group: "bbc-world",
  note: "BBC world RSS has no browser CORS."
}, "https://feeds.bbci.co.uk/news/world/rss.xml", 5);
await loadRss({
  source: "BBC News", short: "BBC News", section: "national", group: "bbc-news",
  note: "BBC front-page RSS has no browser CORS. Used as the national wire because AP's own RSS is behind a bot check."
}, "https://feeds.bbci.co.uk/news/rss.xml", 4);
await loadRss({
  source: "NPR", short: "NPR", section: "national", group: "npr",
  note: "NPR news RSS has no browser CORS."
}, "https://feeds.npr.org/1001/rss.xml", 4);
await loadRss({
  source: "BBC Tech", short: "Tech", section: "tech", group: "bbc-tech",
  note: "BBC technology RSS has no browser CORS."
}, "https://feeds.bbci.co.uk/news/technology/rss.xml", 4);
await loadRss({
  source: "The Verge", short: "Verge", section: "tech", group: "verge",
  note: "Verge Atom feed has no browser CORS."
}, "https://www.theverge.com/rss/index.xml", 4);
await loadRss({
  source: "MLive", short: "MLive", section: "local", group: "mlive",
  note: "MLive RSS has no browser CORS."
}, "https://www.mlive.com/arc/outboundfeeds/rss/?outputType=xml", 5);
await loadRss({
  source: "The Ticker", short: "Ticker", section: "local", group: "ticker",
  note: "Traverse City Ticker RSS has no browser CORS."
}, "https://www.traverseticker.com/news/rss/", 5);

try {
  const html = await getText("https://www.9and10news.com/");
  const rows = parse910(html);
  if (!rows.length) throw new Error("no story links on the homepage");
  addItems(rows, { source: "9&10 News", short: "9&10", section: "local", group: "910" });
  addNote("9&10 News", "cached", "The station does not publish an RSS feed. Headlines were read from the public homepage. No story timestamps were on those links.");
} catch (error) {
  addNote("9&10 News", "unavailable", error.message);
}

try {
  const xml = await getText("https://www.record-eagle.com/search/?f=rss&t=article&l=8&s=start_time&sd=desc");
  const rows = rssItems(xml, 4);
  if (!rows.length) throw new Error("no items");
  addItems(rows, { source: "Record-Eagle", short: "Eagle", section: "local", group: "eagle" });
  addNote("Record-Eagle", "cached", "Traverse City Record-Eagle RSS. " + rows.length + " items.");
} catch (error) {
  addNote("Record-Eagle", "unavailable", "Record-Eagle RSS did not load. " + error.message);
}

await loadGoogle({
  source: "Up North Live via Google News", short: "Up North", section: "local", group: "upnorth",
  note: "upnorthlive.com does not expose an RSS feed."
}, "https://news.google.com/rss/search?q=%22Up%20North%20Live%22%20OR%20WPBN%20when:3d&hl=en-US&gl=US&ceid=US:en", 4, function (row) {
  return /^(WPBN|Up North Live|9and10News\.com|9&10 News)$/i.test(row.outlet);
});
await loadGoogle({
  source: "AP via Google News", short: "AP", section: "national", group: "ap",
  note: "AP's own RSS is behind a bot check."
}, "https://news.google.com/rss/search?q=%22Associated%20Press%22%20when:1d&hl=en-US&gl=US&ceid=US:en", 4, function (row) {
  return /AP News|Associated Press/i.test(row.outlet);
});
await loadGoogle({
  source: "Reuters via Google News", short: "Reuters", section: "world", group: "reuters",
  note: "Reuters does not offer a public RSS feed to this fetcher."
}, "https://news.google.com/rss/search?q=site:reuters.com%20when:2d&hl=en-US&gl=US&ceid=US:en", 4);
await loadRss({
  source: "Google Trends", short: "Trends", section: "trends", group: "trends",
  note: "Google Trends daily RSS has no browser CORS."
}, "https://trends.google.com/trending/rss?geo=US", 6);

await loadReddit("news", "r/news");
await loadReddit("michigan", "r/mich");
await loadReddit("technology", "r/tech");
await loadBluesky();

const seen = new Set();
const unique = items.filter(function (item) {
  const key = item.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (key.length < 8 || seen.has(key)) return false;
  seen.add(key);
  return true;
});

if (unique.length < 8) throw new Error("only " + unique.length + " briefing items");
if (!quotes.stocks) throw new Error("no stock quotes");

await mkdir("data", { recursive: true });
const fetchedAt = new Date().toISOString();
await writeFile("data/briefing.json", JSON.stringify({ fetchedAt, notes, items: unique }));
await writeFile("data/quotes.json", JSON.stringify(quotes));
console.log("items", unique.length, "stocks", quotes.stocks && quotes.stocks.items.length, "crypto", quotes.crypto && quotes.crypto.items.length, "at", fetchedAt);
