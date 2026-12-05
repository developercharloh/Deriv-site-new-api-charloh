---
name: Even/Odd Strategy 3 qualification
description: User-defined frequency qualification for the live Even/Odd digit scanner.
---

Strategy 3 qualifies only when the two rarest digits share a parity, that parity accounts for strictly more than 50% of the latest 1,000 digits, and at least two other digits of that parity each exceed 10%. Show both parity shares in the scanner. If the candidate side is at or below 50%, do not show a signal.

**Why:** The user clarified that a candidate on the lower-frequency parity is a losing side and must not produce a signal.

**How to apply:** Recompute parity percentages over the rolling 1,000-tick window before ranking or emitting a signal. A 50/50 tie is not qualified. Preserve the rare-digit and supporting-digit requirements.
