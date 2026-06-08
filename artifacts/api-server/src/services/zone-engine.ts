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

export interface MarketStructureResult {
  structure: MarketStructure;
  bosLevels: number[];
  chochLevels: number[];
  swingHighs: { price: number; index: number }[];
  swingLows: { price: number; index: number }[];
}

export interface VolumeProfile {
  poc: number;
  vah: number;
  val: number;
  highVolumeNodes: number[];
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

export class ZoneEngine {
  private static readonly KILL_ZONES = [
    { name: "London Open",  start: 7,  end: 10, utcRange: "07:00–10:00 UTC" },
    { name: "NY Open",      start: 12, end: 15, utcRange: "12:00–15:00 UTC" },
    { name: "London Close", start: 15, end: 17, utcRange: "15:00–17:00 UTC" },
    { name: "NY Close",     start: 20, end: 23, utcRange: "20:00–23:00 UTC" },
  ];

  /**
   * Главная функция расчёта зон — возвращает Zone[]
   */
  static calculateZones(
    symbol: string,
    candles: Candle[],
    timeframe: Timeframe = "H4"
  ): Zone[] {
    if (candles.length < 80) {
      throw new Error("Недостаточно данных для анализа (минимум 80 свечей)");
    }

    const currentSession  = this.getCurrentSession();
    const activeKillZones = this.getActiveKillZones();

    // 1. Кэшируем swing points (важно для производительности)
    const swings = this.findSwingPoints(candles);

    // 2. Структура рынка + BOS/CHOCH
    const structure = this.detectMarketStructureWithBOSCHOCH(candles, swings);

    // 3. Генерация всех зон
    let zones: Zone[] = [
      ...this.detectFVGs(candles),
      ...this.detectOrderBlocks(candles, structure),
      ...this.detectBreakerBlocks(candles, structure),
      ...this.detectLiquidityZones(candles),
    ];

    // 4. Volume Profile
    const volumeProfile = this.calculateVolumeProfile(candles);

    // 5. Обогащение + проверка mitigation
    zones = zones.map(zone =>
      this.enrichZoneAndCheckMitigation(zone, candles, structure, volumeProfile, currentSession, activeKillZones)
    );

    // 6. Финальная фильтрация и сортировка
    return this.filterSignificantZones(zones);
  }

  // ─────────────────────────────────────────
  // SWING POINTS
  // ─────────────────────────────────────────

  private static findSwingPoints(candles: Candle[]) {
    const left = 5, right = 5;
    const swingHighs: { price: number; index: number }[] = [];
    const swingLows:  { price: number; index: number }[] = [];

    for (let i = left; i < candles.length - right; i++) {
      const window = candles.slice(i - left, i + right + 1);
      const isHigh = candles[i]!.high === Math.max(...window.map(c => c.high));
      const isLow  = candles[i]!.low  === Math.min(...window.map(c => c.low));

      if (isHigh) swingHighs.push({ price: candles[i]!.high, index: i });
      if (isLow)  swingLows.push({ price: candles[i]!.low,  index: i });
    }

    return { swingHighs, swingLows };
  }

  // ─────────────────────────────────────────
  // СТРУКТУРА РЫНКА — BOS / CHOCH
  // ─────────────────────────────────────────

  private static detectMarketStructureWithBOSCHOCH(
    candles: Candle[],
    swings: ReturnType<typeof ZoneEngine.findSwingPoints>
  ): MarketStructureResult {
    const { swingHighs, swingLows } = swings;
    let structure: MarketStructure = "ranging";
    const bosLevels:  number[] = [];
    const chochLevels: number[] = [];

    let lastHigh = -Infinity;
    let lastLow  = Infinity;

    for (const { price } of swingHighs) {
      if (price > lastHigh) {
        bosLevels.push(price);
        if (structure === "bearish") {
          chochLevels.push(price);
          structure = "bullish";
        } else if (structure === "ranging") {
          structure = "bullish";
        }
        lastHigh = price;
      }
    }

    for (const { price } of swingLows) {
      if (price < lastLow) {
        bosLevels.push(price);
        if (structure === "bullish") {
          chochLevels.push(price);
          structure = "bearish";
        } else if (structure === "ranging") {
          structure = "bearish";
        }
        lastLow = price;
      }
    }

    return {
      structure,
      bosLevels:   [...new Set(bosLevels)].sort((a, b) => b - a),
      chochLevels: [...new Set(chochLevels)],
      swingHighs,
      swingLows,
    };
  }

  // ─────────────────────────────────────────
  // FVG — FAIR VALUE GAPS
  // ─────────────────────────────────────────

