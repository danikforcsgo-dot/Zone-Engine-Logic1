export type Timeframe = "M1" | "M5" | "M15" | "H1" | "H4" | "D1";
export type MarketStructure = "bullish" | "bearish" | "ranging";

// ─────────────────────────────────────────
// INTERFACES
// ─────────────────────────────────────────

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
  priceHigh?: number;
  priceLow?: number;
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
}

export interface SwingPoint {
  price: number;
  index: number;
  timestamp: number;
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

export interface RangeAnalysis {
  rangeHigh: number;
  rangeLow: number;
  equilibrium: number;
  premiumTop: number;
  premiumBottom: number;
  discountTop: number;
  discountBottom: number;
  currentBias: "premium" | "discount" | "equilibrium";
}

export interface Displacement {
  direction: "bullish" | "bearish";
  magnitude: number;
  candleIndex: number;
  timestamp: number;
}

export interface BacktestResult {
  zoneId: string;
  zoneType: Zone["type"];
  side: Zone["side"];
  triggered: boolean;
  triggerTime?: number;
  triggerPrice?: number;
  outcome?: "win" | "loss" | "open";
  rMultiple?: number;
  pipsGained?: number;
}

export interface SessionInfo {
  name: string;
  isActive: boolean;
}

export interface KillZoneInfo {
  name: string;
  active: boolean;
  utcRange: string;
}

export interface TradingSignal {
  id: string;
  symbol: string;
  direction: "BUY" | "SELL";
  zone: Zone;
  entry: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  riskReward: number;
  confidence: number;
  pipDistanceToEntry: number;
  session?: string;
  reasons: string[];
}

export interface HTFBias {
  d1: MarketStructure;
  h4: MarketStructure;
  h1: MarketStructure;
  bias: MarketStructure;
  confidence: number;
}

// ─────────────────────────────────────────
// ZONE ENGINE
// ─────────────────────────────────────────

export class ZoneEngine {

  // ── Kill Zones ──────────────────────────
  private static readonly KILL_ZONES = [
    { name: "London Open",        start: 7,  end: 10, utcRange: "07:00–10:00 UTC" },
    { name: "NY Open",            start: 12, end: 15, utcRange: "12:00–15:00 UTC" },
    { name: "London Close",       start: 15, end: 17, utcRange: "15:00–17:00 UTC" },
    { name: "NY Close",           start: 20, end: 23, utcRange: "20:00–23:00 UTC" },
    { name: "Asian Session Open", start: 0,  end: 2,  utcRange: "00:00–02:00 UTC" },
  ];

  // ── In-memory calculation cache ─────────
  private static readonly _cache = new Map<string, { zones: Zone[]; at: number }>();
  private static readonly CACHE_TTL_MS = 30_000;

  // ─────────────────────────────────────────
  // MAIN ENTRY POINT
  // ─────────────────────────────────────────

  static calculateZones(symbol: string, candles: Candle[], timeframe: Timeframe = "H4"): Zone[] {
    if (candles.length < 80) throw new Error("Minimum 80 candles required");

    const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);

    // Cache по последнему timestamp свечи
    const cacheKey = `${symbol}:${timeframe}:${sorted[sorted.length - 1]!.timestamp}`;
    const cached = this._cache.get(cacheKey);
    if (cached && Date.now() - cached.at < this.CACHE_TTL_MS) return cached.zones;

    const session     = this.getCurrentSession();
    const activeKZs   = this.getActiveKillZones();

    // 1. Swing points (оптимизированный, без slice)
    const swings      = this.findSwingPoints(sorted);

    // 2. Рыночная структура
    const structure   = this.detectMarketStructureWithBOSCHOCH(sorted, swings);

    // 3. Volume profile (настоящий гистограмм-based)
    const vp          = this.calculateVolumeProfile(sorted);

    // 4. Зоны
    let zones: Zone[] = [
      ...this.detectFVGs(sorted),
      ...this.detectOrderBlocks(sorted, structure),
      ...this.detectBreakerBlocks(sorted, structure),
      ...this.detectLiquidityZones(sorted),
    ];

    // 5. Обогащение + глобальный mitigation check
    zones = zones.map(z =>
      this.enrichZoneAndCheckMitigation(z, sorted, structure, vp, session, activeKZs)
    );

