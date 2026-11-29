# Two-Hour Tide — cbBTC regime bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/recx82-ship-it/btc-24h-race-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/recx82-ship-it/btc-24h-race-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

Entry for the make.fun bounty `btc-race-24h-20261130-0200` ("Race a BTC trading bot
live for 24 hours"). The bot trades Coinbase Wrapped BTC (cbBTC) against USDC on
1-minute bars, starting with $1,000 of paper money.

## Strategy

On 1-minute bars Bitcoin mostly chops sideways, but a few times a day it breaks
into a multi-hour directional run. A full-size round trip costs roughly 30–40 bps
(4 bps fee + 2 bps slippage + pool impact each way), while 1-minute noise is only
~7 bps, so scalping the noise loses money to costs. The money is in the rare
100+ bps multi-hour moves, and this bot only pays the round-trip cost to chase
those.

- **Enter (all-in, when flat):** the 120-bar (2-hour) return exceeds **+70 bps**
  AND the 240-bar (4-hour) return is positive AND the 30-bar (30-minute) return
  is positive — a real up-trend, not a bounce inside a downtrend, and not a rally
  already pulling back. No entries in the final 30 bars of the window; 10-bar
  cooldown after any exit.
- **Exit (sell all):** the 120-bar return turns below **−50 bps**, OR price falls
  **150 bps** below the peak since entry (trailing stop), OR price falls **150 bps**
  below the average entry cost (hard stop).
- **Drawdown guard:** if equity ever falls more than **8%** below its peak, the bot
  flattens and stops trading for the rest of the window.
- **Costs:** orders use `max_slippage_bps: 150` (the largest 1-minute open-vs-close
  gap in the dev window was ~26 bps, so this cap essentially never binds).

## Results (local grade, dev window)

- Net PnL: **+$20.12** on the frozen 24h dev window (2 trades, max drawdown 1.15%)
- Robustness: positive on 5 of 7 overlapping 12-hour sub-windows of the dev day,
  never negative (worst sub-window: $0.00, no trade fired)

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, standard library only)
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, copied unchanged
- `LICENSE` — MIT

## Run locally

From the competition kit directory:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=17s3abg9&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
