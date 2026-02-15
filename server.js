const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3456;

// In-memory cache
const cache = { history: null, historyTime: 0, live: null, liveTime: 0 };

async function fetchWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(id);
  }
}

function parseEvent(event) {
  const market = event.markets?.[0];
  if (!market) return null;

  const prices = JSON.parse(market.outcomePrices || '["0.5","0.5"]');
  const upPrice = parseFloat(prices[0]);
  const downPrice = parseFloat(prices[1]);

  let result = 'unknown';
  if (market.closed) {
    result = upPrice > 0.5 ? 'up' : 'down';
  }

  // Extract timestamp from slug: btc-updown-5m-{timestamp}
  const slugMatch = market.slug?.match(/btc-updown-5m-(\d+)/);
  const timestamp = slugMatch ? parseInt(slugMatch[1]) : null;

  return {
    slug: market.slug,
    timestamp,
    result,
    closed: market.closed,
    upPrice,
    downPrice,
    volume: parseFloat(market.volume || '0'),
    volumeNum: parseFloat(market.volumeNum || '0'),
    endDate: market.endDate || event.endDate,
    url: `https://polymarket.com/event/${event.slug}`,
  };
}

// GET /api/history — past 12h of resolved markets
app.get('/api/history', async (req, res) => {
  const now = Date.now();
  if (cache.history && now - cache.historyTime < 60_000) {
    return res.json(cache.history);
  }

  try {
    const url = 'https://gamma-api.polymarket.com/events?series_id=10684&closed=true&limit=144&order=endDate&ascending=false';
    const data = await fetchWithTimeout(url);

    const results = (Array.isArray(data) ? data : [])
      .map(parseEvent)
      .filter(Boolean)
      .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    cache.history = results;
    cache.historyTime = now;
    res.json(results);
  } catch (err) {
    console.error('History fetch error:', err.message);
    if (cache.history) return res.json(cache.history);
    res.status(502).json({ error: 'Failed to fetch history', message: err.message });
  }
});

// GET /api/live — current active market
app.get('/api/live', async (req, res) => {
  const now = Date.now();
  if (cache.live && now - cache.liveTime < 5_000) {
    return res.json(cache.live);
  }

  try {
    const currentSlot = Math.floor(Date.now() / 1000 / 300) * 300;
    const slug = `btc-updown-5m-${currentSlot}`;
    const url = `https://gamma-api.polymarket.com/markets?slug=${slug}`;
    const data = await fetchWithTimeout(url);

    const market = Array.isArray(data) ? data[0] : data;
    if (!market) {
      return res.json({ slug, timestamp: currentSlot, error: 'Market not found' });
    }

    const prices = JSON.parse(market.outcomePrices || '["0.5","0.5"]');
    const result = {
      slug: market.slug,
      timestamp: currentSlot,
      nextSlot: currentSlot + 300,
      upPrice: parseFloat(prices[0]),
      downPrice: parseFloat(prices[1]),
      volume: parseFloat(market.volume || '0'),
      volumeNum: parseFloat(market.volumeNum || '0'),
      closed: market.closed,
      url: `https://polymarket.com/event/${market.slug}`,
    };

    cache.live = result;
    cache.liveTime = now;
    res.json(result);
  } catch (err) {
    console.error('Live fetch error:', err.message);
    if (cache.live) return res.json(cache.live);
    res.status(502).json({ error: 'Failed to fetch live market', message: err.message });
  }
});

// Static files
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`Polymarket BTC Viewer running at http://localhost:${PORT}`);
});
