-- Layanan push menyimpan jam nyata untuk TTL, percobaan, dan cooldown.
CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, session_id)
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  dataset TEXT NOT NULL CHECK(dataset IN ('DEMO','LIVE')),
  event_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('status','critical','reminder','test')),
  level TEXT NOT NULL CHECK(level IN ('green','yellow','red','inactive')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT NOT NULL,
  target_user TEXT,
  target_session TEXT,
  created_at INTEGER NOT NULL,
  event_at INTEGER NOT NULL,
  UNIQUE(dataset, event_key)
);
CREATE INDEX notifications_inbox ON notifications(dataset, id DESC);
CREATE INDEX notifications_test_limit ON notifications(target_session, created_at) WHERE kind='test';

CREATE TABLE push_deliveries (
  id INTEGER PRIMARY KEY,
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  subscription_id INTEGER REFERENCES push_subscriptions(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_by TEXT,
  http_status INTEGER,
  updated_at INTEGER NOT NULL,
  UNIQUE(notification_id, subscription_id)
);
CREATE INDEX push_due ON push_deliveries(due_at)
 WHERE state IN ('queued','sending','retry');
CREATE INDEX push_deferred ON push_deliveries(notification_id)
 WHERE state='queued' AND attempts=0 AND due_at>updated_at;
CREATE INDEX push_claim ON push_deliveries(claimed_by) WHERE claimed_by IS NOT NULL;
CREATE INDEX push_inbox_state ON push_deliveries(notification_id, user_id, state);
CREATE TABLE push_attempts (
  delivery_id INTEGER NOT NULL REFERENCES push_deliveries(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  result TEXT,
  http_status INTEGER,
  PRIMARY KEY(delivery_id, attempt)
);

CREATE TABLE push_cadence (
  subscription_id INTEGER NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  dataset TEXT NOT NULL,
  level TEXT NOT NULL,
  last_at INTEGER NOT NULL,
  notice_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  PRIMARY KEY(subscription_id, dataset)
);

CREATE TRIGGER notification_fanout AFTER INSERT ON notifications BEGIN
  -- A newer event replaces an older deferred alert for the same dataset. Keep both inbox entries.
  UPDATE push_deliveries SET state='superseded',updated_at=NEW.created_at
  WHERE NEW.kind!='test' AND state='queued' AND attempts=0 AND due_at>updated_at
    AND EXISTS (SELECT 1 FROM notifications WHERE id=push_deliveries.notification_id AND dataset=NEW.dataset);
  INSERT INTO push_deliveries(notification_id,subscription_id,user_id,due_at,expires_at,updated_at)
  SELECT NEW.id,id,user_id,first_due,first_due+900000,NEW.created_at
  FROM (
    SELECT s.id,s.user_id,IIF(
      NEW.kind IN ('critical','test') OR c.level IS NOT NEW.level,
      NEW.created_at,
      max(NEW.created_at, c.last_at + 60000 * COALESCE((
        SELECT json_extract(settings,'$.cooldown_minutes') FROM anomaly_rules WHERE dataset=NEW.dataset
      ),2))) AS first_due
    FROM push_subscriptions s
    LEFT JOIN push_cadence c ON c.subscription_id=s.id AND c.dataset=NEW.dataset
    WHERE (NEW.target_user IS NULL OR s.user_id=NEW.target_user)
      AND (NEW.target_session IS NULL OR s.session_id=NEW.target_session)
  );
  INSERT INTO push_cadence(subscription_id,dataset,level,last_at,notice_id)
  SELECT subscription_id,NEW.dataset,NEW.level,NEW.created_at,NEW.id FROM push_deliveries
  WHERE notification_id=NEW.id AND due_at=NEW.created_at AND NEW.kind!='test'
  ON CONFLICT(subscription_id,dataset) DO UPDATE SET
    level=excluded.level,last_at=excluded.last_at,notice_id=excluded.notice_id;
END;
CREATE TRIGGER push_revoked BEFORE DELETE ON push_subscriptions BEGIN
  UPDATE push_deliveries SET state='revoked', claimed_by=NULL, updated_at=unixepoch()*1000
  WHERE subscription_id=OLD.id AND state IN ('queued','retry','sending');
END;
CREATE TRIGGER push_attempt_started AFTER UPDATE OF attempts ON push_deliveries
WHEN NEW.attempts > OLD.attempts BEGIN
  INSERT INTO push_attempts(delivery_id,attempt,started_at)
  VALUES(NEW.id,NEW.attempts,NEW.updated_at);
  UPDATE push_cadence SET last_at=NEW.updated_at,notice_id=NEW.notification_id
  WHERE NEW.attempts=1 AND OLD.due_at>OLD.updated_at AND subscription_id=NEW.subscription_id
    AND dataset=(SELECT dataset FROM notifications WHERE id=NEW.notification_id);
END;
CREATE TRIGGER push_attempt_finished AFTER UPDATE OF state ON push_deliveries
WHEN OLD.state='sending' AND NEW.state!='sending' BEGIN
  UPDATE push_attempts SET finished_at=NEW.updated_at,result=NEW.state,http_status=NEW.http_status
  WHERE delivery_id=NEW.id AND attempt=NEW.attempts;
END;
