\set n random(1, 167)
SELECT * FROM transactions WHERE account_id = 'A' || lpad(:n::text, 5, '0') ORDER BY trade_date DESC LIMIT 50;
