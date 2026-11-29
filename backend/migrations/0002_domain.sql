CREATE TABLE restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE dining_tables (
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  seats INTEGER NOT NULL CHECK(seats > 0),
  PRIMARY KEY (restaurant_id,id)
);

CREATE TABLE menu_items (
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK(price_paise >= 0 AND price_paise <= 10000000),
  modifiers TEXT NOT NULL DEFAULT '[]' CHECK(json_type(modifiers)='array'),
  available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0,1)),
  PRIMARY KEY (restaurant_id,id)
);

CREATE TABLE table_sessions (
  restaurant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  table_id TEXT NOT NULL,
  opened_by TEXT NOT NULL,
  opened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at TEXT,
  closed_by TEXT,
  receipt_id TEXT,
  total_paise INTEGER,
  receipt_table_name TEXT,
  PRIMARY KEY (restaurant_id,id),
  FOREIGN KEY(restaurant_id,table_id) REFERENCES dining_tables(restaurant_id,id),
  UNIQUE(restaurant_id,receipt_id)
);
CREATE UNIQUE INDEX occupied_table ON table_sessions(restaurant_id,table_id) WHERE closed_at IS NULL;
CREATE INDEX recent_receipts ON table_sessions(restaurant_id, closed_at DESC) WHERE closed_at IS NOT NULL;

-- Each ticket stores the confirmed input for replay checks and the immutable priced
-- snapshot built by joining that input to the menu inside the insert statement.
CREATE TABLE tickets (
  restaurant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  confirmed_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  input_items TEXT NOT NULL,
  items TEXT NOT NULL CHECK(json_array_length(items) BETWEEN 1 AND 40),
  total_paise INTEGER NOT NULL CHECK(total_paise >= 0),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','preparing','ready','cancelled')),
  changed_by TEXT NOT NULL,
  cancel_reason TEXT,
  PRIMARY KEY (restaurant_id,id),
  FOREIGN KEY (restaurant_id,session_id) REFERENCES table_sessions(restaurant_id,id)
);
CREATE INDEX tickets_for_session ON tickets(restaurant_id,session_id,created_at);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  actor_id TEXT NOT NULL,
  event TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX audit_by_restaurant ON audit_log(restaurant_id,id);

CREATE TRIGGER log_open AFTER INSERT ON table_sessions BEGIN
  INSERT INTO audit_log(restaurant_id,actor_id,event,entity_id)
  VALUES(NEW.restaurant_id,NEW.opened_by,'session.open',NEW.id);
END;

CREATE TRIGGER log_confirmation AFTER INSERT ON tickets BEGIN
  INSERT INTO audit_log(restaurant_id,actor_id,event,entity_id)
  VALUES(NEW.restaurant_id,NEW.confirmed_by,'order.confirmed',NEW.id);
END;

CREATE TRIGGER log_ticket_change AFTER UPDATE OF status ON tickets WHEN NEW.status != OLD.status BEGIN
  INSERT INTO audit_log(restaurant_id,actor_id,event,entity_id,reason)
  VALUES(NEW.restaurant_id,NEW.changed_by,'order.' || NEW.status,NEW.id,NEW.cancel_reason);
END;

CREATE TRIGGER log_checkout AFTER UPDATE OF closed_at ON table_sessions WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL BEGIN
  INSERT INTO audit_log(restaurant_id,actor_id,event,entity_id) VALUES(NEW.restaurant_id,NEW.closed_by,'session.checkout',NEW.id);
END;
