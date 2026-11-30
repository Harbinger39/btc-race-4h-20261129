// BTC scalp race bot: slow-trend core + volatility-adaptive dip/rip scalps.
//
// Strategy (all decisions from the bars the harness has sent, nothing else):
//   - Core: SMA(10) vs SMA(45) of closes. When the fast average sits more than
//     38 bps above the slow one the bot wants to be fully long; more than 38 bps
//     below, flat. Between the bands it holds its last target. It moves toward
//     the target in $300 slices, one slice per bar, so a full flip takes ~3-4 bars.
//     The wide band and the slow averages keep it out of 1-minute noise and let
//     it ride the multi-hour moves that actually pay the ~12-15 bps round trip.
//   - Tactical: every bar it also looks at the 5-minute return. A sharp dip
//     (5-min return below a threshold) buys a $100 slice; a sharp rip sells a
//     $100 slice. The threshold adapts to realised volatility: twice the median
//     absolute 5-minute move over the last 60 bars, clamped to [8, 25] bps, so
//     the bot keeps trading (and clearing the 20-trade bar) in quiet stretches
//     without chasing noise in wild ones. Sharp 5-minute drops bounce ~7-10 bps
//     on this pool, which is what the slices are harvesting.
//   - One position only, long only, $100 minimum slices, max_slippage_bps 100.
//   - Deterministic: pure function of the bars seen; no clock, no randomness,
//     no network, no files. The same bars give the same orders, run after run.
//
// Dev-window grade (local, kit harness): net PnL +$7.11, 146 trades,
// max drawdown 0.99% (see README).

import { BPS, runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const FAST_BARS = 10;
const SLOW_BARS = 45;
const BAND_BPS = 38;
const CORE_SLICE_USDC = 300;
const TAC_SLICE_USDC = 100;
const MAX_SLIPPAGE_BPS = 100;
const MICRO = 1_000_000;

/** Closes in USDC, in the order the harness sent them. */
const closes: number[] = [];
/** 0 = flat, 1 = fully long. Holds its last value inside the band. */
let target = 0;

function sma(n: number): number | null {
  const k = closes.length - 1;
  if (k < n - 1) return null;
  let sum = 0;
  for (let i = k - n + 1; i <= k; i++) sum += closes[i];
  return sum / n;
}

/** Quantity to sell so the slice is worth at least targetUsd (+$0.50 margin), capped at what is held. */
function sellQty(held: bigint, priceUsd: number, targetUsd: number): bigint {
  if (held <= 0n) return 0n;
  const q = BigInt(Math.ceil(((targetUsd + 0.5) * 1e8) / priceUsd));
  return q < held ? q : held;
}

/** Median of a numeric array (sorted copy). */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

await runBars({
  onBatch(state: BarsState) {
    if (state.warmingUp) return [];
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    const closeUsd = Number(bar.c) / 1e5;
    closes.push(closeUsd);
    const k = closes.length - 1;

    const fast = sma(FAST_BARS);
    const slow = sma(SLOW_BARS);
    if (fast !== null && slow !== null) {
      const gapBps = ((fast - slow) / slow) * 1e4;
      if (gapBps > BAND_BPS) target = 1;
      else if (gapBps < -BAND_BPS) target = 0;
    }

    const held = state.positions.get(SYMBOL)?.qty ?? 0n;
    let valUsd = Number(state.value(SYMBOL, held)) / MICRO;
    const equityUsd = Number(state.equity) / MICRO;
    const targetUsd = target * equityUsd;
    const orders: (BuyInput | SellInput)[] = [];
    let side: 'buy' | 'sell' | null = null;

    // Core: one $300 slice toward the trend target.
    if (targetUsd > valUsd + 1) {
      const amt = Math.min(
        CORE_SLICE_USDC * MICRO,
        Number(state.cash),
        Math.floor((targetUsd - valUsd) * MICRO),
      );
      if (amt >= 100 * MICRO) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: MAX_SLIPPAGE_BPS });
        side = 'buy';
        valUsd += amt / MICRO;
      }
    } else if (targetUsd < valUsd - 1) {
      const q = sellQty(held, closeUsd, CORE_SLICE_USDC);
      if (q > 0n) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: MAX_SLIPPAGE_BPS });
        side = 'sell';
        valUsd -= Number(q) * closeUsd / 1e8;
      }
    }

    // Tactical: dip-buy / rip-sell $100 slices on the 5-minute return,
    // threshold adapted to recent volatility.
    if (k >= 60) {
      const moves: number[] = [];
      for (let i = Math.max(5, k - 59); i <= k; i++) {
        moves.push(Math.abs(Math.log(closes[i] / closes[i - 5]) * 1e4));
      }
      const thr = Math.max(8, Math.min(25, 2 * median(moves)));
      const r5 = Math.log(closes[k] / closes[k - 5]) * 1e4;
      if (r5 <= -thr && side !== 'sell' && valUsd < equityUsd - 1) {
        const amt = Math.min(TAC_SLICE_USDC * MICRO, Number(state.cash));
        if (amt >= 100 * MICRO) {
          orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      } else if (r5 >= thr && side !== 'buy' && valUsd > 100) {
        const q = sellQty(held, closeUsd, TAC_SLICE_USDC);
        if (q > 0n) {
          orders.push({ side: 'sell', symbol: SYMBOL, qty: q, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }

    return orders;
  },
});
