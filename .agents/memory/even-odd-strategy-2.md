---
name: Even/Odd Strategy 2
description: Provisional indicator interpretations and the separation between scanner qualification and live parity entries.
---

Strategy 2 uses live one-minute candles on Continuous Volatility Indices. Its provisional “slender” rule is current normalized Bollinger width at or below the median width of the prior 20 candles. Dark green is approximated as a positive, rising MACD histogram for EVEN; dark red as a negative, falling histogram for ODD.

RSI zones are 45–55 for either side (10 entry triggers), 60–70 for EVEN (5), and 30–40 for ODD (5). The cap counts entry triggers during one uninterrupted qualifying RSI zone and resets when RSI leaves the allowed ranges or changes zones. Save and Run qualifies on indicators independently; the bot then waits for at least two opposite-parity ticks followed by the selected parity and repeats only while the selected indicator setup stays active.

**Why:** The user asked to build after dismissing clarification prompts, so the unspecified interpretations needed explicit provisional defaults rather than blocking implementation.

**How to apply:** Keep these assumptions visible in Strategy 2. If the exact chart color mapping, Bollinger-width cutoff, or meaning of “runs” is clarified, revise Strategy 2 only and preserve Strategy 1.
