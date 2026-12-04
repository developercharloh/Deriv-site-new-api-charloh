---
name: Rise/Fall Signals entry rule
description: User-approved one-minute candle sequence for the Rise/Fall Signals bot.
---

For a locked Rise signal, wait for three consecutive completed Fall candles followed by a completed Rise candle (`FFFR`). For a locked Fall signal, wait for three completed Rise candles followed by a completed Fall candle (`RRRF`). Evaluate the four completed one-minute candles on the selected market only. Flat candles, missing minutes, or a missing current-minute candle invalidate the sequence; never count the forming candle. Consume each matching fourth candle once.

**Why:** The user clarified that three contrary candles come first and the fourth candle must point in the signal direction.

**How to apply:** Keep Save & Run as an arming step. Do not purchase until the closed-candle pattern qualifies on the locked signal market and side.
