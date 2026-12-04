---
name: Rise/Fall Signals entry rule
description: User-approved one-minute signal setup and tick-confirmed execution rule for the Rise/Fall Signals bot.
---

The READY signal is selected from the existing one-minute candle analysis and locks the market and side. The DBot entry point watches live quote changes within each one-minute candle: a locked Rise setup triggers as soon as the third consecutive falling tick arrives (`FFF`); a locked Fall setup triggers as soon as the third consecutive rising tick arrives (`RRR`). No opposite-direction confirmation tick is required. Flat quotes interrupt an unfinished run, and the sequence resets at the next minute boundary. After the trigger, keep the selected-side entry gate latched for continuous trades; do not require the signal or tick pattern to be reevaluated for each trade. The Rise signal requires a dark-blue MACD histogram (positive and rising), while Fall requires dark red (negative and falling); faded bars do not qualify. Keep the Journal's live per-minute tick stream labeled by direction, plus a distinct trigger entry; normal purchase and settlement events remain visible.

**Why:** The user clarified that one-minute candles establish the selected setup, entries trigger on the third opposing tick with no reversal confirmation, and faded MACD bars should be excluded.

**How to apply:** Preserve the READY one-minute setup and locked market/side, trigger the DBot gate on `FFF`/`RRR`, keep it latched afterward, require the correctly colored dark MACD bar for signal qualification, and make the tick sequence observable in the Journal.
