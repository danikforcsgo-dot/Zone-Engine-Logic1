import { Router } from "express";
import { getPriceEntry } from "../services/price-feed";

const router = Router();

let alerts = [
  {
    id: "a1", symbol: "EURUSD", type: "zone entry" as const,
    price: 1.15400,
    description: "EURUSD M15 supply zone 1.1535-1.1550. Watch for M15 rejection candle + BOS break for SELL.",
    active: true,
  },
  {
    id: "a2", symbol: "GBPUSD", type: "price reach" as const,
    price: 1.32900,
    description: "GBPUSD M15 demand zone 1.3280-1.3300. Potential BUY — HTF D1 structure bullish.",
    active: true,
  },
  {
    id: "a3", symbol: "USDJPY", type: "bias change" as const,
    price: 160.500,
    description: "USDJPY break above 160.50 signals bullish continuation. Watch for M15 retest as demand.",
    active: true,
  },
  {
    id: "a4", symbol: "AUDUSD", type: "signal trigger" as const,
    price: 0.70800,
    description: "AUDUSD approaching M15 supply zone 0.7075-0.7090. SELL signal will trigger on confirmation.",
    active: true,
  },
];

router.get("/", (_req, res) => {
  const result = alerts.map(a => ({
    ...a,
    currentPrice: getPriceEntry(a.symbol).price,
  }));
  res.json(result);
});

router.post("/", (req, res) => {
  const body = req.body;
  const alert = {
    id: `a${Date.now()}`,
    symbol: body.symbol,
    type: body.type,
    price: body.price,
    description: body.description,
    active: true,
  };
  alerts.push(alert);
  res.status(201).json({ ...alert, currentPrice: getPriceEntry(alert.symbol).price });
});

router.patch("/:id", (req, res) => {
  const alert = alerts.find(a => a.id === req.params["id"]);
  if (!alert) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (typeof req.body.active === "boolean") {
    alert.active = req.body.active;
  }
  res.json({ ...alert, currentPrice: getPriceEntry(alert.symbol).price });
});

router.delete("/:id", (req, res) => {
  const idx = alerts.findIndex(a => a.id === req.params["id"]);
  if (idx === -1) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  alerts.splice(idx, 1);
  res.status(204).send();
});

export default router;
