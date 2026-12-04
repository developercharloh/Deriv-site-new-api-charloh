---
name: Even/Odd Strategy 2
description: Provisional indicator interpretations and the separation between scanner qualification and live parity entries.
---

Strategy 2 uses live one-minute candles on Continuous Volatility Indices. Its provisional “slender” rule is current normalized Bollinger width at or below the median width of the prior 20 candles. Dark green is approximated as a positive, rising MACD histogram for EVEN; dark red as a negative, falling histogram for ODD.

RSI zones are 45–55 for either side (10 entry triggers), 60–70 for EVEN (5), and 30–40 for ODD (5). The cap counts entry triggers during one uninterrupted qualifying RSI zone and resets when RSI leaves the allowed ranges or changes zones. Save and Run qualifies on indicators independently; the bot waits for at least two opposite-parity ticks followed by the selected parity for the first entry. Once that entry point is confirmed, it can buy continuously without repeating the parity pattern while the selected indicator setup stays active, the prior contract has closed, and the RSI-zone run cap is not reached.

**Why:** The user asked to build without clarification on indicator interpretations, so the initial thresholds use provisional defaults; they later clarified that only the first contract should require the parity pattern.

**How to apply:** Keep the initial OOE/EEO parity check, then latch continuous entries for Strategy 2 only. Preserve indicator qualification, one-at-a-time settlement, and the RSI-zone run cap; do not change Strategy 1.
