import { Router } from "express";

const router = Router();

let entries = [
  {
    id: "j1", symbol: "EURUSD", direction: "Sell" as const, session: "London",
    outcome: "WIN" as const, entry: 1.15420, exit: 1.14680, rrActual: 2.31, rrPlanned: 2.50, pips: 74,
    notes: "M15 supply zone rejection at 1.1540. Clean BOS on M15. London kill zone entry. Held for 3 candles before momentum.",
    tags: ["M15", "supply-zone", "bos", "kill-zone", "london"],
    createdAt: "2026-06-06T09:30:00Z",
  },
  {
    id: "j2", symbol: "GBPUSD", direction: "Buy" as const, session: "London",
    outcome: "WIN" as const, entry: 1.32850, exit: 1.33650, rrActual: 2.00, rrPlanned: 2.00, pips: 80,
    notes: "M15 demand zone with D1 bullish confluence. FVG filled cleanly. Took TP at 1.3365.",
    tags: ["M15", "demand-zone", "fvg", "htf-confluence"],
    createdAt: "2026-06-05T08:45:00Z",
  },
  {
    id: "j3", symbol: "USDJPY", direction: "Buy" as const, session: "Tokyo",
    outcome: "LOSS" as const, entry: 160.150, exit: 159.820, rrActual: -1.00, rrPlanned: 2.30, pips: -33,
    notes: "M15 demand zone broken with strong Tokyo momentum. Need to wait for HTF confirmation before M15 entries.",
    tags: ["M15", "stop-loss", "tokyo", "lesson"],
    createdAt: "2026-06-04T02:15:00Z",
  },
  {
    id: "j4", symbol: "AUDUSD", direction: "Sell" as const, session: "Sydney",
    outcome: "WIN" as const, entry: 0.70850, exit: 0.70230, rrActual: 2.58, rrPlanned: 2.60, pips: 62,
    notes: "M15 supply zone at 0.7085. Sydney session continuation sell. Breaker block confirmed the zone.",
    tags: ["M15", "supply-zone", "breaker-block", "sydney"],
    createdAt: "2026-06-03T22:30:00Z",
  },
  {
    id: "j5", symbol: "USDCAD", direction: "Sell" as const, session: "New York",
    outcome: "WIN" as const, entry: 1.39800, exit: 1.39100, rrActual: 2.00, rrPlanned: 2.20, pips: 70,
    notes: "M15 supply zone with POC at 1.3980. NY open kill zone. Strong rejection, moved 70 pips to TP.",
    tags: ["M15", "supply-zone", "poc", "new-york"],
    createdAt: "2026-06-02T14:00:00Z",
  },
  {
    id: "j6", symbol: "GBPUSD", direction: "Sell" as const, session: "London",
    outcome: "LOSS" as const, entry: 1.33950, exit: 1.34280, rrActual: -1.00, rrPlanned: 2.50, pips: -33,
    notes: "M15 supply zone failed — news event blew through. Always check economic calendar before M15 entries.",
    tags: ["M15", "stop-loss", "london", "news"],
    createdAt: "2026-06-01T09:00:00Z",
  },
  {
    id: "j7", symbol: "EURUSD", direction: "Buy" as const, session: "London",
    outcome: "WIN" as const, entry: 1.14750, exit: 1.15550, rrActual: 2.29, rrPlanned: 2.40, pips: 80,
    notes: "M15 demand zone, bullish BOS confirmed. CHOCH on M15 aligned with H4 demand. Held full TP.",
    tags: ["M15", "demand-zone", "bos", "choch"],
    createdAt: "2026-05-31T10:00:00Z",
  },
  {
    id: "j8", symbol: "NZDUSD", direction: "Buy" as const, session: "Sydney",
    outcome: "WIN" as const, entry: 0.57800, exit: 0.58300, rrActual: 2.00, rrPlanned: 2.00, pips: 50,
    notes: "M15 demand zone. Liquidity sweep below equal lows, then BOS. Clean Sydney continuation.",
    tags: ["M15", "demand-zone", "liquidity-sweep", "sydney"],
    createdAt: "2026-05-30T21:30:00Z",
  },
];

function computeStats() {
  const wins = entries.filter(e => e.outcome === "WIN").length;
  const losses = entries.filter(e => e.outcome === "LOSS").length;
  const trades = entries.length;
  const winRate = trades > 0 ? Math.round((wins / trades) * 100) : 0;
  const totalPips = entries.reduce((s, e) => s + e.pips, 0);
  const avgRR =
    trades > 0
      ? Math.round((entries.reduce((s, e) => s + Math.abs(e.rrActual), 0) / trades) * 100) / 100
      : 0;

  const sessionMap: Record<string, { wins: number; losses: number }> = {};
  for (const e of entries) {
    if (!sessionMap[e.session]) sessionMap[e.session] = { wins: 0, losses: 0 };
    if (e.outcome === "WIN") sessionMap[e.session]!.wins++;
    else sessionMap[e.session]!.losses++;
  }

  const sessionPerformance = ["London", "New York", "Tokyo", "Sydney"].map(session => {
    const data = sessionMap[session] ?? { wins: 0, losses: 0 };
    const total = data.wins + data.losses;
    return { session, winRate: total > 0 ? Math.round((data.wins / total) * 100) : 0, wins: data.wins, losses: data.losses };
  });

  return { stats: { winRate, trades, wins, losses, totalPips, avgRR }, sessionPerformance };
}

router.get("/", (_req, res) => {
  const { stats, sessionPerformance } = computeStats();
  res.json({ stats, sessionPerformance, entries: [...entries].reverse() });
});

router.post("/", (req, res) => {
  const body = req.body;
  const entry = {
    id: `j${Date.now()}`,
    symbol: body.symbol,
    direction: body.direction,
    session: body.session,
    outcome: body.outcome,
    entry: body.entry,
    exit: body.exit,
    rrActual: body.rrActual,
    rrPlanned: body.rrPlanned,
    pips: body.pips,
    notes: body.notes ?? "",
    tags: body.tags ?? [],
    createdAt: new Date().toISOString(),
  };
  entries.push(entry);
  res.status(201).json(entry);
});

router.delete("/:id", (req, res) => {
  const idx = entries.findIndex(e => e.id === req.params["id"]);
  if (idx === -1) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  entries.splice(idx, 1);
  res.status(204).send();
});

export default router;
