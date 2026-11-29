-- Local fixtures only. Reapplying preserves operator changes and active sessions.
INSERT OR IGNORE INTO restaurants(id,name) VALUES ('r1','Malabar House'),('r2','Deccan Canteen');

WITH seats(id,name,seats) AS (VALUES
  ('t1','Table 01',2),('t2','Table 02',4),('t3','Table 03',4),
  ('t4','Table 04',6),('t5','Table 05',2),('t6','Table 06',4))
INSERT OR IGNORE INTO dining_tables(restaurant_id,id,name,seats)
SELECT r.id,s.id,s.name,s.seats FROM restaurants r CROSS JOIN seats s WHERE r.id IN ('r1','r2');

WITH menu(id,name,category,price,mods) AS (VALUES
  ('dosa','Masala dosa','Tiffin',9500,'["Less spicy","No ghee"]'),
  ('idli','Idli sambar','Tiffin',6500,'["Chutney on side"]'),
  ('vada','Medu vada','Tiffin',7000,'["Chutney on side"]'),
  ('paneer','Paneer butter masala','Curries',22000,'["Less spicy","No cream"]'),
  ('dal','Dal tadka','Curries',15500,'["Less spicy","No ghee"]'),
  ('biryani','Vegetable biryani','Rice & bread',18000,'["Less spicy","No raita"]'),
  ('roti','Tandoori roti','Rice & bread',3000,'["No butter"]'),
  ('chai','Masala chai','Drinks',3500,'["No sugar","Less sugar"]'),
  ('coffee','Filter coffee','Drinks',5000,'["No sugar","Less sugar"]'))
INSERT OR IGNORE INTO menu_items(restaurant_id,id,name,category,price_paise,modifiers)
SELECT r.id,m.id,m.name,m.category,m.price,m.mods FROM restaurants r CROSS JOIN menu m WHERE r.id IN ('r1','r2');
