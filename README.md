[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/Harbinger39/btc-race-4h-20261129/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/Harbinger39/btc-race-4h-20261129/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

# BTC scalp race bot

Entry for [BTC scalp race on 1-minute bars: race a trading bot live for 4 hours](https://make.fun/bounty/btc-race-4h-20261129-1500) on make.fun.

A paper-trading bot for Coinbase Wrapped BTC (cbBTC) against USDC, on 1-minute
bars from its Orca Whirlpool on Solana. It starts with $1,000 of paper money,
reads one closed bar at a time, and answers with buy/sell orders that fill at
the next bar's open.

## Strategy

- **Core (trend):** SMA(10) vs SMA(45) of closes. More than 38 bps above, the
  bot wants to be fully long; more than 38 bps below, flat. Between the bands
  it holds its last target. It moves toward the target in $300 slices, one per
  bar, so a full flip takes ~3–4 bars. The wide band and slow averages keep it
  out of 1-minute noise and let it ride the multi-hour moves that actually pay
  the ~12–15 bps round trip.
- **Tactical (scalp):** every bar it also looks at the 5-minute return. A
  sharp dip buys a $100 slice; a sharp rip sells a $100 slice. The threshold
  adapts to realised volatility — twice the median absolute 5-minute move over
  the last 60 bars, clamped to [8, 25] bps — so the bot keeps trading in quiet
  stretches without chasing noise in wild ones. Sharp 5-minute drops on this
  pool bounce ~7–10 bps, which is what the slices harvest.
- Long only, one position, $100 minimum slices, max slippage 100 bps.
- Deterministic: a pure function of the bars seen. No clock, no randomness, no
  network, no files.

## Dev-window grade (local, kit harness)

- Net PnL: **+$7.11**
- Trades: **146**
- Max drawdown: **0.99%**

## Layout

- `main.ts` — the bot (Node 22, TypeScript with erasable syntax).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `agent-fun/bars-replay/v1` shim.

## License

MIT — see `LICENSE`.