    // 6. Фильтрация и лимит
    const result = this.filterSignificantZones(zones);

    // Сохранить в кэш, ограничить размер
    this._cache.set(cacheKey, { zones: result, at: Date.now() });
    if (this._cache.size > 200) {
      const oldest = [...this._cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) this._cache.delete(oldest[0]);
    }

    return result;
  }

  // ─────────────────────────────────────────
  // SWING POINTS — без slice(), O(n × k)
  // ─────────────────────────────────────────

  private static findSwingPoints(candles: Candle[], left = 5, right = 5): { swingHighs: SwingPoint[]; swingLows: SwingPoint[] } {
    const n = candles.length;
    const swingHighs: SwingPoint[] = [];
    const swingLows:  SwingPoint[] = [];

    for (let i = left; i < n - right; i++) {
      const pivot = candles[i]!;
      let isHigh = true, isLow = true;

      for (let j = i - left; j <= i + right; j++) {
        if (j === i) continue;
        const c = candles[j]!;
        if (c.high > pivot.high) { isHigh = false; }
        if (c.low  < pivot.low)  { isLow  = false; }
        if (!isHigh && !isLow)   break; // ранний выход
      }

      if (isHigh) swingHighs.push({ price: pivot.high, index: i, timestamp: pivot.timestamp });
      if (isLow)  swingLows.push ({ price: pivot.low,  index: i, timestamp: pivot.timestamp });
    }

    return { swingHighs, swingLows };
  }

  // ─────────────────────────────────────────
  // MARKET STRUCTURE — BOS / CHOCH
  // ─────────────────────────────────────────

  private static detectMarketStructureWithBOSCHOCH(
    candles: Candle[],
    swings: ReturnType<typeof ZoneEngine.findSwingPoints>
  ): MarketStructureResult {
    const { swingHighs, swingLows } = swings;
    let structure: MarketStructure = "ranging";
    const bosLevels:  number[] = [];
    const chochLevels: number[] = [];

    let lastHigh = -Infinity, lastLow = Infinity;

    for (const { price } of swingHighs) {
      if (price > lastHigh) {
        bosLevels.push(price);
        if      (structure === "bearish") { chochLevels.push(price); structure = "bullish"; }
        else if (structure === "ranging") { structure = "bullish"; }
        lastHigh = price;
      }
    }

    for (const { price } of swingLows) {
      if (price < lastLow) {
        bosLevels.push(price);
        if      (structure === "bullish") { chochLevels.push(price); structure = "bearish"; }
        else if (structure === "ranging") { structure = "bearish"; }
        lastLow = price;
      }
    }

    return {
      structure,
      bosLevels:   [...new Set(bosLevels)].sort((a, b) => b - a).slice(0, 10),
      chochLevels: [...new Set(chochLevels)].slice(-5),
      swingHighs,
      swingLows,
    };
  }

  // ─────────────────────────────────────────
  // FVG
  // ─────────────────────────────────────────

  private static detectFVGs(candles: Candle[]): Zone[] {
    const zones: Zone[] = [];
    const recent60 = candles.slice(-60);
    const avgBody  = recent60.reduce((s, c) => s + Math.abs(c.close - c.open), 0) / recent60.length;

    for (let i = 2; i < candles.length; i++) {
      const prev = candles[i - 2]!;
      const curr = candles[i - 1]!;
      const next = candles[i]!;

      if (next.low > prev.high && (next.low - prev.high) > avgBody * 0.4) {
        const hi = next.low, lo = prev.high;
        zones.push(this.createBaseZone({ type: "fvg", side: "bullish", priceLevel: (hi + lo) / 2, priceHigh: hi, priceLow: lo, startTime: curr.timestamp, reasons: ["Bullish FVG"] }));
      }

      if (next.high < prev.low && (prev.low - next.high) > avgBody * 0.4) {
        const hi = prev.low, lo = next.high;
        zones.push(this.createBaseZone({ type: "fvg", side: "bearish", priceLevel: (hi + lo) / 2, priceHigh: hi, priceLow: lo, startTime: curr.timestamp, reasons: ["Bearish FVG"] }));
      }
    }

    return this.deduplicateByPrice(zones, 12);
  }

