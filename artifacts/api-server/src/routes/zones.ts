import { Router, type IRouter } from "express";
import ZoneEngine from "../services/zone-engine";
import type { Candle, Timeframe } from "../services/zone-engine";

const router: IRouter = Router();

router.post("/zones/calculate", (req, res) => {
  try {
    const { symbol, timeframe, candles } = req.body as {
      symbol: string;
      timeframe: Timeframe;
      candles: Candle[];
    };

    if (!symbol || !timeframe || !Array.isArray(candles)) {
      res.status(400).json({ error: "Missing required fields: symbol, timeframe, candles" });
      return;
    }

    if (candles.length < 100) {
      res.status(400).json({ error: "Minimum 100 candles required for analysis" });
      return;
    }

    const startTime = Date.now();
    const zones     = ZoneEngine.calculateZones(symbol, candles, timeframe);

    res.json({
      symbol,
      timeframe,
      zones,
      session:     ZoneEngine.getCurrentSession(),
      killZones:   ZoneEngine.getKillZones(),
      analysisTime: Date.now() - startTime,
      candleCount:  candles.length,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message ?? "Zone calculation failed" });
  }
});

router.get("/zones/sessions", (_req, res) => {
  const h = new Date().getUTCHours();

  const sessions = [
    { name: "London",  utcRange: "8:00 - 10:00 UTC",  isActive: h >= 8  && h < 10, pairs: ["EURUSD", "GBPUSD", "EURGBP"] },
    { name: "New York",utcRange: "13:00 - 15:00 UTC", isActive: h >= 13 && h < 15, pairs: ["EURUSD", "GBPUSD", "USDCAD"] },
    { name: "Tokyo",   utcRange: "0:00 - 2:00 UTC",   isActive: h >= 0  && h < 2,  pairs: ["USDJPY", "AUDUSD", "NZDUSD"] },
    { name: "Sydney",  utcRange: "21:00 - 23:00 UTC", isActive: h >= 21 && h < 23, pairs: ["AUDUSD", "NZDUSD", "AUDJPY"] },
  ];

  res.json({
    sessions,
    currentSession: sessions.find(s => s.isActive)?.name ?? "Off Hours",
    killZones: ZoneEngine.getKillZones(),
  });
});

router.get("/zones/analyze", (req, res) => {
  try {
    const symbol    = typeof req.query["symbol"]    === "string" ? req.query["symbol"].toUpperCase() : "EURUSD";
    const timeframe = (typeof req.query["timeframe"] === "string" ? req.query["timeframe"] : "H4") as Timeframe;
    const count     = Math.min(500, Math.max(100, parseInt(String(req.query["count"] ?? "150"), 10)));

    const candles   = ZoneEngine.generateDemoCandles(symbol, count, undefined, timeframe);
    const startTime = Date.now();
    const zones     = ZoneEngine.calculateZones(symbol, candles, timeframe);

    res.json({
      symbol,
      timeframe,
      zones,
      session:      ZoneEngine.getCurrentSession(),
      killZones:    ZoneEngine.getKillZones(),
      analysisTime: Date.now() - startTime,
      candleCount:  candles.length,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message ?? "Analysis failed" });
  }
});

router.get("/zones/demo", (_req, res) => {
  try {
    const symbol    = "EURUSD";
    const timeframe: Timeframe = "H4";
    const candles   = ZoneEngine.generateDemoCandles(symbol, 150);
    const startTime = Date.now();
    const zones     = ZoneEngine.calculateZones(symbol, candles, timeframe);

    res.json({
      symbol,
      timeframe,
      zones,
      session:      ZoneEngine.getCurrentSession(),
      killZones:    ZoneEngine.getKillZones(),
      analysisTime: Date.now() - startTime,
      candleCount:  candles.length,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message ?? "Demo analysis failed" });
  }
});

export default router;
