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
  confluenceScore: number;
  reasons: string[];
  session?: string;
  bosLevel?: number;
  chochLevel?: number;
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

export interface VolumeProfile {
  poc: number;
  vah: number;
  val: number;
  highVolumeNodes: number[];
}

export interface MarketStructureResult {
  trend: MarketStructure;
  bosLevels: number[];
  chochLevels: number[];
  swingHighs: number[];
  swingLows: number[];
}

export interface SwingPoint {
  index: number;
  price: number;
  timestamp: number;
  type: "high" | "low";
}

const SESSION_DEFINITIONS: Array<Omit<SessionInfo, "isActive">> = [
  { name: "Asian", start: 0, end: 8, description: "Tokyo / Sydney session (00:00–08:00 UTC)" },
  { name: "London", start: 7, end: 16, description: "London / Frankfurt session (07:00–16:00 UTC)" },
  { name: "NewYork", start: 12, end: 21, description: "New York session (12:00–21:00 UTC)" },
];

const KILL_ZONE_DEFINITIONS: Array<{ name: string; start: number; end: number; utcRange: string }> = [
  { name: "London Open Kill Zone", start: 7, end: 10, utcRange: "07:00–10:00 UTC" },
  { name: "NY Open Kill Zone", start: 12, end: 15, utcRange: "12:00–15:00 UTC" },
  { name: "London Close / NY Midday", start: 14, end: 16, utcRange: "14:00–16:00 UTC" },
  { name: "Asian Kill Zone / NY Close", start: 21, end: 24, utcRange: "21:00–00:00 UTC" },
  { name: "Asian Session Open", start: 0, end: 2, utcRange: "00:00–02:00 UTC" },
];

export class ZoneEngine {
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
    if (candles.length < 100) {
      throw new Error("Insufficient data for analysis (minimum 100 candles required)");
    }

    const sortedCandles = [...candles].sort((a, b) => a.timestamp - b.timestamp);

    const currentSession = this.getCurrentSession();
    const killZones = this.getKillZones();
    const marketStructure = this.detectMarketStructureWithBOSCHOCH(sortedCandles);
    const volumeProfile = this.calculateVolumeProfile(sortedCandles);

    const zones: Zone[] = [];

    zones.push(...this.detectFVGs(sortedCandles));
    zones.push(...this.detectOrderBlocks(sortedCandles, marketStructure));
    zones.push(...this.detectLiquidityZones(sortedCandles));
    zones.push(...this.detectBreakerBlocks(sortedCandles, marketStructure));

    const enriched = zones
      .map((zone) =>
        this.enrichZone(zone, sortedCandles, currentSession, killZones, marketStructure, volumeProfile)
      )
      .sort((a, b) => b.confluenceScore - a.confluenceScore);

    const deduped = this.deduplicateZones(enriched);