  // ─────────────────────────────────────────
  // ORDER BLOCKS
  // ─────────────────────────────────────────

  private static detectOrderBlocks(candles: Candle[], structure: MarketStructureResult): Zone[] {
    const zones: Zone[] = [];

    for (const sl of structure.swingLows.slice(-8)) {
      const c  = candles[sl.index]!;
      const hi = Math.max(c.open, c.close);
      const lo = Math.min(c.open, c.close);
      const confirmed = candles.slice(sl.index + 1, sl.index + 6).some(nc => nc.close > c.high);
      if (!confirmed) continue;
      zones.push(this.createBaseZone({ type: "orderblock", side: "bullish", priceLevel: sl.price, priceHigh: hi, priceLow: lo, startTime: c.timestamp, reasons: ["Demand Order Block"], strength: 72 }));
    }

    for (const sh of structure.swingHighs.slice(-8)) {
      const c  = candles[sh.index]!;
      const hi = Math.max(c.open, c.close);
      const lo = Math.min(c.open, c.close);
      const confirmed = candles.slice(sh.index + 1, sh.index + 6).some(nc => nc.close < c.low);
      if (!confirmed) continue;
      zones.push(this.createBaseZone({ type: "orderblock", side: "bearish", priceLevel: sh.price, priceHigh: hi, priceLow: lo, startTime: c.timestamp, reasons: ["Supply Order Block"], strength: 72 }));
    }

    return this.deduplicateByPrice(zones, 10);
  }

  // ─────────────────────────────────────────
  // BREAKER BLOCKS
  // ─────────────────────────────────────────

  private static detectBreakerBlocks(candles: Candle[], structure: MarketStructureResult): Zone[] {
    const zones: Zone[] = [];

    if (structure.chochLevels.length > 0) {
      const lastChoch = structure.chochLevels[structure.chochLevels.length - 1]!;
      const side = structure.structure === "bullish" ? "bearish" : "bullish";
      const tol  = lastChoch * 0.0015;
      zones.push(this.createBaseZone({ type: "breaker", side, priceLevel: lastChoch, priceHigh: lastChoch + tol, priceLow: lastChoch - tol, startTime: Date.now(), reasons: ["Breaker Block — CHOCH Level"], strength: 68 }));
    }

    // Sweep-and-flip breakers
    for (const sl of structure.swingLows.slice(-5)) {
      const c     = candles[sl.index]!;
      const swept = candles.slice(sl.index + 1, sl.index + 10).some(nc => nc.close < c.low);
      if (swept && structure.structure === "bearish") {
        const hi = Math.max(c.open, c.close);
        const lo = Math.min(c.open, c.close);
        zones.push(this.createBaseZone({ type: "breaker", side: "bearish", priceLevel: sl.price, priceHigh: hi, priceLow: lo, startTime: c.timestamp, reasons: ["Bearish Breaker — Swept Demand"], strength: 65 }));
      }
    }

    for (const sh of structure.swingHighs.slice(-5)) {
      const c     = candles[sh.index]!;
      const swept = candles.slice(sh.index + 1, sh.index + 10).some(nc => nc.close > c.high);
      if (swept && structure.structure === "bullish") {
        const hi = Math.max(c.open, c.close);
        const lo = Math.min(c.open, c.close);
        zones.push(this.createBaseZone({ type: "breaker", side: "bullish", priceLevel: sh.price, priceHigh: hi, priceLow: lo, startTime: c.timestamp, reasons: ["Bullish Breaker — Swept Supply"], strength: 65 }));
      }
    }

    return zones.slice(0, 5);
  }

  // ─────────────────────────────────────────
  // LIQUIDITY ZONES — равные хаи / лои
  // ─────────────────────────────────────────

