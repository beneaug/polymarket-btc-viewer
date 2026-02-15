let cache = { data: null, time: 0 };

function parseEvent(event) {
  const market = event.markets?.[0];
  if (!market) return null;

  const prices = JSON.parse(market.outcomePrices || '["0.5","0.5"]');
  const upPrice = parseFloat(prices[0]);

  const slugMatch = market.slug?.match(/btc-updown-5m-(\d+)/);
  const timestamp = slugMatch ? parseInt(slugMatch[1]) : null;

  return {
    slug: market.slug,
    timestamp,
    result: market.closed ? (upPrice > 0.5 ? 'up' : 'down') : 'unknown',
    closed: market.closed,
    upPrice,
    downPrice: parseFloat(prices[1]),
    volume: parseFloat(market.volume || '0'),
    volumeNum: parseFloat(market.volumeNum || '0'),
    endDate: market.endDate || event.endDate,
    url: `https://polymarket.com/event/${event.slug}`,
  };
}

export default async function handler(req, res) {
  const now = Date.now();
  if (cache.data && now - cache.time < 60_000) {
    return res.json(cache.data);
  }

  try {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(
      'https://gamma-api.polymarket.com/events?series_id=10684&closed=true&limit=144&order=endDate&ascending=false',
      { signal: controller.signal }
    );
    clearTimeout(id);

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    const results = (Array.isArray(data) ? data : [])
      .map(parseEvent)
      .filter(Boolean)
      .sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    cache.data = results;
    cache.time = now;
    res.json(results);
  } catch (err) {
    if (cache.data) return res.json(cache.data);
    res.status(502).json({ error: 'Failed to fetch history', message: err.message });
  }
}
