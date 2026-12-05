---
name: Even/Odd Strategy 4 indicators
description: Strategy 4's candle rules, indicator settings, Mass Index interpretation, and bot entry sequence.
---

Even/Odd Strategy 4 runs on one-minute candles over the continuous-volatility markets. DEMA 9 must overlap the forming candle. A red candle qualifies EVEN when Coppock Curve and Mass Index move in the same direction; a green candle qualifies ODD when they move in opposite directions. The bot waits for OOE/OOOE before EVEN or EEO/EEEO before ODD, then repeats only while the qualifying indicator setup remains active.

Use Coppock WMA 10 over ROC 14 + ROC 11. Use Mass Index EMA length 10 with a 25-bar rolling sum. Mass Index is not inherently directional, so this strategy defines its direction as the live slope between the latest two values. The 25-bar sum and slope interpretation are implementation assumptions because the screenshot did not specify them.

**Why:** the user supplied the direction and parity-entry rules; the indicator chart showed DEMA 9, Coppock 10/14/11, and Mass Index 10 but did not define Mass Index direction or sum length.

**How to apply:** preserve the strategy's indicator gate in both the scanner and bot runner. Recheck live candle conditions before starting/repeating entries; do not use the scanner result as a permanent authorization.
