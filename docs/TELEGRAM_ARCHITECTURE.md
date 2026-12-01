# Telegram architecture — planned

Use an announcement channel, discussion group and private admin review channel where useful. Bot identities are separate from logical agent roles; start with the minimum number of bots and minimum admin permissions. Treat channel IDs and tokens as runtime configuration; never commit tokens.

Only publish verified official links and permitted documents. Validate domains and redirects; do not accept passwords, OTPs or personal admit cards. Queue and rate-limit deliveries, handle 429 responses and `retry_after`, and retain message IDs. Timeout after a send can be ambiguous; reconcile rather than assume a failure or guaranteed exactly-once delivery. Correct mistaken posts visibly and maintain an audit trail. Official Bot API document size and other limits can change; check before implementation.

No bots, webhooks or publication are implemented here.
