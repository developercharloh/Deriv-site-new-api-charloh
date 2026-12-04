---
name: Rise/Fall Signals entry rule
description: User-approved one-minute signal setup and tick-confirmed execution rule for the Rise/Fall Signals bot.
---

The READY signal is selected from the existing one-minute candle analysis and locks the market and side. The DBot entry point then watches live quote changes within each one-minute candle: a locked Rise setup enters after exactly three falling ticks and one rising tick (`FFFR`); a locked Fall setup enters after exactly three rising ticks and one falling tick (`RRRF`). More than three same-direction ticks do not qualify. A flat quote breaks the consecutive pattern, and the sequence resets at the next minute boundary. After the matching sequence triggers, keep the selected-side entry gate latched for continuous trades; do not require the signal or tick pattern to be reevaluated for each trade. Keep the Journal's live per-minute tick stream labeled by direction, plus a distinct confirmation entry; normal purchase and settlement events remain visible.

**Why:** The user clarified that one-minute candles establish the selected setup, while the actual entry is based on individual ticks and must remain locked to that setup's side.

**How to apply:** Preserve the READY one-minute signal and locked market/side, but perform the `FFFR`/`RRRF` test in the DBot tick execution gate. Keep the entry latched after confirmation and make the tick sequence observable in the Journal.