  private static detectFVGs(candles: Candle[]): Zone[] {
    const zones: Zone[] = [];
    const recentCandles = candles.slice(-60);
    const avgBody = recentCandles.reduce((sum, c) => sum + Math.abs(c.close - c.open), 0) / recentCandles.length;

    for (let i = 2; i < candles.length; i++) {
      const prev = candles[i - 2]!;
      const curr = candles[i - 1]!;

      if (prev.high < curr.low && (curr.low - prev.high) > avgBody * 0.4) {
        const mid = (prev.high + curr.low) / 2;
        zones.push(this.createBaseZone("fvg", "bullish", mid, curr.timestamp, ["Bullish FVG"],
          prev.high, curr.low));
      }

      if (prev.low > curr.high && (prev.low - curr.high) > avgBody * 0.4) {
        const mid = (prev.low + curr.high) / 2;
        zones.push(this.createBaseZone("fvg", "bearish", mid, curr.timestamp, ["Bearish FVG"],
          prev.low, curr.high));
      }
    }
    return zones;
  }

  // ─────────────────────────────────────────
  // ORDER BLOCKS
  // ─────────────────────────────────────────

  private static detectOrderBlocks(candles: Candle[], structure: MarketStructureResult): Zone[] {
    const zones: Zone[] = [];

    structure.swingLows.slice(-8).forEach(s => {
      const c = candles[s.index]!;
      const hi = Math.max(c.open, c.close);
      const lo = Math.min(c.open, c.close);
      zones.push(this.createBaseZone("orderblock", "bullish", s.price, c.timestamp,
        ["Demand Order Block"], hi, lo));
    });

    structure.swingHighs.slice(-8).forEach(s => {
      const c = candles[s.index]!;
      const hi = Math.max(c.open, c.close);
      const lo = Math.min(c.open, c.close);
      zones.push(this.createBaseZone("orderblock", "bearish", s.price, c.timestamp,
        ["Supply Order Block"], hi, lo));
    });

    return zones;
  }

  // ─────────────────────────────────────────
  // BREAKER BLOCKS
  // ─────────────────────────────────────────

  private static detectBreakerBlocks(candles: Candle[], structure: MarketStructureResult): Zone[] {
    const zones: Zone[] = [];
    if (structure.chochLevels.length > 0) {
      const lastChoch = structure.chochLevels[structure.chochLevels.length - 1]!;
      const side = structure.structure === "bullish" ? "bearish" : "bullish";
      zones.push(this.createBaseZone("breaker", side, lastChoch, Date.now(), ["Breaker Block"],
        lastChoch * 1.001, lastChoch * 0.999));
    }
    return zones;
  }

  // ─────────────────────────────────────────
  // LIQUIDITY ZONES — равные хаи / лои
  // ─────────────────────────────────────────

  private static detectLiquidityZones(candles: Candle[]): Zone[] {
    const recent  = candles.slice(-50);
    const highest = Math.max(...recent.map(c => c.high));
    const lowest  = Math.min(...recent.map(c => c.low));
    const tol     = (highest - lowest) * 0.001;

    return [
      this.createBaseZone("liquidity", "bearish", highest, Date.now() - 86_400_000,
        ["Equal Highs Liquidity"], highest + tol, highest - tol),
      this.createBaseZone("liquidity", "bullish",  lowest,  Date.now() - 86_400_000,
        ["Equal Lows Liquidity"],  lowest  + tol, lowest  - tol),
    ];
  }

  // ─────────────────────────────────────────
  // VOLUME PROFILE
  // ─────────────────────────────────────────

  static calculateVolumeProfile(candles: Candle[]): VolumeProfile {
    const prices = candles.flatMap(c => [c.high, c.low, (c.high + c.low) / 2]);
    const sorted = [...prices].sort((a, b) => a - b);
    const poc    = sorted[Math.floor(sorted.length * 0.5)]!;

    return {
      poc,
      vah: poc * 1.012,
      val: poc * 0.988,
      highVolumeNodes: [poc],
    };
  }

  // ─────────────────────────────────────────
  // ОБОГАЩЕНИЕ + MITIGATION CHECK
  // ─────────────────────────────────────────

