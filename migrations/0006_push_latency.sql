ALTER TABLE notifications ADD COLUMN processing_started_at INTEGER;
ALTER TABLE push_attempts ADD COLUMN device_received_at INTEGER;
ALTER TABLE push_attempts ADD COLUMN device_displayed_at INTEGER;
