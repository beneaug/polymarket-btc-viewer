let cache = { data: null, time: 0 };

export default async function handler(req, res) {
  const now = Date.now();
  if (cache.data && now - cache.time < 5_000) {
    return res.json(cache.data);
  }

  try {
    const currentSlot = Math.floor(Date.now() / 1000 / 300) * 300;
    const slug = `btc-updown-5m-${currentSlot}`;

    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(
      `https://gamma-api.polymarket.com/markets?slug=${slug}`,
      { signal: controller.signal }
    );
    clearTimeout(id);

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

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

    cache.data = result;
    cache.time = now;
    res.json(result);
  } catch (err) {
    if (cache.data) return res.json(cache.data);
    res.status(502).json({ error: 'Failed to fetch live market', message: err.message });
  }
}