  private static enrichZoneAndCheckMitigation(
    zone: Zone,
    candles: Candle[],
    structure: MarketStructureResult,
    vp: VolumeProfile,
    session: SessionInfo,
    killZones: string[]
  ): Zone {
    let confluence = 0;
    const reasons  = [...zone.reasons];

    // Kill Zones
    if (killZones.length > 0) {
      confluence += 25;
      reasons.push(`Kill Zone: ${killZones.join(", ")}`);
    }

    // Структура рынка
    if (
      (structure.structure === "bullish" && zone.side === "bullish") ||
      (structure.structure === "bearish" && zone.side === "bearish")
    ) {
      confluence += 22;
      reasons.push("HTF Structure Alignment");
    }

    // Volume Profile
    if (Math.abs(zone.priceLevel - vp.poc) / vp.poc < 0.01) {
      confluence += 18;
      reasons.push("Near POC");
    }

    // BOS / CHOCH близость
    const nearChoch = structure.chochLevels.some(c => Math.abs(zone.priceLevel - c) / zone.priceLevel < 0.003);
    const nearBos   = structure.bosLevels.some(b => Math.abs(zone.priceLevel - b) / zone.priceLevel < 0.003);
    if (nearChoch) { confluence += 20; reasons.push("CHOCH Confluence"); }
    else if (nearBos) { confluence += 12; reasons.push("BOS Confluence"); }

    // Сессия
    if (session.isActive) { confluence += 5; reasons.push(`${session.name} Session Active`); }

    // Mitigation Check — последние 40 свечей
    const recentCandles = candles.slice(-40);
    const isMitigated   = zone.side === "bullish"
      ? recentCandles.some(c => c.low  <= zone.priceLevel)
      : recentCandles.some(c => c.high >= zone.priceLevel);

    let mitigationTime: number | undefined;
    if (isMitigated) {
      mitigationTime = recentCandles[recentCandles.length - 1]!.timestamp;
      reasons.push("Zone Mitigated");
    }

    return {
      ...zone,
      confluenceScore: Math.min(98, Math.round(confluence)),
      probability:     Math.min(95, Math.round(zone.probability + confluence * 0.65)),
      strength:        Math.min(95, Math.round(zone.strength    + confluence * 0.45)),
      reasons,
      session: session.name,
      mitigated: isMitigated,
      ...(mitigationTime !== undefined ? { mitigationTime } : {}),
    };
  }

  // ─────────────────────────────────────────
  // ФИЛЬТРАЦИЯ
  // ─────────────────────────────────────────

  private static filterSignificantZones(zones: Zone[]): Zone[] {
    return zones
      .filter(z => z.confluenceScore >= 38 && !z.mitigated)
      .sort((a, b) => b.confluenceScore - a.confluenceScore)
      .slice(0, 25);
  }

  // ─────────────────────────────────────────
  // УТИЛИТЫ
  // ─────────────────────────────────────────

  private static createBaseZone(
    type: Zone["type"],
    side: Zone["side"],
    price: number,
    time: number,
    reasons: string[],
    priceHigh?: number,
    priceLow?: number,
    strength = 65
  ): Zone {
    return {
      id: `${type}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      type,
      side,
      priceLevel: price,
      priceHigh,
      priceLow,
      strength,
      probability: 52,
      startTime: time,
      mitigated: false,
      confluenceScore: 0,
      reasons,
    };
  }

  static getCurrentSession(): SessionInfo {
    const hour = new Date().getUTCHours();
    if (hour >= 7  && hour < 10) return { name: "London Open",  isActive: true };
    if (hour >= 10 && hour < 12) return { name: "London",       isActive: true };
    if (hour >= 12 && hour < 17) return { name: "New York",     isActive: true };
    if (hour >= 0  && hour < 2)  return { name: "Asian Open",   isActive: true };
    if (hour >= 2  && hour < 7)  return { name: "Asian",        isActive: true };
    return { name: "Off Hours", isActive: false };
  }

  static getActiveKillZones(): string[] {
    const hour = new Date().getUTCHours();
    return this.KILL_ZONES
      .filter(kz => hour >= kz.start && hour <= kz.end)
      .map(kz => kz.name);
  }

  static getKillZones(): KillZoneInfo[] {
    const hour = new Date().getUTCHours();
    return this.KILL_ZONES.map(kz => ({
      name: kz.name,
      active: hour >= kz.start && hour <= kz.end,
      utcRange: kz.utcRange,
    }));
  }

  // ─────────────────────────────────────────
  // ГЕНЕРАТОР ДЕМО-СВЕЧЕЙ
  // ─────────────────────────────────────────

  private static readonly SYMBOL_BASE_PRICES: Record<string, number> = {
    EURUSD: 1.0867, GBPUSD: 1.2733, USDJPY: 149.267,
    USDCAD: 1.3627, USDCHF: 0.8987, AUDUSD: 0.6455,
    NZDUSD: 0.6045, EURGBP: 0.8535, AUDJPY: 96.35,
    GBPJPY: 190.10, EURJPY: 162.20, CADJPY: 109.55,
    XAUUSD: 2348.0, XAGUSD: 27.45,  BTCUSD: 67200.0, ETHUSD: 3520.0,
  };

  private static readonly TIMEFRAME_INTERVAL_MS: Record<string, number> = {
    M1: 60_000, M5: 300_000, M15: 900_000,
    H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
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

    const intervalMs    = this.TIMEFRAME_INTERVAL_MS[timeframe] ?? 14_400_000;
    const tfScale       = Math.sqrt(intervalMs / 14_400_000);
    const volatility    = basePrice * 0.002 * tfScale;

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