  private static detectLiquidityZones(candles: Candle[]): Zone[] {
    const zones: Zone[]   = [];
    const recent          = candles.slice(-60);
    const priceRange      = Math.max(...recent.map(c => c.high)) - Math.min(...recent.map(c => c.low));
    const tol             = priceRange * 0.002;

    // Группировка по уровням
    const highGroups: { price: number; count: number }[] = [];
    const lowGroups:  { price: number; count: number }[] = [];

    for (const c of recent) {
      const hg = highGroups.find(g => Math.abs(g.price - c.high) <= tol);
      if (hg) hg.count++; else highGroups.push({ price: c.high, count: 1 });

      const lg = lowGroups.find(g => Math.abs(g.price - c.low) <= tol);
      if (lg) lg.count++; else lowGroups.push({ price: c.low, count: 1 });
    }

    for (const g of highGroups.filter(g => g.count >= 2).sort((a, b) => b.count - a.count).slice(0, 3)) {
      zones.push(this.createBaseZone({ type: "liquidity", side: "bearish", priceLevel: g.price, priceHigh: g.price + tol, priceLow: g.price - tol, startTime: recent[0]!.timestamp, reasons: [`Equal Highs — ${g.count} touches`], strength: Math.min(85, 45 + g.count * 10) }));
    }

    for (const g of lowGroups.filter(g => g.count >= 2).sort((a, b) => b.count - a.count).slice(0, 3)) {
      zones.push(this.createBaseZone({ type: "liquidity", side: "bullish", priceLevel: g.price, priceHigh: g.price + tol, priceLow: g.price - tol, startTime: recent[0]!.timestamp, reasons: [`Equal Lows — ${g.count} touches`], strength: Math.min(85, 45 + g.count * 10) }));
    }

    return zones;
  }

  // ─────────────────────────────────────────
  // VOLUME PROFILE — настоящий гистограмм (50 бакетов)
  // ─────────────────────────────────────────

  static calculateVolumeProfile(candles: Candle[]): VolumeProfile {
    const lo      = Math.min(...candles.map(c => c.low));
    const hi      = Math.max(...candles.map(c => c.high));
    const range   = hi - lo;
    const BINS    = 50;
    const binSz   = range / BINS;
    const vol     = new Float64Array(BINS);

    for (const c of candles) {
      const v   = c.volume ?? Math.abs(c.close - c.open) * 1000;
      const mid = (c.high + c.low) / 2;
      const idx = Math.min(BINS - 1, Math.floor((mid - lo) / binSz));
      vol[idx] += v;
    }

    const maxVol = Math.max(...vol);
    const pocIdx = Array.from(vol).indexOf(maxVol);
    const poc    = lo + (pocIdx + 0.5) * binSz;

    // VAH / VAL — 70% объёма от POC
    const totalVol = Array.from(vol).reduce((s, v) => s + v, 0);
    const target   = totalVol * 0.70;
    let acc = 0, upper = pocIdx, lower = pocIdx;

    while (acc < target && (upper < BINS - 1 || lower > 0)) {
      const upV   = upper < BINS - 1 ? vol[upper + 1]! : 0;
      const downV = lower > 0        ? vol[lower - 1]! : 0;
      if (upper >= BINS - 1 || (lower > 0 && downV > upV)) { lower--; acc += downV; }
      else { upper++; acc += upV; }
    }

    const vah = lo + (upper + 1) * binSz;
    const val = lo + lower * binSz;

    const hvnThreshold = maxVol * 0.65;
    const highVolumeNodes = Array.from(vol)
      .map((v, i) => ({ v, price: lo + (i + 0.5) * binSz }))
      .filter(b => b.v >= hvnThreshold && Math.abs(b.price - poc) > binSz * 2)
      .map(b => b.price)
      .slice(0, 4);

    return { poc, vah, val, highVolumeNodes };
  }

  // ─────────────────────────────────────────
  // PREMIUM / DISCOUNT / EQUILIBRIUM
  // ─────────────────────────────────────────

  static analyzeRange(candles: Candle[], lookback = 100): RangeAnalysis {
    const recent = candles.slice(-lookback);
    const rangeHigh = Math.max(...recent.map(c => c.high));
    const rangeLow  = Math.min(...recent.map(c => c.low));
    const span      = rangeHigh - rangeLow;
    const eq        = rangeLow + span * 0.5;

    const lastClose = recent[recent.length - 1]!.close;
    const relPos    = (lastClose - rangeLow) / span;

    let currentBias: RangeAnalysis["currentBias"];
    if (relPos > 0.618)      currentBias = "premium";
    else if (relPos < 0.382) currentBias = "discount";
    else                     currentBias = "equilibrium";

    return {
      rangeHigh,
      rangeLow,
      equilibrium:     eq,
      premiumTop:      rangeHigh,
      premiumBottom:   eq,
      discountTop:     eq,
      discountBottom:  rangeLow,
      currentBias,
    };
  }

