---
name: Deriv account selection persistence
description: Preserve account choice through reloads, OAuth recovery, and WebSocket reconnects.
---

Persist the account a user explicitly selects, restore it after OAuth recovery when it is still authorized, and do not silently route a stale selection to the first account in the list. Clear that preference only on explicit logout; validate it against the newly authorized account list before reconnecting.

**Why:** The app's recovery path cleared the active account and its OAuth callback always selected the first returned account, which could put a user back on Demo after choosing Real.

**How to apply:** Keep selection persistence, OAuth account validation, reconnect target selection, and account-switch failure behavior aligned. If a saved account is unavailable, fall back only after a fresh authorized account list confirms it is gone.
