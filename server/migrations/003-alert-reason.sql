-- FR16: why the alert was raised, as a code. NULL: no phrase rule found it, or it was raised before this change.
ALTER TABLE alerts ADD COLUMN reason TEXT;