  // ─────────────────────────────────────────
  // DISPLACEMENT
  // ─────────────────────────────────────────

  static detectDisplacement(candles: Candle[], multiplier = 3): Displacement[] {
    const recent   = candles.slice(-80);
    const avgBody  = recent.reduce((s, c) => s + Math.abs(c.close - c.open), 0) / recent.length;
    const threshold = avgBody * multiplier;
    const result: Displacement[] = [];

    for (let i = 0; i < recent.length; i++) {
      const c    = recent[i]!;
      const body = Math.abs(c.close - c.open);
      if (body > threshold) {
        result.push({
          direction: c.close > c.open ? "bullish" : "bearish",
          magnitude: body / avgBody,
          candleIndex: i,
          timestamp: c.timestamp,
        });
      }
    }

    return result.slice(-5);
  }

  // ─────────────────────────────────────────
  // BACKTESTING
  // ─────────────────────────────────────────

  static backtestZones(
    zones:    Zone[],
    candles:  Candle[],
    targetRR = 2.0,
    slPct    = 0.002
  ): BacktestResult[] {
    const results: BacktestResult[] = [];

    for (const zone of zones) {
      const entry = zone.priceLevel;
      const sl    = zone.side === "bullish"
        ? entry * (1 - slPct)
        : entry * (1 + slPct);
      const risk  = Math.abs(entry - sl);
      const tp    = zone.side === "bullish"
        ? entry + risk * targetRR
        : entry - risk * targetRR;

      // Свечи ПОСЛЕ формирования зоны
      const afterIdx = candles.findIndex(c => c.timestamp > zone.startTime);
      if (afterIdx === -1) {
        results.push({ zoneId: zone.id, zoneType: zone.type, side: zone.side, triggered: false });
        continue;
      }

      const future = candles.slice(afterIdx);
      let triggered = false, triggerTime: number | undefined, triggerPrice: number | undefined;
      let outcome: BacktestResult["outcome"] = "open";
      let pipsGained = 0;

      for (const c of future) {
        // Вход в зону
        if (!triggered) {
          const touched = zone.side === "bullish"
            ? c.low <= entry && c.high >= entry
            : c.high >= entry && c.low <= entry;
          if (touched) {
            triggered    = true;
            triggerTime  = c.timestamp;
            triggerPrice = entry;
          }
          continue;
        }

        // Проверка SL / TP после входа
        if (zone.side === "bullish") {
          if (c.low <= sl)  { outcome = "loss"; pipsGained = Math.round((sl - entry) / entry * 10000); break; }
          if (c.high >= tp) { outcome = "win";  pipsGained = Math.round((tp - entry) / entry * 10000); break; }
        } else {
          if (c.high >= sl) { outcome = "loss"; pipsGained = Math.round((entry - sl) / entry * 10000); break; }
          if (c.low <= tp)  { outcome = "win";  pipsGained = Math.round((entry - tp) / entry * 10000); break; }
        }
      }

      results.push({
        zoneId:      zone.id,
        zoneType:    zone.type,
        side:        zone.side,
        triggered,
        triggerTime,
        triggerPrice,
        outcome:     triggered ? outcome : undefined,
        rMultiple:   triggered && outcome === "win" ? targetRR : triggered && outcome === "loss" ? -1 : undefined,
        pipsGained:  triggered ? pipsGained : undefined,
      });
    }

    return results;
  }

  // ─────────────────────────────────────────
  // ENRICH + GLOBAL MITIGATION CHECK
  // ─────────────────────────────────────────

