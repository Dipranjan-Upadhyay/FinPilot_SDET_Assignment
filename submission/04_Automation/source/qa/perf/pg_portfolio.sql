\set n random(1, 120)
SELECT * FROM v_portfolio_positions WHERE customer_id = 'C' || lpad(:n::text, 4, '0');
