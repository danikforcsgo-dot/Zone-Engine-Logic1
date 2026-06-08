import { Router } from "express";
import { getPriceEntry } from "../services/price-feed";

const router = Router();

let signals = [
  {
    id: "s1", symbol: "EURUSD", direction: "SELL" as const, status: "Active" as const,
    session: "London", timeframe: "M15",
    entry: 1.15400, stopLoss: 1.15720, takeProfit1: 1.14600,
    confidence: 88, rr: 2.5,
    description: "M15 Supply zone | BOS confirmed on M15 | HTF D1 bearish | Kill Zone: London Open | Probability: 88%",
  },
  {
    id: "s2", symbol: "GBPUSD", direction: "SELL" as const, status: "Active" as const,
    session: "London", timeframe: "M15",
    entry: 1.33800, stopLoss: 1.34150, takeProfit1: 1.32950,
    confidence: 85, rr: 2.4,
    description: "M15 Supply zone | HTF H4 confluence | Strength: 82 | CHOCH detected | Probability: 85%",
  },
  {
    id: "s3", symbol: "USDJPY", direction: "BUY" as const, status: "Active" as const,
    session: "Tokyo", timeframe: "M15",
    entry: 160.050, stopLoss: 159.680, takeProfit1: 160.900,
    confidence: 82, rr: 2.3,
    description: "M15 Demand zone at 160.00 round level | Tokyo session | BOS bullish | Probability: 82%",
  },
  {
    id: "s4", symbol: "USDCAD", direction: "SELL" as const, status: "Active" as const,
    session: "New York", timeframe: "M15",
    entry: 1.39750, stopLoss: 1.40100, takeProfit1: 1.38900,
    confidence: 86, rr: 2.4,
    description: "M15 Supply zone | HTF H4 bearish OB | NY Open Kill Zone | POC at 1.3980 | Probability: 86%",
  },
  {
    id: "s5", symbol: "AUDUSD", direction: "BUY" as const, status: "Active" as const,
    session: "Sydney", timeframe: "M15",
    entry: 0.70150, stopLoss: 0.69840, takeProfit1: 0.70920,
    confidence: 80, rr: 2.5,
    description: "M15 Demand zone | Sydney session | Equal lows swept | FVG filled | Probability: 80%",
  },
  {
    id: "s6", symbol: "EURUSD", direction: "BUY" as const, status: "Active" as const,
    session: "London", timeframe: "M15",
    entry: 1.14800, stopLoss: 1.14450, takeProfit1: 1.15600,
    confidence: 83, rr: 2.3,
    description: "M15 Demand zone | Bullish BOS | POC confluence | Breaker block support | Probability: 83%",
  },
];

router.get("/", (_req, res) => {
  const result = signals.map(s => ({
    ...s,
    currentPrice: getPriceEntry(s.symbol).price,
  }));
  res.json(result);
});

router.patch("/:id/cancel", (req, res) => {
  const signal = signals.find(s => s.id === req.params["id"]);
  if (!signal) {
    res.status(404).json({ error: "Signal not found" });
    return;
  }
  (signal as any).status = "Cancelled";
  res.json({ ...signal, currentPrice: getPriceEntry(signal.symbol).price });
});

export default router;
