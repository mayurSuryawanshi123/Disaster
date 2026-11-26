-- ==============================================================================
-- DisasterOps Prediction History Helpers & Indexes
-- File: supabase/migrations/006_history_helpers.sql
-- ==============================================================================

-- 1. Indexes for fast date-range, type, and score sorting on predictions
CREATE INDEX IF NOT EXISTS idx_predictions_created_type
    ON public.predictions (created_at DESC, disaster_type);

CREATE INDEX IF NOT EXISTS idx_predictions_created_score
    ON public.predictions (created_at DESC, risk_score DESC);

-- 2. Window-function view for server-side "Only changes in level" pagination
CREATE OR REPLACE VIEW public.predictions_with_prev
WITH (security_invoker = true) AS
SELECT
    p.id,
    p.taluka_id,
    t.name AS taluka_name,
    t.district_id,
    d.name AS district_name,
    p.disaster_type,
    p.risk_score,
    p.risk_level,
    LAG(p.risk_level) OVER (
        PARTITION BY p.taluka_id, p.disaster_type
        ORDER BY p.created_at ASC, p.id ASC
    ) AS previous_level,
    (
        LAG(p.risk_level) OVER (
            PARTITION BY p.taluka_id, p.disaster_type
            ORDER BY p.created_at ASC, p.id ASC
        ) IS DISTINCT FROM p.risk_level
    ) AS level_changed,
    p.reason,
    p.is_informational,
    p.valid_from,
    p.valid_until,
    p.created_at,
    p.model_version
FROM public.predictions p
JOIN public.talukas t ON t.id = p.taluka_id
JOIN public.districts d ON d.id = t.district_id;

GRANT SELECT ON public.predictions_with_prev TO authenticated;
