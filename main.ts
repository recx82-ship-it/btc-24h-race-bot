// Two-Hour Tide — a cbBTC regime bot for the 24h bars-replay race.
//
// Idea: on 1-minute bars Bitcoin mostly chops sideways, but a few times a day it
// breaks into a multi-hour directional run. This bot sits in cash through the
// chop and goes all-in only when the 2-hour return is clearly positive AND the
// 4-hour return is also positive (so it is buying a real up-trend, not a bounce
// inside a downtrend). It exits when the 2-hour momentum turns negative, on a
// trailing stop from the peak since entry, or on a hard stop below its average
// cost. A portfolio drawdown guard flattens everything and stops trading if
// equity ever falls 8% below its peak.
//
// Why this shape: a full-size round trip costs roughly 30-40 bps (4 bps fee +
// 2 bps slippage + pool impact each way), while 1-minute noise is only ~7 bps,
// so scalping the noise loses money to costs. The money is in the rare 100+ bps
// multi-hour moves, and the bot only pays the round-trip cost to chase those.
//
// All decisions are integer (bigint) arithmetic on the bar closes, so the bot is
// fully deterministic: no clock, no randomness, no network, no files.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- tunable strategy constants (basis points unless noted) ---
const LOOK_SHORT = 120; // 2-hour return window
const LOOK_LONG = 240; // 4-hour return window (trend filter)
const ENTRY_SHORT_BPS = 70n; // 2h return must exceed +70 bps to enter
const ENTRY_LONG_BPS = 0n; // 4h return must be positive to enter
const LOOK_CONFIRM = 30; // 30-minute return window (entry confirmation)
const ENTRY_CONFIRM_BPS = 0n; // 30-min return must be positive to enter: don't chase a 2h rally that is already pulling back
const EXIT_SHORT_BPS = -50n; // exit when the 2h return turns below -50 bps
const TRAIL_BPS = 150n; // trailing stop: exit 150 bps below the peak since entry
const HARD_STOP_BPS = 150n; // hard stop: exit 150 bps below average entry cost
const DD_GUARD_BPS = 800n; // 8% portfolio drawdown guard: flatten and halt
const COOLDOWN_BARS = 10; // bars to wait after an exit before re-entering
const LAST_ENTRY_SEQ = 1409; // no new entries in the final 30 bars of a 1440-bar window
const MAX_SLIPPAGE_BPS = 150; // cap on fill price vs latest close (worst 1-min gap seen: ~26 bps)

// Return in bps between two closes, truncated toward zero (integer math).
function retBps(now: bigint, then: bigint): bigint {
  return (now * 10000n) / then - 10000n;
}

const closes: bigint[] = []; // every CBBTC close so far, in price units
let avgCost: bigint = 0n; // average fill price of the open position (0 when flat)
let heldQty: bigint = 0n; // quantity held at the last fill update
let peakSinceEntry: bigint = 0n; // highest close seen while the position is open
let peakEquity: bigint = 0n; // highest equity seen (quote units)
let cooldownUntil: number = -1; // seq before which no new entry is allowed
let halted: boolean = false; // set by the drawdown guard: no more trading

await runBars({
  onHello(state: BarsState): void {
    peakEquity = state.equity;
  },

  onBatch(state: BarsState, batch: Batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar !== undefined) {
      closes.push(BigInt(bar.c));
    }

    // Fold this batch's fills into the average cost of the open position.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
      const qty = BigInt(fill.qty);
      const price = BigInt(fill.price);
      if (fill.side === 'buy' && qty > 0n) {
        avgCost = heldQty > 0n ? (avgCost * heldQty + price * qty) / (heldQty + qty) : price;
        heldQty += qty;
      } else if (fill.side === 'sell' && qty > 0n) {
        heldQty -= qty;
        if (heldQty <= 0n) {
          heldQty = 0n;
          avgCost = 0n;
          peakSinceEntry = 0n;
        }
      }
    }

    const pos = state.positions.get(SYMBOL);
    const qty = pos === undefined ? 0n : BigInt(pos.qty);
    const close = closes.length > 0 ? closes[closes.length - 1] : 0n;

    // Portfolio drawdown guard, checked every bar.
    if (state.equity > peakEquity) peakEquity = state.equity;
    if (peakEquity > 0n) {
      const ddBps = ((peakEquity - state.equity) * 10000n) / peakEquity;
      if (ddBps > DD_GUARD_BPS) {
        halted = true;
        if (qty > 0n) {
          return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
        return [];
      }
    }
    if (halted) return [];
    if (close === 0n || closes.length <= LOOK_LONG) return [];

    if (qty > 0n) {
      // Holding: track the peak and check the three exits.
      if (close > peakSinceEntry) peakSinceEntry = close;
      const rShort = retBps(close, closes[closes.length - 1 - LOOK_SHORT]);
      const trailBps = retBps(peakSinceEntry, close); // how far below the peak we are
      const costBps = avgCost > 0n ? retBps(close, avgCost) : 0n;
      if (rShort < EXIT_SHORT_BPS || trailBps >= TRAIL_BPS || costBps <= -HARD_STOP_BPS) {
        cooldownUntil = state.seq + COOLDOWN_BARS;
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Flat: look for an entry.
    if (state.seq >= cooldownUntil && state.seq <= LAST_ENTRY_SEQ) {
      const rShort = retBps(close, closes[closes.length - 1 - LOOK_SHORT]);
      const rLong = retBps(close, closes[closes.length - 1 - LOOK_LONG]);
      const rConfirm = retBps(close, closes[closes.length - 1 - LOOK_CONFIRM]);
      if (rShort > ENTRY_SHORT_BPS && rLong > ENTRY_LONG_BPS && rConfirm > ENTRY_CONFIRM_BPS) {
        const cash = state.cash;
        if (cash >= 1000000n) {
          peakSinceEntry = close;
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
    }
    return [];
  },
});