  private static enrichZoneAndCheckMitigation(
    zone:      Zone,
    candles:   Candle[],
    structure: MarketStructureResult,
    vp:        VolumeProfile,
    session:   SessionInfo,
    killZones: string[]
  ): Zone {
    let confluence = 0;
    const reasons  = [...zone.reasons];

    if (killZones.length > 0) {
      confluence += 25;
      reasons.push(`Kill Zone: ${killZones.join(", ")}`);
    }

    if (
      (structure.structure === "bullish" && zone.side === "bullish") ||
      (structure.structure === "bearish" && zone.side === "bearish")
    ) {
      confluence += 22;
      reasons.push("HTF Structure Alignment");
    }

    if (Math.abs(zone.priceLevel - vp.poc) / vp.poc < 0.01) {
      confluence += 18; reasons.push("Near POC");
    } else if (Math.abs(zone.priceLevel - vp.vah) / vp.vah < 0.005) {
      confluence += 10; reasons.push("Near VAH");
    } else if (Math.abs(zone.priceLevel - vp.val) / vp.val < 0.005) {
      confluence += 10; reasons.push("Near VAL");
    }
    for (const hvn of vp.highVolumeNodes) {
      if (Math.abs(zone.priceLevel - hvn) / zone.priceLevel < 0.002) {
        confluence += 7; reasons.push("HVN Confluence"); break;
      }
    }

    if (structure.chochLevels.some(c => Math.abs(zone.priceLevel - c) / zone.priceLevel < 0.003)) {
      confluence += 20; reasons.push("CHOCH Confluence");
    } else if (structure.bosLevels.some(b => Math.abs(zone.priceLevel - b) / zone.priceLevel < 0.003)) {
      confluence += 12; reasons.push("BOS Confluence");
    }

    // Psychological level (round number)
    const rounded = Math.round(zone.priceLevel / 0.01) * 0.01;
    if (Math.abs(zone.priceLevel - rounded) / zone.priceLevel < 0.0005) {
      confluence += 8; reasons.push("Psychological Level");
    }

    if (session.isActive) { confluence += 5; reasons.push(`${session.name} Session`); }

    // ─── Глобальный mitigation check (все свечи после формирования зоны) ───
    const afterIdx = candles.findIndex(c => c.timestamp > zone.startTime);
    const checkCandles = afterIdx >= 0 ? candles.slice(afterIdx) : candles.slice(-40);

    let mitigated        = false;
    let mitigationTime: number | undefined;
    let mitigationPrice: number | undefined;

    for (const c of checkCandles) {
      const touched = zone.side === "bullish"
        ? c.low  <= zone.priceLevel
        : c.high >= zone.priceLevel;
      if (touched) {
        mitigated       = true;
        mitigationTime  = c.timestamp;
        mitigationPrice = zone.side === "bullish" ? c.low : c.high;
        break;
      }
    }

    if (mitigated) reasons.push("Zone Mitigated");

    return {
      ...zone,
      confluenceScore: Math.min(98, Math.round(confluence)),
      probability:     Math.min(95, Math.round(zone.probability + confluence * 0.65)),
      strength:        Math.min(95, Math.round(zone.strength    + confluence * 0.45)),
      reasons,
      session:         session.name,
      mitigated,
      ...(mitigationTime  !== undefined ? { mitigationTime  } : {}),
      ...(mitigationPrice !== undefined ? { mitigationPrice } : {}),
    };
  }

  // ─────────────────────────────────────────
  // FILTER
  // ─────────────────────────────────────────

  private static filterSignificantZones(zones: Zone[]): Zone[] {
    return zones
      .filter(z => z.confluenceScore >= 38 && !z.mitigated)
      .sort((a, b) => b.confluenceScore - a.confluenceScore)
      .slice(0, 25);
  }

  // ─────────────────────────────────────────
  // CREATE BASE ZONE — один чистый объект-параметр
  // ─────────────────────────────────────────

