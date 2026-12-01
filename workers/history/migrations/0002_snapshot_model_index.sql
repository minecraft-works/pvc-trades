-- The history Worker reads the first and latest snapshot of the current model on
-- every uncached request; without this index that is a scan of all snapshots.
CREATE INDEX snapshot_model_ts ON snapshot(model, ts);
