ALTER TABLE push_attempts ADD COLUMN receipt_hash TEXT;
ALTER TABLE push_attempts ADD COLUMN received_at INTEGER;
ALTER TABLE push_attempts ADD COLUMN displayed_at INTEGER;
ALTER TABLE push_attempts ADD COLUMN receipt_error TEXT;
CREATE UNIQUE INDEX push_attempt_receipt ON push_attempts(receipt_hash) WHERE receipt_hash IS NOT NULL;

DROP TRIGGER notification_fanout;
CREATE TRIGGER notification_fanout AFTER INSERT ON notifications BEGIN
  INSERT INTO push_deliveries(notification_id,subscription_id,user_id,due_at,expires_at,updated_at)
  SELECT NEW.id,s.id,s.user_id,NEW.created_at,NEW.created_at+900000,NEW.created_at
  FROM push_subscriptions s
  WHERE (NEW.target_user IS NULL OR s.user_id=NEW.target_user)
    AND (NEW.target_session IS NULL OR s.session_id=NEW.target_session);
END;