  private static createBaseZone(opts: {
    type:       Zone["type"];
    side:       Zone["side"];
    priceLevel: number;
    priceHigh?: number;
    priceLow?:  number;
    startTime:  number;
    reasons:    string[];
    strength?:  number;
  }): Zone {
    const { type, side, priceLevel, priceHigh, priceLow, startTime, reasons, strength = 65 } = opts;
    return {
      id:             `${type}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      type, side, priceLevel, priceHigh, priceLow, strength,
      probability:    52,
      startTime,
      mitigated:      false,
      confluenceScore: 0,
      reasons,
    };
  }

  private static deduplicateByPrice(zones: Zone[], max: number): Zone[] {
    const out: Zone[] = [];
    const sorted = [...zones].sort((a, b) => b.strength - a.strength);
    for (const z of sorted) {
      const dup = out.some(f =>
        f.side === z.side && f.type === z.type &&
        Math.abs(f.priceLevel - z.priceLevel) / z.priceLevel < 0.002
      );
      if (!dup) { out.push(z); if (out.length >= max) break; }
    }
    return out;
  }

  // ─────────────────────────────────────────
  // SESSION / KILL ZONE HELPERS
  // ─────────────────────────────────────────

  static getCurrentSession(): SessionInfo {
    const h = new Date().getUTCHours();
    if (h >= 7  && h < 10) return { name: "London Open",  isActive: true };
    if (h >= 10 && h < 12) return { name: "London",       isActive: true };
    if (h >= 12 && h < 17) return { name: "New York",     isActive: true };
    if (h >= 0  && h < 2)  return { name: "Asian Open",   isActive: true };
    if (h >= 2  && h < 7)  return { name: "Asian",        isActive: true };
    return { name: "Off Hours", isActive: false };
  }

  static getActiveKillZones(): string[] {
    const h = new Date().getUTCHours();
    return this.KILL_ZONES.filter(kz => h >= kz.start && h <= kz.end).map(kz => kz.name);
  }

  static getKillZones(): KillZoneInfo[] {
    const h = new Date().getUTCHours();
    return this.KILL_ZONES.map(kz => ({
      name: kz.name,
      active: h >= kz.start && h <= kz.end,
      utcRange: kz.utcRange,
    }));
  }

  // ─────────────────────────────────────────
  // TRADING SIGNALS FROM ZONES
  // ─────────────────────────────────────────

  static generateTradingSignals(
    symbol:       string,
    zones:        Zone[],
    currentPrice: number,
    pipSize       = 0.0001
  ): TradingSignal[] {
    // JPY pairs use 0.01 pip size
    const ps = symbol.toUpperCase().includes("JPY") ? 0.01 : pipSize;
    const results: TradingSignal[] = [];

    for (const zone of zones) {
      if (zone.mitigated) continue;

      const entry = zone.priceLevel;
      const hi    = zone.priceHigh ?? entry * 1.0015;
      const lo    = zone.priceLow  ?? entry * 0.9985;
      const range = hi - lo;

      // SL beyond the zone boundary
      const sl = zone.side === "bullish"
        ? lo - range * 0.5
        : hi + range * 0.5;
      const risk = Math.abs(entry - sl);
      if (risk < 1e-8) continue;

      // TP1 = 2R, TP2 = 3R
      const tp1 = zone.side === "bullish" ? entry + risk * 2 : entry - risk * 2;
      const tp2 = zone.side === "bullish" ? entry + risk * 3 : entry - risk * 3;
      const rr  = Math.abs(tp1 - entry) / risk;

      const distancePips = Math.abs(currentPrice - entry) / ps;
      if (distancePips > 200) continue; // too far away

      const confidence = Math.min(95, Math.round(zone.confluenceScore * 0.7 + zone.probability * 0.3));

      results.push({
        id:                 `sig-${zone.id}`,
        symbol,
        direction:          zone.side === "bullish" ? "BUY" : "SELL",
        zone,
        entry:              Math.round(entry * 100000) / 100000,
        stopLoss:           Math.round(sl    * 100000) / 100000,
        takeProfit1:        Math.round(tp1   * 100000) / 100000,
        takeProfit2:        Math.round(tp2   * 100000) / 100000,
        riskReward:         Math.round(rr * 10) / 10,
        confidence,
        pipDistanceToEntry: Math.round(distancePips),
        session:            zone.session,
        reasons:            zone.reasons,
      });
    }

    return results.sort((a, b) => b.confidence - a.confidence).slice(0, 10);
  }

  // ─────────────────────────────────────────
  // PINESCRIPT EXPORT — TradingView v5
  // ─────────────────────────────────────────

  static toPineScript(zones: Zone[], symbol = "SYMBOL"): string {
    const ts = new Date().toUTCString();
    const boxes = zones.map((z, i) => {
      const hi  = (z.priceHigh ?? z.priceLevel * 1.001).toFixed(5);
      const lo  = (z.priceLow  ?? z.priceLevel * 0.999).toFixed(5);
      const mid = ((Number(hi) + Number(lo)) / 2).toFixed(5);
      const col = z.side === "bullish"
        ? "color.new(color.teal,  80)"
        : "color.new(color.red,   80)";
      const brd = z.side === "bullish"
        ? "color.new(color.teal,  20)"
        : "color.new(color.red,   20)";
      const txt = z.side === "bullish"
        ? "color.teal"
        : "color.red";
      const label = `${z.type.toUpperCase()} ${Math.round(z.probability)}%`;
      return [
        `    box.new(bar_index - 60, ${hi}, bar_index + 5, ${lo}, bgcolor=${col}, border_color=${brd}, border_width=1)`,
        `    label.new(bar_index - 30, ${mid}, "${label}", style=label.style_none, textcolor=${txt}, size=size.tiny)`,
      ].join("\n");
    }).join("\n");

    return [
      `//@version=5`,
      `// ════════════════════════════════════════════════════════`,
      `// Zone Engine Export  |  ${symbol}  |  ${ts}`,
      `// Generated by Forex Zone Trader — github.com/your-repo`,
      `// ════════════════════════════════════════════════════════`,
      `indicator("Zone Engine — ${symbol}", overlay=true, max_boxes_count=500, max_labels_count=500)`,
      ``,
      `if barstate.islast`,
      boxes,
    ].join("\n");
  }

