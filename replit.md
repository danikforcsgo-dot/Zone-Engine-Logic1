# Forex Zone Trader

A full-stack trading dashboard for Forex zone analysis — pairs, zones, signals, journal, alerts, and settings.

## Run & Operate

- API server auto-starts via workflow (`artifacts/api-server: API Server`)
- Frontend auto-starts via workflow (`artifacts/forex-zone-engine: web`)
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- No database required — all data is in-memory (price feed uses Yahoo Finance with fallback)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 (port 8080, proxied via /api)
- Frontend: React + Vite + Tailwind v4 (port 23896, proxied via /)
- API codegen: Orval (from OpenAPI spec in `lib/api-spec/openapi.yaml`)
- Build: esbuild (CJS bundle for API)

## Where things live

- `lib/api-spec/openapi.yaml` — source of truth for all API contracts
- `artifacts/api-server/src/routes/` — Express route handlers (pairs, zones, signals, journal, alerts)
- `artifacts/api-server/src/services/` — zone-engine.ts (ICT zone detection), price-feed.ts (Yahoo Finance polling)
- `artifacts/forex-zone-engine/src/pages/` — React pages (dashboard, pairs, zones, signals, journal, alerts, settings)
- `artifacts/forex-zone-engine/src/components/layout/app-layout.tsx` — sidebar navigation
- `artifacts/forex-zone-engine/src/index.css` — Bloomberg Terminal dark theme

## Architecture decisions

- No database — all data is in-memory; the zone engine generates realistic demo candles via `ZoneEngine.generateDemoCandles()` and computes ICT zones (FVGs, order blocks, liquidity, breaker blocks) on each request
- Price feed polls Yahoo Finance every 5s with cookie/crumb auth; falls back to hardcoded fallback prices silently
- Zone list cache refreshes every 60s across 7 pairs × 2 timeframes (M15 + D1); returns top 40 zones sorted by probability
- Signals and alerts include current live price from the price feed for pip-distance calculations
- OpenAPI contract-first: all endpoints defined in openapi.yaml → codegen generates React Query hooks + Zod schemas

## Product

- **Dashboard** — stat summary (pairs, zones, signals, win rate), top pairs with live prices, session overview
- **Pairs** — live price ticker for 7 major/minor pairs with trend, zone/signal counts, favorites
- **Zones** — ICT zone grid (supply/demand, FVG, order blocks, liquidity) filterable by type and timeframe
- **Signals** — M15 trading signals with entry/SL/TP, confidence, RR, live distance-to-entry, cancel action
- **Journal** — trade log with win rate stats, per-session performance, full CRUD
- **Alerts** — price alerts with zone/signal/bias types, proximity highlighting, toggle/delete

## Gotchas

- Always run `pnpm --filter @workspace/api-spec run codegen` after changing `lib/api-spec/openapi.yaml`
- Zone engine uses random candle generation — zones differ on each server restart (by design, demo mode)
- Yahoo Finance auth may occasionally fail; prices fall back to hardcoded values without crashing

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
