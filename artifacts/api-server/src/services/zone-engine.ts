export type Timeframe = "M1" | "M5" | "M15" | "H1" | "H4" | "D1";
export type MarketStructure = "bullish" | "bearish" | "ranging";

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Zone {
  id: string;
  type: "supply" | "demand" | "orderblock" | "fvg" | "breaker" | "liquidity" | "bos" | "choch";
  side: "bullish" | "bearish";
  priceLevel: number;
  priceHigh: number;
  priceLow: number;
  strength: number;
  probability: number;
  startTime: number;
  endTime?: number;
  mitigated: boolean;
  mitigationPrice?: number;
  mitigationTime?: number;
  confluenceScore: number;
  reasons: string[];
  session?: string;
  bosLevel?: number;
}

export interface SwingPoint {
  price: number;
  index: number;
  timestamp: number;
}

export interface SwingPoints {
  swingHighs: SwingPoint[];
  swingLows: SwingPoint[];
}

export interface MarketStructureResult {
  structure: MarketStructure;
  bosLevels: number[];
  chochLevels: number[];
  swingHighs: SwingPoint[];
  swingLows: SwingPoint[];
}

export interface VolumeProfile {
  poc: number;
  vah: number;
  val: number;
  highVolumeNodes: number[];
}

export interface SessionInfo {
  name: "Asian" | "London" | "NewYork" | "KillZone";
  start: number;
  end: number;
  isActive: boolean;
  description: string;
}

export interface KillZoneInfo {
  name: string;
  active: boolean;
  utcRange: string;
}

const SESSION_DEFINITIONS: Array<Omit<SessionInfo, "isActive">> = [
  { name: "Asian",   start: 0,  end: 8,  description: "Tokyo / Sydney (00:00–08:00 UTC)" },
  { name: "London",  start: 7,  end: 16, description: "London / Frankfurt (07:00–16:00 UTC)" },
  { name: "NewYork", start: 12, end: 21, description: "New York (12:00–21:00 UTC)" },
];

const KILL_ZONE_DEFINITIONS = [
  { name: "London Open",        start: 7,  end: 10, utcRange: "07:00–10:00 UTC" },
  { name: "NY Open",            start: 12, end: 15, utcRange: "12:00–15:00 UTC" },
  { name: "London Close",       start: 15, end: 17, utcRange: "15:00–17:00 UTC" },
  { name: "NY Close",           start: 20, end: 23, utcRange: "20:00–23:00 UTC" },
  { name: "Asian Session Open", start: 0,  end: 2,  utcRange: "00:00–02:00 UTC" },
];

export class ZoneEngine {

  // ─────────────────────────────────────────
  // PUBLIC ENTRY POINT
  // ─────────────────────────────────────────

  static calculateZones(
    symbol: string,
    candles: Candle[],
    timeframe: Timeframe = "H4"
  ): {
    zones: Zone[];
    marketStructure: MarketStructureResult;
    volumeProfile: VolumeProfile;
    currentSession: SessionInfo;
    killZones: KillZoneInfo[];
  } {
    if (candles.length < 80) {
      throw new Error("Insufficient data (minimum 80 candles required)");
    }

    const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);

    const currentSession = this.getCurrentSession();
    const killZones     = this.getKillZones();
    const activeKZNames = killZones.filter(kz => kz.active).map(kz => kz.name);

    // 1. Pre-compute swing points once (cached for all downstream calls)
    const swings = this.findSwingPoints(sorted);

    // 2. Market structure + BOS / CHOCH
    const marketStructure = this.detectMarketStructureWithBOSCHOCH(sorted, swings);

    // 3. Volume profile
    const volumeProfile = this.calculateVolumeProfile(sorted);

    // 4. Zone detection — all reuse cached swings
    let zones: Zone[] = [
      ...this.detectFVGs(sorted),
      ...this.detectOrderBlocks(sorted, swings, marketStructure),
      ...this.detectBreakerBlocks(sorted, swings, marketStructure),
      ...this.detectLiquidityZones(sorted),
    ];

    // 5. Enrich + mitigation check
    zones = zones.map(zone =>
      this.enrichZoneAndCheckMitigation(zone, sorted, marketStructure, volumeProfile, currentSession, activeKZNames)
    );