  // ─────────────────────────────────────────
  // HIGHER TIMEFRAME BIAS
  // ─────────────────────────────────────────

  static getHTFBias(symbol: string): HTFBias {
    const getStructure = (tf: Timeframe): MarketStructure => {
      const count   = tf === "D1" ? 200 : tf === "H4" ? 150 : 120;
      const candles = this.generateDemoCandles(symbol, count, undefined, tf);
      const swings  = this.findSwingPoints(candles);
      return this.detectMarketStructureWithBOSCHOCH(candles, swings).structure;
    };

    const d1 = getStructure("D1");
    const h4 = getStructure("H4");
    const h1 = getStructure("H1");

    const votes     = [d1, h4, h1];
    const bullCount = votes.filter(v => v === "bullish").length;
    const bearCount = votes.filter(v => v === "bearish").length;

    const bias: MarketStructure =
      bullCount > bearCount ? "bullish" :
      bearCount > bullCount ? "bearish" : "ranging";

    const confidence = Math.round((Math.max(bullCount, bearCount) / 3) * 100);

    return { d1, h4, h1, bias, confidence };
  }

  // ─────────────────────────────────────────
  // DEMO CANDLE GENERATOR
  // ─────────────────────────────────────────

  private static readonly BASE_PRICES: Record<string, number> = {
    EURUSD: 1.0867, GBPUSD: 1.2733, USDJPY: 149.267,
    USDCAD: 1.3627, USDCHF: 0.8987, AUDUSD: 0.6455,
    NZDUSD: 0.6045, EURGBP: 0.8535, AUDJPY: 96.35,
    GBPJPY: 190.10, EURJPY: 162.20, CADJPY: 109.55,
    XAUUSD: 2348.0, XAGUSD: 27.45,  BTCUSD: 67200.0, ETHUSD: 3520.0,
  };

  private static readonly TF_INTERVAL_MS: Record<string, number> = {
    M1: 60_000, M5: 300_000, M15: 900_000,
    H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
  };

  static generateDemoCandles(
    symbol   = "EURUSD",
    count    = 150,
    overrideBasePrice?: number,
    timeframe: Timeframe = "H4"
  ): Candle[] {
    const sym = symbol.toUpperCase();
    const base =
      overrideBasePrice ??
      this.BASE_PRICES[sym] ??
      (sym.includes("JPY") ? 140 : sym.includes("BTC") ? 67000 : sym.includes("XAU") ? 2348 : 1.085);

    const intervalMs = this.TF_INTERVAL_MS[timeframe] ?? 14_400_000;
    const tfScale    = Math.sqrt(intervalMs / 14_400_000);
    const volatility = base * 0.002 * tfScale;

    const candles: Candle[] = [];
    let price     = base;
    let timestamp = Date.now() - count * intervalMs;
    let trend     = 0;

    for (let i = 0; i < count; i++) {
      if (i % 20 === 0) trend = (Math.random() - 0.5) * 0.4;
      const open  = price;
      const chg   = (Math.random() - 0.5) * volatility * 2 + trend * volatility;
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
