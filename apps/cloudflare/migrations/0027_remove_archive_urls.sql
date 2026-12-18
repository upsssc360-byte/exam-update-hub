-- Replace archive URLs on ICAR and EPFO with live current pages so old archived notices are never fetched.
UPDATE live_portals SET url = 'https://icar.org.in/', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'icar';
