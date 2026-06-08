import { Router } from "express";
import ZoneEngine, { type Timeframe } from "../services/zone-engine";

const router = Router();

const PAIRS = ["EURUSD", "GBPUSD", "USDJPY", "USDCAD", "USDCHF", "AUDUSD", "NZDUSD"];
const TIMEFRAMES: Timeframe[] = ["M15", "D1"];

const TF_CANDLE_COUNT: Record<string, number> = {
  M15: 500,
  H4:  150,
  D1:  200,
};

const CACHE_TTL_MS = 60_000;

interface ComputedZone {
  id: string;
  symbol: string;
  type: "Supply" | "Demand";
  timeframe: string;
  probability: number;
  priceHigh: number;
  priceLow: number;
  strength: number;
  tests: number;
  ageDays: number;
  poc: number;
  htfConfluence: number;
  reasons: string[];
  zoneType: string;
}

let cachedZones: ComputedZone[] = [];
let cacheComputedAt = 0;

function analyzeOne(symbol: string, timeframe: Timeframe): ComputedZone[] {
  const count   = TF_CANDLE_COUNT[timeframe] ?? 150;
  const candles = ZoneEngine.generateDemoCandles(symbol, count, undefined, timeframe);
  const zones   = ZoneEngine.calculateZones(symbol, candles, timeframe);

  return zones
    .filter(z => !z.mitigated)
    .map(z => {
      const hi  = z.priceHigh ?? z.priceLevel * 1.001;
      const lo  = z.priceLow  ?? z.priceLevel * 0.999;
      return {
        id:           `${symbol}-${timeframe}-${z.id}`,
        symbol,
        type:         (z.side === "bullish" ? "Demand" : "Supply") as "Supply" | "Demand",
        timeframe,
        probability:  z.probability,
        priceHigh:    hi,
        priceLow:     lo,
        strength:     z.strength,
        tests:        0,
        ageDays:      Math.round(((Date.now() - z.startTime) / (1000 * 60 * 60 * 24)) * 10) / 10,
        poc:          Math.round(((hi + lo) / 2) * 100000) / 100000,
        htfConfluence: Math.min(95, z.confluenceScore + 40),
        reasons:      z.reasons,
        zoneType:     z.type,
      };
    });
}

function refreshCache(): void {
  const results: ComputedZone[] = [];
  for (const symbol of PAIRS) {
    for (const tf of TIMEFRAMES) {
      try {
        results.push(...analyzeOne(symbol, tf));
      } catch {
        // пропускаем при ошибке
      }
    }
  }
  cachedZones      = results.sort((a, b) => b.probability - a.probability).slice(0, 40);
  cacheComputedAt  = Date.now();
}

setImmediate(() => {
  refreshCache();
  setInterval(refreshCache, CACHE_TTL_MS);
});

router.get("/", (_req, res) => {
  if (cachedZones.length === 0) {
    try {
      res.json(analyzeOne("EURUSD", "M15").slice(0, 8));
    } catch {
      res.json([]);
    }
    return;
  }
  res.json(cachedZones);
});

export default router;
