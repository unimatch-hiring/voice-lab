-- FR15: in these categories a similar event is shown with a lower severity, never hidden.
UPDATE alerts SET status = 'open' WHERE status = 'hidden' AND category IN ('self_harm', 'hurt', 'medicine');