    // 6. Filter (confluenceScore ≥ 35, non-mitigated), sort by confluenceScore
    const filtered = this.filterSignificantZones(zones).sort((a, b) => b.confluenceScore - a.confluenceScore);

    return { zones: filtered, marketStructure, volumeProfile, currentSession, killZones };
  }

  // ─────────────────────────────────────────
  // SESSION / KILL-ZONE HELPERS
  // ─────────────────────────────────────────

  static getCurrentSession(): SessionInfo {
    const hour = new Date().getUTCHours();
    for (const s of SESSION_DEFINITIONS) {
      if (hour >= s.start && hour < s.end) return { ...s, isActive: true };
    }
    return { name: "Asian", start: 0, end: 8, isActive: false, description: "Off-session hours" };
  }

  static getKillZones(): KillZoneInfo[] {
    const hour = new Date().getUTCHours();
    return KILL_ZONE_DEFINITIONS.map(kz => ({
      name: kz.name,
      active: hour >= kz.start && hour < kz.end,
      utcRange: kz.utcRange,
    }));
  }

  // ─────────────────────────────────────────
  // SWING POINTS (cached, used by all detectors)
  // ─────────────────────────────────────────

  private static findSwingPoints(candles: Candle[], left = 5, right = 5): SwingPoints {
    const swingHighs: SwingPoint[] = [];
    const swingLows: SwingPoint[]  = [];

    for (let i = left; i < candles.length - right; i++) {
      const window = candles.slice(i - left, i + right + 1);
      const pivotHigh = candles[i]!.high;
      const pivotLow  = candles[i]!.low;

      if (window.every(c => c.high <= pivotHigh)) {
        swingHighs.push({ price: pivotHigh, index: i, timestamp: candles[i]!.timestamp });
      }
      if (window.every(c => c.low >= pivotLow)) {
        swingLows.push({ price: pivotLow, index: i, timestamp: candles[i]!.timestamp });
      }
    }

    return { swingHighs, swingLows };
  }

  // ─────────────────────────────────────────
  // MARKET STRUCTURE — BOS / CHOCH
  // ─────────────────────────────────────────

  private static detectMarketStructureWithBOSCHOCH(
    candles: Candle[],
    swings: SwingPoints
  ): MarketStructureResult {
    const { swingHighs, swingLows } = swings;
    const bosLevels:  number[] = [];
    const chochLevels: number[] = [];

    let lastHigh   = -Infinity;
    let lastLow    = Infinity;
    let structure: MarketStructure = "ranging";

    // Scan highs for bullish BOS / CHOCH
    for (const sh of swingHighs) {
      if (sh.price > lastHigh) {
        if (structure === "bearish") {
          chochLevels.push(sh.price);   // change of character — bearish→bullish
          structure = "bullish";
        } else {
          bosLevels.push(sh.price);     // break of structure
          if (structure === "ranging") structure = "bullish";
        }
        lastHigh = sh.price;
      }
    }

    // Scan lows for bearish BOS / CHOCH
    for (const sl of swingLows) {
      if (sl.price < lastLow) {
        if (structure === "bullish") {
          chochLevels.push(sl.price);   // change of character — bullish→bearish
          structure = "bearish";
        } else {
          bosLevels.push(sl.price);
          if (structure === "ranging") structure = "bearish";
        }
        lastLow = sl.price;
      }
    }

    return {
      structure,
      bosLevels:  [...new Set(bosLevels)].sort((a, b) => b - a).slice(0, 8),
      chochLevels: [...new Set(chochLevels)].slice(-4),
      swingHighs,
      swingLows,
    };
  }

  // ─────────────────────────────────────────
  // FVG — FAIR VALUE GAPS
  // ─────────────────────────────────────────

  private static detectFVGs(candles: Candle[]): Zone[] {
    const zones: Zone[] = [];
    const recent50 = candles.slice(-50);
    const avgBody = recent50.reduce((s, c) => s + Math.abs(c.close - c.open), 0) / recent50.length;
    const threshold = avgBody * 0.35;

    for (let i = 2; i < candles.length; i++) {
      const c0 = candles[i - 2]!;
      const c1 = candles[i - 1]!;

      // Bullish FVG: gap between prev candle's high and next candle's low
      if (candles[i]!.low > c0.high && candles[i]!.low - c0.high > threshold) {
        const hi  = candles[i]!.low;
        const lo  = c0.high;
        const mid = (hi + lo) / 2;
        const sz  = hi - lo;
        zones.push(this.createBaseZone("fvg", "bullish", mid, hi, lo, c1.timestamp, ["FVG — Bullish Imbalance"], Math.min(92, 55 + (sz / lo) * 8000)));
      }

      // Bearish FVG
      if (candles[i]!.high < c0.low && c0.low - candles[i]!.high > threshold) {
        const hi  = c0.low;
        const lo  = candles[i]!.high;
        const mid = (hi + lo) / 2;
        const sz  = hi - lo;
        zones.push(this.createBaseZone("fvg", "bearish", mid, hi, lo, c1.timestamp, ["FVG — Bearish Imbalance"], Math.min(92, 55 + (sz / lo) * 8000)));
      }
    }

    return this.deduplicateByPrice(zones, 16);
  }

  // ─────────────────────────────────────────
  // ORDER BLOCKS
  // ─────────────────────────────────────────

  private static detectOrderBlocks(
    candles: Candle[],
    swings: SwingPoints,
    structure: MarketStructureResult
  ): Zone[] {
    const zones: Zone[] = [];

    // Bullish OB — last swing lows that had a bullish breakout
    for (const sl of swings.swingLows.slice(-8)) {
      const c = candles[sl.index]!;
      const bodyTop = Math.max(c.open, c.close);
      const bodyBot = Math.min(c.open, c.close);

      // Confirm a candle after the swing low broke above the candle high
      const broke = candles.slice(sl.index + 1, sl.index + 8).some(nc => nc.close > c.high);
      if (!broke) continue;

      zones.push(this.createBaseZone(
        "orderblock", "bullish",
        (bodyTop + bodyBot) / 2, bodyTop, bodyBot,
        c.timestamp,
        ["Bullish Order Block — Demand"],
        78,
        structure.bosLevels[structure.bosLevels.length - 1]
      ));
    }

    // Bearish OB — last swing highs that had a bearish breakout
    for (const sh of swings.swingHighs.slice(-8)) {
      const c = candles[sh.index]!;
      const bodyTop = Math.max(c.open, c.close);
      const bodyBot = Math.min(c.open, c.close);

      const broke = candles.slice(sh.index + 1, sh.index + 8).some(nc => nc.close < c.low);
      if (!broke) continue;

      zones.push(this.createBaseZone(
        "orderblock", "bearish",
        (bodyTop + bodyBot) / 2, bodyTop, bodyBot,
        c.timestamp,
        ["Bearish Order Block — Supply"],
        78,
        structure.bosLevels[structure.bosLevels.length - 1]
      ));
    }

    return this.deduplicateByPrice(zones, 10);
  }

  // ─────────────────────────────────────────
  // BREAKER BLOCKS (failed OBs)
  // ─────────────────────────────────────────

  private static detectBreakerBlocks(
    candles: Candle[],
    swings: SwingPoints,
    structure: MarketStructureResult
  ): Zone[] {
    const zones: Zone[] = [];

    // Bearish breaker: was a demand zone (swing low) but price closed below it → now supply
    for (const sl of swings.swingLows.slice(-6)) {
      const c = candles[sl.index]!;
      const swept = candles.slice(sl.index + 1, sl.index + 10).some(nc => nc.close < c.low);
      if (swept && structure.structure === "bearish") {
        const bodyTop = Math.max(c.open, c.close);
        const bodyBot = Math.min(c.open, c.close);
        zones.push(this.createBaseZone(
          "breaker", "bearish",
          (bodyTop + bodyBot) / 2, bodyTop, bodyBot,
          c.timestamp,
          ["Bearish Breaker — Failed Demand Swept"],
          70
        ));
      }
    }

    // Bullish breaker: was a supply zone (swing high) but price closed above it → now demand
    for (const sh of swings.swingHighs.slice(-6)) {
      const c = candles[sh.index]!;
      const swept = candles.slice(sh.index + 1, sh.index + 10).some(nc => nc.close > c.high);
      if (swept && structure.structure === "bullish") {
        const bodyTop = Math.max(c.open, c.close);
        const bodyBot = Math.min(c.open, c.close);
        zones.push(this.createBaseZone(
          "breaker", "bullish",
          (bodyTop + bodyBot) / 2, bodyTop, bodyBot,
          c.timestamp,
          ["Bullish Breaker — Failed Supply Swept"],
          70
        ));
      }
    }

    return zones.slice(0, 4);
  }

  // ─────────────────────────────────────────
  // LIQUIDITY ZONES (equal highs / equal lows)
  // ─────────────────────────────────────────

  private static detectLiquidityZones(candles: Candle[]): Zone[] {
    const zones: Zone[] = [];
    const recent = candles.slice(-60);
    const priceRange = Math.max(...recent.map(c => c.high)) - Math.min(...recent.map(c => c.low));
    const tolerance  = priceRange * 0.0018;

    // Group equal highs
    const highGroups: number[][] = [];
    for (const c of recent) {
      const grp = highGroups.find(g => g.some(p => Math.abs(p - c.high) <= tolerance));
      if (grp) { grp.push(c.high); }
      else { highGroups.push([c.high]); }
    }

    // Group equal lows
    const lowGroups: number[][] = [];
    for (const c of recent) {
      const grp = lowGroups.find(g => g.some(p => Math.abs(p - c.low) <= tolerance));
      if (grp) { grp.push(c.low); }
      else { lowGroups.push([c.low]); }
    }

    for (const grp of highGroups.filter(g => g.length >= 2)) {
      const avg = grp.reduce((s, p) => s + p, 0) / grp.length;
      zones.push(this.createBaseZone(
        "liquidity", "bearish",
        avg, avg + tolerance, avg - tolerance,
        recent[0]!.timestamp,
        [`Equal Highs — Buy-Side Liquidity (${grp.length} touches)`],
        Math.min(88, 48 + grp.length * 9)
      ));
    }

    for (const grp of lowGroups.filter(g => g.length >= 2)) {
      const avg = grp.reduce((s, p) => s + p, 0) / grp.length;
      zones.push(this.createBaseZone(
        "liquidity", "bullish",
        avg, avg + tolerance, avg - tolerance,
        recent[0]!.timestamp,
        [`Equal Lows — Sell-Side Liquidity (${grp.length} touches)`],
        Math.min(88, 48 + grp.length * 9)
      ));
    }

    return zones.slice(0, 6);
  }

  // ─────────────────────────────────────────
  // VOLUME PROFILE
  // ─────────────────────────────────────────

  static calculateVolumeProfile(candles: Candle[]): VolumeProfile {
    const priceMin = Math.min(...candles.map(c => c.low));
    const priceMax = Math.max(...candles.map(c => c.high));
    const range    = priceMax - priceMin;
    const BUCKETS  = 50;
    const bucketSz = range / BUCKETS;

    const vol: number[] = new Array(BUCKETS).fill(0);
    for (const c of candles) {
      const v   = c.volume ?? Math.abs(c.close - c.open) * 1000;
      const mid = (c.high + c.low) / 2;
      const idx = Math.min(BUCKETS - 1, Math.floor((mid - priceMin) / bucketSz));
      vol[idx] = (vol[idx] ?? 0) + v;
    }

    const maxVol   = Math.max(...vol);
    const pocIdx   = vol.indexOf(maxVol);
    const poc      = priceMin + (pocIdx + 0.5) * bucketSz;
    const totalVol = vol.reduce((s, v) => s + v, 0);
    const target   = totalVol * 0.7;

    let acc = 0, upper = pocIdx, lower = pocIdx;
    while (acc < target && (upper < BUCKETS - 1 || lower > 0)) {
      const upV   = upper < BUCKETS - 1 ? (vol[upper + 1] ?? 0) : 0;
      const downV = lower > 0            ? (vol[lower - 1] ?? 0) : 0;
      if (upper >= BUCKETS - 1 || (lower > 0 && downV > upV)) { lower--; acc += downV; }
      else { upper++; acc += upV; }
    }

    const vah = priceMin + (upper + 1) * bucketSz;
    const val = priceMin + lower * bucketSz;

    const hvnThreshold = maxVol * 0.65;
    const highVolumeNodes = vol
      .map((v, i) => ({ v, price: priceMin + (i + 0.5) * bucketSz }))
      .filter(b => b.v >= hvnThreshold && Math.abs(b.price - poc) > bucketSz * 2)
      .map(b => b.price)
      .slice(0, 5);

    return { poc, vah, val, highVolumeNodes };
  }

  // ─────────────────────────────────────────
  // ENRICH + MITIGATION CHECK  ← key improvement
  // ─────────────────────────────────────────

  private static enrichZoneAndCheckMitigation(
    zone: Zone,
    candles: Candle[],
    structure: MarketStructureResult,
    vp: VolumeProfile,
    session: SessionInfo,
    activeKillZones: string[]
  ): Zone {
    let confluence = 0;
    const reasons  = [...zone.reasons];

    // Kill Zone bonus
    if (activeKillZones.length > 0) {
      confluence += 25;
      reasons.push(`Kill Zone: ${activeKillZones.join(", ")}`);
    }

    // Market structure alignment
    if (
      (structure.structure === "bullish" && zone.side === "bullish") ||
      (structure.structure === "bearish" && zone.side === "bearish")
    ) {
      confluence += 22;
      reasons.push("Market Structure Alignment");
    }

    // Volume Profile confluence
    const pocDist = Math.abs(zone.priceLevel - vp.poc) / vp.poc;
    const vahDist = Math.abs(zone.priceLevel - vp.vah) / vp.vah;
    const valDist = Math.abs(zone.priceLevel - vp.val) / vp.val;
    if (pocDist < 0.008) { confluence += 18; reasons.push("Near POC"); }
    else if (vahDist < 0.006) { confluence += 12; reasons.push("Near VAH"); }
    else if (valDist < 0.006) { confluence += 12; reasons.push("Near VAL"); }

    for (const hvn of vp.highVolumeNodes) {
      if (Math.abs(zone.priceLevel - hvn) / zone.priceLevel < 0.002) {
        confluence += 8; reasons.push("High Volume Node"); break;
      }
    }

    // BOS / CHOCH confluence
    const nearBOS   = structure.bosLevels.some(b => Math.abs(zone.priceLevel - b) / zone.priceLevel < 0.003);
    const nearCHOCH = structure.chochLevels.some(c => Math.abs(zone.priceLevel - c) / zone.priceLevel < 0.003);
    if (nearCHOCH) { confluence += 20; reasons.push("CHOCH Confluence"); }
    else if (nearBOS) { confluence += 14; reasons.push("BOS Confluence"); }

    // Round number / psychological level
    if (Math.abs(zone.priceLevel - Math.round(zone.priceLevel / 0.01) * 0.01) < 0.0006) {
      confluence += 8; reasons.push("Psychological Level");
    }

    // Session active bonus
    if (session.isActive) { confluence += 5; reasons.push(`${session.name} Session`); }

    // OB with confirmed BOS
    if (zone.type === "orderblock" && zone.bosLevel !== undefined) {
      confluence += 12; reasons.push("OB + BOS Confirmation");
    }

    // Mitigation check — last 30 candles
    const recent30 = candles.slice(-30);
    const isMitigated = zone.side === "bullish"
      ? recent30.some(c => c.low < zone.priceLevel)
      : recent30.some(c => c.high > zone.priceLevel);

    let mitigationPrice: number | undefined;
    if (isMitigated) {
      mitigationPrice = zone.side === "bullish"
        ? Math.min(...recent30.map(c => c.low))
        : Math.max(...recent30.map(c => c.high));
      reasons.push("MITIGATED");
    }

    const finalProbability = Math.min(95, Math.round(zone.probability + confluence * 0.7));
    const finalStrength    = Math.min(95, Math.round(zone.strength    + confluence * 0.5));

    return {
      ...zone,
      confluenceScore:  Math.min(95, Math.round(confluence)),
      probability:      finalProbability,
      strength:         finalStrength,
      reasons,
      session:          session.name,
      mitigated:        isMitigated,
      ...(mitigationPrice !== undefined ? { mitigationPrice } : {}),
    };
  }

  // ─────────────────────────────────────────
  // FILTERS & UTILITIES
  // ─────────────────────────────────────────

  private static filterSignificantZones(zones: Zone[]): Zone[] {
    // Require meaningful confluence AND remove mitigated zones
    return zones.filter(z => z.confluenceScore >= 35 && !z.mitigated);
  }

  private static deduplicateByPrice(zones: Zone[], maxCount: number): Zone[] {
    const sorted   = [...zones].sort((a, b) => b.strength - a.strength);
    const filtered: Zone[] = [];
    for (const z of sorted) {
      const dup = filtered.some(
        f => f.side === z.side && f.type === z.type &&
             Math.abs(f.priceLevel - z.priceLevel) / z.priceLevel < 0.002
      );
      if (!dup) { filtered.push(z); if (filtered.length >= maxCount) break; }
    }
    return filtered;
  }

  private static createBaseZone(
    type: Zone["type"],
    side: Zone["side"],
    priceLevel: number,
    priceHigh: number,
    priceLow: number,
    timestamp: number,
    reasons: string[],
    strength = 60,
    bosLevel?: number
  ): Zone {
    return {
      id: `${type}-${side}-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      side,
      priceLevel,
      priceHigh,
      priceLow,
      strength,
      probability: 50,
      startTime: timestamp,
      mitigated: false,
      confluenceScore: 0,
      reasons,
      ...(bosLevel !== undefined ? { bosLevel } : {}),
    };
  }

  // ─────────────────────────────────────────
  // DEMO CANDLE GENERATOR
  // ─────────────────────────────────────────

  private static readonly SYMBOL_BASE_PRICES: Record<string, number> = {
    EURUSD: 1.0867, GBPUSD: 1.2733, USDJPY: 149.267,
    USDCAD: 1.3627, USDCHF: 0.8987, AUDUSD: 0.6455,
    NZDUSD: 0.6045, EURGBP: 0.8535, AUDJPY: 96.35,
    GBPJPY: 190.10, EURJPY: 162.20, CADJPY: 109.55,
    XAUUSD: 2348.0, XAGUSD: 27.45,  BTCUSD: 67200.0, ETHUSD: 3520.0,
  };

  private static readonly TIMEFRAME_INTERVAL_MS: Record<string, number> = {
    M1:  60_000, M5: 300_000, M15: 900_000,
    H1:  3_600_000, H4: 14_400_000, D1: 86_400_000,
  };

  static generateDemoCandles(
    symbol    = "EURUSD",
    count     = 150,
    overrideBasePrice?: number,
    timeframe: Timeframe = "H4"
  ): Candle[] {
    const basePrice =
      overrideBasePrice ??
      this.SYMBOL_BASE_PRICES[symbol.toUpperCase()] ??
      (symbol.includes("JPY") ? 140 : symbol.includes("BTC") ? 67000 : symbol.includes("XAU") ? 2348 : 1.085);

    const intervalMs     = this.TIMEFRAME_INTERVAL_MS[timeframe] ?? 14_400_000;
    const tfScaleFactor  = Math.sqrt(intervalMs / 14_400_000);
    const volatility     = basePrice * 0.002 * tfScaleFactor;

    const candles: Candle[] = [];
    let price     = basePrice;
    let timestamp = Date.now() - count * intervalMs;
    let trend     = 0;

    for (let i = 0; i < count; i++) {
      if (i % 20 === 0) trend = (Math.random() - 0.5) * 0.4;
      const drift = trend * volatility;
      const open  = price;
      const chg   = (Math.random() - 0.5) * volatility * 2 + drift;
      const close = open + chg;
      const high  = Math.max(open, close) + Math.random() * volatility * 0.5;
      const low   = Math.min(open, close) - Math.random() * volatility * 0.5;

      candles.push({
        timestamp,
        open:   Math.round(open  * 100000) / 100000,
        high:   Math.round(high  * 100000) / 100000,
        low:    Math.round(low   * 100000) / 100000,
        close:  Math.round(close * 100000) / 100000,
        volume: Math.round(1000 + Math.random() * 5000),
      });

      price     = close;
      timestamp += intervalMs;
    }

    return candles;
  }
}

export const zoneEngine = ZoneEngine;
export default ZoneEngine;
