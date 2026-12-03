---
name: Deriv TradingView Advance/Decline
description: The exact Advance/Decline calculation used by the embedded Deriv TradingView chart.
---

The built-in Advance/Decline study uses a rolling candle window (default length 10). It counts candles whose close is above the open as advances and candles whose close is below the open as declines; flat candles count as neither. Its output is advances divided by declines, except when declines are zero, in which case it returns the advance count.

**Why:** This is different from ADX and from a cumulative market-breadth line, and the user's thresholds (>2 for Rise, <2 for Fall) depend on matching this study.

**How to apply:** When mirroring this Deriv TradingView study, preserve its length, strict up/down comparisons, flat-candle treatment, ratio, and zero-decline fallback. Do not substitute ADX.

Rise/Fall Strategy 1 applies to both volatility families: all 8 current continuous (1-second) indices and all 5 standard (2-second) indices.

**Why:** The user explicitly asked to include the flat/standard indices as well as the continuous indices.

**How to apply:** Do not limit this strategy to the 1-second family; keep its feed subscriptions aligned with the full volatility catalog.
