import { describe, it, expect } from "vitest";
import ZoneEngine from "../services/zone-engine.js";
import type { Candle } from "../services/zone-engine.js";

// ─── helpers ────────────────────────────────────────────────────────────────

function makeCandles(count = 120, basePrice = 1.1000): Candle[] {
  return ZoneEngine.generateDemoCandles("EURUSD", count, basePrice, "H4");
}

// ─── generateDemoCandles ────────────────────────────────────────────────────

describe("generateDemoCandles", () => {
  it("returns the requested number of candles", () => {
    const c = makeCandles(100);
    expect(c).toHaveLength(100);
  });

  it("candles are sorted ascending by timestamp", () => {
    const c = makeCandles(80);
    for (let i = 1; i < c.length; i++) {
      expect(c[i]!.timestamp).toBeGreaterThan(c[i - 1]!.timestamp);
    }
  });

  it("each candle has valid OHLCV structure", () => {
    for (const c of makeCandles(50)) {
      expect(c.high).toBeGreaterThanOrEqual(c.open);
      expect(c.high).toBeGreaterThanOrEqual(c.close);
      expect(c.low).toBeLessThanOrEqual(c.open);
      expect(c.low).toBeLessThanOrEqual(c.close);
      expect(c.high).toBeGreaterThanOrEqual(c.low);
    }
  });
});

// ─── calculateZones ─────────────────────────────────────────────────────────

describe("calculateZones", () => {
  it("throws when fewer than 80 candles supplied", () => {
    const candles = makeCandles(40);
    expect(() => ZoneEngine.calculateZones("EURUSD", candles)).toThrow();
  });

  it("returns an array for valid input", () => {
    const candles = makeCandles(150);
    const zones   = ZoneEngine.calculateZones("EURUSD", candles);
    expect(Array.isArray(zones)).toBe(true);
  });

  it("all returned zones are non-mitigated and have confluenceScore ≥ 38", () => {
    const candles = makeCandles(150);
    const zones   = ZoneEngine.calculateZones("EURUSD", candles);
    for (const z of zones) {
      expect(z.mitigated).toBe(false);
      expect(z.confluenceScore).toBeGreaterThanOrEqual(38);
    }
  });

  it("returns at most 25 zones", () => {
    const candles = makeCandles(150);
    expect(ZoneEngine.calculateZones("EURUSD", candles).length).toBeLessThanOrEqual(25);
  });

  it("every zone has required fields", () => {
    const candles = makeCandles(120);
    for (const z of ZoneEngine.calculateZones("EURUSD", candles)) {
      expect(typeof z.id).toBe("string");
      expect(["bullish", "bearish"]).toContain(z.side);
      expect(["supply","demand","orderblock","fvg","breaker","liquidity","bos","choch"]).toContain(z.type);
      expect(z.strength).toBeGreaterThanOrEqual(0);
      expect(z.probability).toBeGreaterThanOrEqual(0);
      expect(z.reasons.length).toBeGreaterThan(0);
    }
  });

  it("zones are sorted descending by confluenceScore", () => {
    const candles = makeCandles(150);
    const zones   = ZoneEngine.calculateZones("EURUSD", candles);
    for (let i = 1; i < zones.length; i++) {
      expect(zones[i]!.confluenceScore).toBeLessThanOrEqual(zones[i - 1]!.confluenceScore);
    }
  });

  it("returns cached result for same last-candle timestamp", () => {
    const candles = makeCandles(150);
    const first   = ZoneEngine.calculateZones("EURUSD", candles);
    const second  = ZoneEngine.calculateZones("EURUSD", candles);
    expect(first).toBe(second); // same array reference from cache
  });
});

// ─── calculateVolumeProfile ─────────────────────────────────────────────────

describe("calculateVolumeProfile", () => {
  it("poc is within the price range", () => {
    const candles = makeCandles(100);
    const vp      = ZoneEngine.calculateVolumeProfile(candles);
    const lo      = Math.min(...candles.map(c => c.low));
    const hi      = Math.max(...candles.map(c => c.high));
    expect(vp.poc).toBeGreaterThanOrEqual(lo);
    expect(vp.poc).toBeLessThanOrEqual(hi);
  });

  it("vah is above val", () => {
    const vp = ZoneEngine.calculateVolumeProfile(makeCandles(100));
    expect(vp.vah).toBeGreaterThan(vp.val);
  });

  it("returns an array for highVolumeNodes", () => {
    const vp = ZoneEngine.calculateVolumeProfile(makeCandles(100));
    expect(Array.isArray(vp.highVolumeNodes)).toBe(true);
  });
});

// ─── analyzeRange ───────────────────────────────────────────────────────────

describe("analyzeRange", () => {
  it("equilibrium is between rangeHigh and rangeLow", () => {
    const candles = makeCandles(120);
    const range   = ZoneEngine.analyzeRange(candles);
    expect(range.equilibrium).toBeGreaterThan(range.rangeLow);
    expect(range.equilibrium).toBeLessThan(range.rangeHigh);
  });

  it("currentBias is one of the three valid values", () => {
    const range = ZoneEngine.analyzeRange(makeCandles(120));
    expect(["premium","discount","equilibrium"]).toContain(range.currentBias);
  });
});