    return { zones: deduped, marketStructure, volumeProfile, currentSession, killZones };
  }

  static getCurrentSession(): SessionInfo {
    const hour = new Date().getUTCHours();
    for (const s of SESSION_DEFINITIONS) {
      if (hour >= s.start && hour < s.end) {
        return { ...s, isActive: true };
      }
    }
    return { name: "Asian", start: 0, end: 8, isActive: false, description: "Off-session hours" };
  }

  static getKillZones(): KillZoneInfo[] {
    const hour = new Date().getUTCHours();
    return KILL_ZONE_DEFINITIONS.map((kz) => ({
      name: kz.name,
      active: hour >= kz.start && hour < kz.end,
      utcRange: kz.utcRange,
    }));
  }

  static detectMarketStructureWithBOSCHOCH(candles: Candle[]): MarketStructureResult {
    const swingPoints = this.findSwingPoints(candles, 5);
    const swingHighs = swingPoints.filter((s) => s.type === "high");
    const swingLows = swingPoints.filter((s) => s.type === "low");

    const bosLevels: number[] = [];
    const chochLevels: number[] = [];

    let lastHighs: SwingPoint[] = [];
    let lastLows: SwingPoint[] = [];
    let prevStructure: "bullish" | "bearish" | null = null;

    for (let i = 0; i < swingPoints.length; i++) {
      const point = swingPoints[i];

      if (point.type === "high") {
        if (lastHighs.length > 0) {
          const lastHigh = lastHighs[lastHighs.length - 1];
          if (point.price > lastHigh.price) {
            const breakCandle = candles.find(
              (c) => c.timestamp >= point.timestamp && c.close > lastHigh.price
            );
            if (breakCandle) {
              if (prevStructure === "bearish") {
                chochLevels.push(lastHigh.price);
                prevStructure = "bullish";
              } else {
                bosLevels.push(lastHigh.price);
                prevStructure = "bullish";
              }
            }
          }
        }
        lastHighs.push(point);
        if (lastHighs.length > 3) lastHighs.shift();
      } else {
        if (lastLows.length > 0) {
          const lastLow = lastLows[lastLows.length - 1];
          if (point.price < lastLow.price) {
            const breakCandle = candles.find(
              (c) => c.timestamp >= point.timestamp && c.close < lastLow.price
            );
            if (breakCandle) {
              if (prevStructure === "bullish") {
                chochLevels.push(lastLow.price);
                prevStructure = "bearish";
              } else {
                bosLevels.push(lastLow.price);
                prevStructure = "bearish";
              }
            }
          }
        }
        lastLows.push(point);
        if (lastLows.length > 3) lastLows.shift();
      }
    }

    const trend = this.determineTrend(swingHighs, swingLows, prevStructure);

    return {
      trend,
      bosLevels: bosLevels.slice(-5),
      chochLevels: chochLevels.slice(-3),
      swingHighs: swingHighs.slice(-10).map((s) => s.price),
      swingLows: swingLows.slice(-10).map((s) => s.price),
    };
  }

  private static findSwingPoints(candles: Candle[], lookback: number = 5): SwingPoint[] {
    const points: SwingPoint[] = [];

    for (let i = lookback; i < candles.length - lookback; i++) {
      const window = candles.slice(i - lookback, i + lookback + 1);
      const pivot = candles[i];

      const isSwingHigh = window.every((c) => c.high <= pivot.high);
      const isSwingLow = window.every((c) => c.low >= pivot.low);

      if (isSwingHigh) {
        points.push({ index: i, price: pivot.high, timestamp: pivot.timestamp, type: "high" });
      } else if (isSwingLow) {
        points.push({ index: i, price: pivot.low, timestamp: pivot.timestamp, type: "low" });
      }
    }

    return points;
  }

  private static determineTrend(
    swingHighs: SwingPoint[],
    swingLows: SwingPoint[],
    lastStructure: "bullish" | "bearish" | null
  ): MarketStructure {
    if (lastStructure) return lastStructure;

    const recentHighs = swingHighs.slice(-3);
    const recentLows = swingLows.slice(-3);

    if (recentHighs.length >= 2 && recentLows.length >= 2) {
      const higherHighs = recentHighs[recentHighs.length - 1]!.price > recentHighs[0]!.price;
      const higherLows = recentLows[recentLows.length - 1]!.price > recentLows[0]!.price;
      const lowerHighs = recentHighs[recentHighs.length - 1]!.price < recentHighs[0]!.price;
      const lowerLows = recentLows[recentLows.length - 1]!.price < recentLows[0]!.price;

      if (higherHighs && higherLows) return "bullish";
      if (lowerHighs && lowerLows) return "bearish";
    }

    return "ranging";
  }

  static detectFVGs(candles: Candle[]): Zone[] {
    const zones: Zone[] = [];

    for (let i = 2; i < candles.length; i++) {
      const prev = candles[i - 2]!;
      const curr = candles[i - 1]!;
      const next = candles[i]!;

      const gap = Math.abs(next.low - prev.high);
      const avgBody = candles.slice(Math.max(0, i - 10), i).reduce(
        (acc, c) => acc + Math.abs(c.close - c.open), 0
      ) / Math.min(10, i);

      if (gap < avgBody * 0.1) continue;

      if (next.low > prev.high) {
        const size = next.low - prev.high;
        const strength = Math.min(95, 55 + (size / prev.high) * 10000);
        zones.push({
          id: `fvg-bull-${curr.timestamp}`,
          type: "fvg",
          side: "bullish",
          priceLevel: (prev.high + next.low) / 2,
          priceHigh: next.low,
          priceLow: prev.high,
          strength: Math.round(strength),
          probability: 58,
          startTime: curr.timestamp,
          mitigated: false,
          confluenceScore: 0,
          reasons: ["Fair Value Gap — Bullish Imbalance"],
        });
      }

      if (next.high < prev.low) {
        const size = prev.low - next.high;
        const strength = Math.min(95, 55 + (size / prev.low) * 10000);
        zones.push({
          id: `fvg-bear-${curr.timestamp}`,
          type: "fvg",
          side: "bearish",
          priceLevel: (prev.low + next.high) / 2,
          priceHigh: prev.low,
          priceLow: next.high,
          strength: Math.round(strength),
          probability: 58,
          startTime: curr.timestamp,
          mitigated: false,
          confluenceScore: 0,
          reasons: ["Fair Value Gap — Bearish Imbalance"],
        });
      }
    }

    return this.filterSignificantZones(zones, 12);
  }

  static detectOrderBlocks(
    candles: Candle[],
    structure: MarketStructureResult
  ): Zone[] {
    const zones: Zone[] = [];
    const swingPoints = this.findSwingPoints(candles, 5);

    for (let i = 5; i < candles.length - 5; i++) {
      const c = candles[i]!;
      const bodySize = Math.abs(c.close - c.open);
      const totalRange = c.high - c.low;

      if (bodySize < totalRange * 0.4) continue;

      const isSwingHigh = swingPoints.some(
        (sp) => sp.type === "high" && Math.abs(sp.index - i) <= 2
      );
      const isSwingLow = swingPoints.some(
        (sp) => sp.type === "low" && Math.abs(sp.index - i) <= 2
      );

      const nextCandles = candles.slice(i + 1, i + 6);
      const isBullishBreak = nextCandles.some((nc) => nc.close > c.high);
      const isBearishBreak = nextCandles.some((nc) => nc.close < c.low);

      if (isSwingLow && isBullishBreak && c.close > c.open) {
        const mitigated = candles.slice(i + 1).some((nc) => nc.low < c.open);
        zones.push({
          id: `ob-bull-${c.timestamp}`,
          type: "orderblock",
          side: "bullish",
          priceLevel: (c.open + c.low) / 2,
          priceHigh: c.open,
          priceLow: c.low,
          strength: 78,
          probability: 65,
          startTime: c.timestamp,
          mitigated,
          confluenceScore: 0,
          reasons: ["Bullish Order Block — Demand Zone"],
          bosLevel: structure.bosLevels[structure.bosLevels.length - 1],
        });
      }

      if (isSwingHigh && isBearishBreak && c.close < c.open) {
        const mitigated = candles.slice(i + 1).some((nc) => nc.high > c.open);
        zones.push({
          id: `ob-bear-${c.timestamp}`,
          type: "orderblock",
          side: "bearish",
          priceLevel: (c.open + c.high) / 2,
          priceHigh: c.high,
          priceLow: c.open,
          strength: 78,
          probability: 65,
          startTime: c.timestamp,
          mitigated,
          confluenceScore: 0,
          reasons: ["Bearish Order Block — Supply Zone"],
          bosLevel: structure.bosLevels[structure.bosLevels.length - 1],
        });
      }
    }

    return this.filterSignificantZones(zones, 8);
  }

  static detectLiquidityZones(candles: Candle[]): Zone[] {
    const zones: Zone[] = [];
    const recent = candles.slice(-60);

    const tolerance = (Math.max(...recent.map((c) => c.high)) - Math.min(...recent.map((c) => c.low))) * 0.002;

    const highGroups: number[][] = [];
    const lowGroups: number[][] = [];

    for (const c of recent) {
      const existingHighGroup = highGroups.find((g) =>
        g.some((p) => Math.abs(p - c.high) <= tolerance)
      );
      if (existingHighGroup) {
        existingHighGroup.push(c.high);
      } else {
        highGroups.push([c.high]);
      }

      const existingLowGroup = lowGroups.find((g) =>
        g.some((p) => Math.abs(p - c.low) <= tolerance)
      );
      if (existingLowGroup) {
        existingLowGroup.push(c.low);
      } else {
        lowGroups.push([c.low]);
      }
    }

    for (const group of highGroups) {
      if (group.length >= 2) {
        const level = group.reduce((a, b) => a + b, 0) / group.length;
        const strength = Math.min(90, 50 + group.length * 10);
        zones.push({
          id: `liq-high-${Math.round(level * 10000)}`,
          type: "liquidity",
          side: "bearish",
          priceLevel: level,
          priceHigh: level + tolerance,
          priceLow: level - tolerance,
          strength,
          probability: Math.min(85, 45 + group.length * 8),
          startTime: recent[0]!.timestamp,
          mitigated: false,
          confluenceScore: 0,
          reasons: [`Equal Highs / Buy-Side Liquidity (${group.length} touches)`],
        });
      }
    }

    for (const group of lowGroups) {
      if (group.length >= 2) {
        const level = group.reduce((a, b) => a + b, 0) / group.length;
        const strength = Math.min(90, 50 + group.length * 10);
        zones.push({
          id: `liq-low-${Math.round(level * 10000)}`,
          type: "liquidity",
          side: "bullish",
          priceLevel: level,
          priceHigh: level + tolerance,
          priceLow: level - tolerance,
          strength,
          probability: Math.min(85, 45 + group.length * 8),
          startTime: recent[0]!.timestamp,
          mitigated: false,
          confluenceScore: 0,
          reasons: [`Equal Lows / Sell-Side Liquidity (${group.length} touches)`],
        });
      }
    }

    return zones.slice(0, 6);
  }

  static detectBreakerBlocks(candles: Candle[], structure: MarketStructureResult): Zone[] {
    const zones: Zone[] = [];

    for (let i = 10; i < candles.length - 5; i++) {
      const c = candles[i]!;

      const wasDemand = candles.slice(i - 5, i).some((prev) => prev.low === Math.min(...candles.slice(i - 5, i).map((x) => x.low)));
      if (wasDemand) {
        const swept = candles.slice(i + 1, i + 8).some((nc) => nc.close < c.low);
        if (swept && structure.trend === "bearish") {
          zones.push({
            id: `brk-bear-${c.timestamp}`,
            type: "breaker",
            side: "bearish",
            priceLevel: (c.open + c.close) / 2,
            priceHigh: Math.max(c.open, c.close),
            priceLow: Math.min(c.open, c.close),
            strength: 72,
            probability: 62,
            startTime: c.timestamp,
            mitigated: false,
            confluenceScore: 0,
            reasons: ["Bearish Breaker Block — Failed Demand"],
          });
        }
      }

      const wasSupply = candles.slice(i - 5, i).some((prev) => prev.high === Math.max(...candles.slice(i - 5, i).map((x) => x.high)));
      if (wasSupply) {
        const swept = candles.slice(i + 1, i + 8).some((nc) => nc.close > c.high);
        if (swept && structure.trend === "bullish") {
          zones.push({
            id: `brk-bull-${c.timestamp}`,
            type: "breaker",
            side: "bullish",
            priceLevel: (c.open + c.close) / 2,
            priceHigh: Math.max(c.open, c.close),
            priceLow: Math.min(c.open, c.close),
            strength: 72,
            probability: 62,
            startTime: c.timestamp,
            mitigated: false,
            confluenceScore: 0,
            reasons: ["Bullish Breaker Block — Failed Supply"],
          });
        }
      }
    }

    return zones.slice(0, 4);
  }

  static calculateVolumeProfile(candles: Candle[]): VolumeProfile {
    const priceMin = Math.min(...candles.map((c) => c.low));
    const priceMax = Math.max(...candles.map((c) => c.high));
    const range = priceMax - priceMin;
    const buckets = 50;
    const bucketSize = range / buckets;

    const volumeByBucket: number[] = new Array(buckets).fill(0);

    for (const c of candles) {
      const vol = c.volume ?? (Math.abs(c.close - c.open) * 1000);
      const midPrice = (c.high + c.low) / 2;
      const bucketIndex = Math.min(
        buckets - 1,
        Math.floor((midPrice - priceMin) / bucketSize)
      );
      volumeByBucket[bucketIndex] = (volumeByBucket[bucketIndex] ?? 0) + vol;
    }

    const maxVol = Math.max(...volumeByBucket);
    const pocBucket = volumeByBucket.indexOf(maxVol);
    const poc = priceMin + (pocBucket + 0.5) * bucketSize;

    const totalVol = volumeByBucket.reduce((a, b) => a + b, 0);
    const targetVol = totalVol * 0.7;

    let accumulated = 0;
    let vahBucket = pocBucket;
    let valBucket = pocBucket;
    let upper = pocBucket;
    let lower = pocBucket;

    while (accumulated < targetVol && (upper < buckets - 1 || lower > 0)) {
      const canGoUp = upper < buckets - 1;
      const canGoDown = lower > 0;
      const upVol = canGoUp ? (volumeByBucket[upper + 1] ?? 0) : 0;
      const downVol = canGoDown ? (volumeByBucket[lower - 1] ?? 0) : 0;

      if (!canGoDown || (canGoUp && upVol >= downVol)) {
        upper++;
        accumulated += upVol;
        vahBucket = upper;
      } else if (canGoDown) {
        lower--;
        accumulated += downVol;
        valBucket = lower;
      } else {
        break;
      }
    }

    const vah = priceMin + (vahBucket + 1) * bucketSize;
    const val = priceMin + valBucket * bucketSize;

    const threshold = maxVol * 0.7;
    const highVolumeNodes = volumeByBucket
      .map((vol, idx) => ({ vol, price: priceMin + (idx + 0.5) * bucketSize }))
      .filter((b) => b.vol >= threshold && Math.abs(b.price - poc) > bucketSize * 2)
      .map((b) => b.price)
      .slice(0, 5);

    return { poc, vah, val, highVolumeNodes };
  }

  private static enrichZone(
    zone: Zone,
    candles: Candle[],
    session: SessionInfo,
    killZones: KillZoneInfo[],
    structure: MarketStructureResult,
    volumeProfile: VolumeProfile
  ): Zone {
    let confluence = 0;
    const reasons = [...zone.reasons];

    const activeKillZones = killZones.filter((kz) => kz.active);
    if (activeKillZones.length > 0) {
      confluence += 25;
      reasons.push(`Kill Zone active: ${activeKillZones.map((kz) => kz.name).join(", ")}`);
    }

    if (
      (structure.trend === "bullish" && zone.side === "bullish") ||
      (structure.trend === "bearish" && zone.side === "bearish")
    ) {
      confluence += 20;
      reasons.push(`HTF Market Structure: ${structure.trend.toUpperCase()}`);
    }

    const priceLevel = zone.priceLevel;
    const pocDistance = Math.abs(priceLevel - volumeProfile.poc) / priceLevel;
    const vahDistance = Math.abs(priceLevel - volumeProfile.vah) / priceLevel;
    const valDistance = Math.abs(priceLevel - volumeProfile.val) / priceLevel;

    if (pocDistance < 0.001) {
      confluence += 20;
      reasons.push("Volume Profile POC confluence");
    } else if (vahDistance < 0.001) {
      confluence += 15;
      reasons.push("Volume Profile VAH confluence");
    } else if (valDistance < 0.001) {
      confluence += 15;
      reasons.push("Volume Profile VAL confluence");
    }

    for (const hvn of volumeProfile.highVolumeNodes) {
      if (Math.abs(priceLevel - hvn) / priceLevel < 0.001) {
        confluence += 10;
        reasons.push("High Volume Node confluence");
        break;
      }
    }

    const bosAlignment = structure.bosLevels.some(
      (b) => Math.abs(priceLevel - b) / priceLevel < 0.002
    );
    if (bosAlignment) {
      confluence += 15;
      reasons.push("BOS level alignment");
    }

    const chochAlignment = structure.chochLevels.some(
      (c) => Math.abs(priceLevel - c) / priceLevel < 0.002
    );
    if (chochAlignment) {
      confluence += 20;
      reasons.push("CHOCH level — structural shift");
    }

    const isRound = Math.abs(priceLevel - Math.round(priceLevel / 0.01) * 0.01) < 0.0005;
    if (isRound) {
      confluence += 8;
      reasons.push("Psychological round number level");
    }

    if (session.isActive) {
      confluence += 5;
      reasons.push(`Active session: ${session.name}`);
    }

    if (zone.type === "orderblock" && zone.bosLevel !== undefined) {
      confluence += 12;
      reasons.push("Order Block with BOS confirmation");
    }

    const finalProbability = Math.min(95, zone.probability + Math.round(confluence * 0.6));
    const finalStrength = Math.min(98, zone.strength + Math.round(confluence * 0.4));

    return {
      ...zone,
      confluenceScore: Math.round(confluence),
      probability: Math.round(finalProbability),
      strength: Math.round(finalStrength),
      reasons,
      session: session.name,
    };
  }

  private static filterSignificantZones(zones: Zone[], maxCount: number): Zone[] {
    const sorted = [...zones].sort((a, b) => b.strength - a.strength);
    const filtered: Zone[] = [];

    for (const zone of sorted) {
      const isDuplicate = filtered.some(
        (z) =>
          z.side === zone.side &&
          z.type === zone.type &&
          Math.abs(z.priceLevel - zone.priceLevel) / zone.priceLevel < 0.002
      );
      if (!isDuplicate) {
        filtered.push(zone);
        if (filtered.length >= maxCount) break;
      }
    }

    return filtered;
  }

  private static deduplicateZones(zones: Zone[]): Zone[] {
    const filtered: Zone[] = [];

    for (const zone of zones) {
      const isDuplicate = filtered.some(
        (z) =>
          z.side === zone.side &&
          Math.abs(z.priceLevel - zone.priceLevel) / zone.priceLevel < 0.001
      );
      if (!isDuplicate) {
        filtered.push(zone);
      }
    }

    return filtered;
  }

  private static readonly SYMBOL_BASE_PRICES: Record<string, number> = {
    EURUSD: 1.0867,
    GBPUSD: 1.2733,
    USDJPY: 149.267,
    USDCAD: 1.3627,
    USDCHF: 0.8987,
    AUDUSD: 0.6455,
    NZDUSD: 0.6045,
    EURGBP: 0.8535,
    AUDJPY: 96.35,
    GBPJPY: 190.10,
    EURJPY: 162.20,
    CADJPY: 109.55,
    XAUUSD: 2348.0,
    XAGUSD: 27.45,
    BTCUSD: 67200.0,
    ETHUSD: 3520.0,
  };

  private static readonly TIMEFRAME_INTERVAL_MS: Record<string, number> = {
    M1:  1 * 60 * 1000,
    M5:  5 * 60 * 1000,
    M15: 15 * 60 * 1000,
    H1:  60 * 60 * 1000,
    H4:  4 * 60 * 60 * 1000,
    D1:  24 * 60 * 60 * 1000,
  };

  static generateDemoCandles(
    symbol: string = "EURUSD",
    count: number = 150,
    overrideBasePrice?: number,
    timeframe: Timeframe = "H4"
  ): Candle[] {
    const candles: Candle[] = [];
    const basePrice =
      overrideBasePrice ??
      this.SYMBOL_BASE_PRICES[symbol.toUpperCase()] ??
      (symbol.includes("JPY") ? 140.0 : symbol.includes("BTC") ? 67000 : symbol.includes("XAU") ? 2348 : 1.0850);

    const intervalMs = this.TIMEFRAME_INTERVAL_MS[timeframe] ?? 4 * 60 * 60 * 1000;

    const tfScaleFactor = Math.sqrt(intervalMs / (4 * 60 * 60 * 1000));
    const volatility = basePrice * 0.002 * tfScaleFactor;

    let price = basePrice;
    let timestamp = Date.now() - count * intervalMs;
    let trend = 0;

    for (let i = 0; i < count; i++) {
      if (i % 20 === 0) trend = (Math.random() - 0.5) * 0.3;

      const drift = trend * volatility;
      const open = price;
      const change = (Math.random() - 0.5) * volatility * 2 + drift;
      const close = open + change;
      const high = Math.max(open, close) + Math.random() * volatility * 0.5;
      const low = Math.min(open, close) - Math.random() * volatility * 0.5;
      const volume = 1000 + Math.random() * 5000;

      candles.push({
        timestamp,
        open: Math.round(open * 100000) / 100000,
        high: Math.round(high * 100000) / 100000,
        low: Math.round(low * 100000) / 100000,
        close: Math.round(close * 100000) / 100000,
        volume: Math.round(volume),
      });

      price = close;
      timestamp += intervalMs;
    }

    return candles;
  }
}

export const zoneEngine = ZoneEngine;
export default ZoneEngine;