// ─── detectDisplacement ─────────────────────────────────────────────────────

describe("detectDisplacement", () => {
  it("returns an array", () => {
    expect(Array.isArray(ZoneEngine.detectDisplacement(makeCandles(120)))).toBe(true);
  });

  it("each displacement has direction, magnitude, and timestamp", () => {
    for (const d of ZoneEngine.detectDisplacement(makeCandles(120))) {
      expect(["bullish","bearish"]).toContain(d.direction);
      expect(d.magnitude).toBeGreaterThan(1);
      expect(typeof d.timestamp).toBe("number");
    }
  });
});

// ─── generateTradingSignals ─────────────────────────────────────────────────

describe("generateTradingSignals", () => {
  it("returns an array", () => {
    const candles     = makeCandles(150);
    const zones       = ZoneEngine.calculateZones("EURUSD", candles);
    const lastCandle  = candles[candles.length - 1]!;
    const signals     = ZoneEngine.generateTradingSignals("EURUSD", zones, lastCandle.close);
    expect(Array.isArray(signals)).toBe(true);
  });

  it("each signal has valid direction and positive RR", () => {
    const candles    = makeCandles(150);
    const zones      = ZoneEngine.calculateZones("EURUSD", candles);
    const lastCandle = candles[candles.length - 1]!;
    for (const sig of ZoneEngine.generateTradingSignals("EURUSD", zones, lastCandle.close)) {
      expect(["BUY","SELL"]).toContain(sig.direction);
      expect(sig.riskReward).toBeGreaterThan(0);
      expect(sig.confidence).toBeGreaterThanOrEqual(0);
      expect(sig.confidence).toBeLessThanOrEqual(95);
    }
  });

  it("returns at most 10 signals", () => {
    const candles    = makeCandles(150);
    const zones      = ZoneEngine.calculateZones("EURUSD", candles);
    const lastCandle = candles[candles.length - 1]!;
    expect(ZoneEngine.generateTradingSignals("EURUSD", zones, lastCandle.close).length).toBeLessThanOrEqual(10);
  });
});

// ─── toPineScript ───────────────────────────────────────────────────────────

describe("toPineScript", () => {
  it("starts with Pine Script version header", () => {
    const candles = makeCandles(150);
    const zones   = ZoneEngine.calculateZones("EURUSD", candles);
    const script  = ZoneEngine.toPineScript(zones, "EURUSD");
    expect(script.startsWith("//@version=5")).toBe(true);
  });

  it("contains indicator declaration", () => {
    const script = ZoneEngine.toPineScript([], "EURUSD");
    expect(script).toContain("indicator(");
  });
});

// ─── backtestZones ──────────────────────────────────────────────────────────

describe("backtestZones", () => {
  it("returns one result per zone", () => {
    const candles = makeCandles(200);
    const zones   = ZoneEngine.calculateZones("EURUSD", candles);
    const results = ZoneEngine.backtestZones(zones, candles);
    expect(results).toHaveLength(zones.length);
  });

  it("outcome is win, loss, open, or undefined for non-triggered", () => {
    const candles = makeCandles(200);
    const zones   = ZoneEngine.calculateZones("EURUSD", candles);
    for (const r of ZoneEngine.backtestZones(zones, candles)) {
      if (r.outcome !== undefined) {
        expect(["win","loss","open"]).toContain(r.outcome);
      }
    }
  });
});

// ─── getHTFBias ─────────────────────────────────────────────────────────────

describe("getHTFBias", () => {
  it("returns valid bias for each timeframe", () => {
    const bias = ZoneEngine.getHTFBias("EURUSD");
    const valid: string[] = ["bullish","bearish","ranging"];
    expect(valid).toContain(bias.d1);
    expect(valid).toContain(bias.h4);
    expect(valid).toContain(bias.h1);
    expect(valid).toContain(bias.bias);
  });

  it("confidence is between 0 and 100", () => {
    const { confidence } = ZoneEngine.getHTFBias("GBPUSD");
    expect(confidence).toBeGreaterThanOrEqual(0);
    expect(confidence).toBeLessThanOrEqual(100);
  });
});

// ─── session / kill zone helpers ────────────────────────────────────────────

describe("session helpers", () => {
  it("getCurrentSession returns name and isActive", () => {
    const s = ZoneEngine.getCurrentSession();
    expect(typeof s.name).toBe("string");
    expect(typeof s.isActive).toBe("boolean");
  });

  it("getKillZones returns 5 entries", () => {
    expect(ZoneEngine.getKillZones()).toHaveLength(5);
  });

  it("getActiveKillZones returns only active zones", () => {
    const all    = ZoneEngine.getKillZones();
    const active = ZoneEngine.getActiveKillZones();
    for (const name of active) {
      expect(all.find(kz => kz.name === name)?.active).toBe(true);
    }
  });
});
