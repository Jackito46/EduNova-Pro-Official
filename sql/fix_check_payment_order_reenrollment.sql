-- ==============================================================================
-- FIX CHECK_PAYMENT_ORDER TRIGGER : RÉINSCRIPTION, MULTI-DEVISES & CAMPAGNES AD-HOC
-- ==============================================================================
-- Résout l'erreur P0001 :
--   "Règle stricte : Les frais d'inscription (2500 HTG) doivent être réglés avant tout autre paiement."
-- lorsque :
--   1. L'élève est en réinscription (2e+ année) et doit `reenrollment_fee` (souvent 0 HTG) au lieu de `inscription_fee`.
--   2. Un règlement concerne une campagne ad-hoc (`ad_hoc_campaign_id IS NOT NULL` ou `AD_HOC`) ou une recharge portefeuille.
--   3. L'inscription ou les frais divers ont été réglés en USD ou avec une tolérance d'arrondi (<= 50 HTG).
-- ==============================================================================

-- Assouplir la contrainte CHECK de fee_type si présente pour accepter AD_HOC et CREDIT_PORTEFEUILLE
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_fee_type_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_fee_type_check
  CHECK (
    fee_type IS NULL OR
    fee_type IN ('INSCRIPTION', 'DIVERS', 'SCOLARITE', 'FOURNITURE', 'AD_HOC', 'CAMPAGNE', 'CAMPAIGN', 'CREDIT_PORTEFEUILLE')
  );

CREATE OR REPLACE FUNCTION public.check_payment_order()
RETURNS TRIGGER AS $$
DECLARE
    v_inscription_paid NUMERIC := 0;
    v_inscription_required NUMERIC := 0;
    v_misc_paid NUMERIC := 0;
    v_misc_required_htg NUMERIC := 0;
    v_is_misc_mandatory BOOLEAN := false;
    v_active_rate NUMERIC;
    v_has_prior_enrollment BOOLEAN := false;
    v_has_previous_flag BOOLEAN := false;
    v_target_start_date DATE;
    v_plan_inscription_htg NUMERIC := 0;
    v_plan_inscription_usd NUMERIC := 0;
    v_plan_reenroll_htg NUMERIC := 0;
    v_plan_reenroll_usd NUMERIC := 0;
    v_plan_misc_htg NUMERIC := 0;
    v_plan_misc_usd NUMERIC := 0;
    v_is_campaign BOOLEAN := false;
BEGIN
    -- Toujours calculer/sceller l'équivalent HTG si nécessaire avant tout retour anticipé
    v_active_rate := public.get_current_exchange_rate(NEW.school_id);
    IF v_active_rate IS NULL OR v_active_rate <= 1 THEN
        v_active_rate := 135.0;
    END IF;

    IF NEW.currency = 'USD' THEN
        IF NEW.exchange_rate_applied IS NULL OR NEW.exchange_rate_applied <= 1 THEN
            NEW.exchange_rate_applied := v_active_rate;
        END IF;
        NEW.amount_htg_equivalent := ROUND((NEW.amount * NEW.exchange_rate_applied)::numeric, 2);
    ELSE
        IF NEW.exchange_rate_applied IS NULL OR NEW.exchange_rate_applied <= 1 THEN
            NEW.exchange_rate_applied := v_active_rate;
        END IF;
        NEW.amount_htg_equivalent := NEW.amount;
    END IF;

    -- Ignorer la vérification d'ordre si pas d'année académique ou si recharge portefeuille
    IF NEW.academic_year_id IS NULL OR UPPER(COALESCE(NEW.fee_type, '')) = 'CREDIT_PORTEFEUILLE' THEN
        RETURN NEW;
    END IF;

    -- Ignorer la vérification d'ordre pour les campagnes ad-hoc / parascolaires
    v_is_campaign := (
        NEW.ad_hoc_campaign_id IS NOT NULL
        OR UPPER(COALESCE(NEW.fee_type, '')) IN ('AD_HOC', 'CAMPAGNE', 'CAMPAIGN')
        OR COALESCE(NEW.nature, '') ILIKE '%campagne%'
        OR COALESCE(NEW.type, '') ILIKE '%campagne%'
    );
    IF v_is_campaign THEN
        RETURN NEW;
    END IF;

    -- Récupérer les exigences du plan tarifaire (inscription ET réinscription)
    SELECT
        COALESCE(fp.inscription_fee, 0),
        COALESCE(fp.inscription_fee_usd, 0),
        COALESCE(fp.reenrollment_fee, 0),
        COALESCE(fp.reenrollment_fee_usd, 0),
        COALESCE(fp.misc_fee_htg, 0),
        COALESCE(fp.misc_fee_usd, 0),
        COALESCE(fp.is_misc_mandatory, false)
    INTO
        v_plan_inscription_htg,
        v_plan_inscription_usd,
        v_plan_reenroll_htg,
        v_plan_reenroll_usd,
        v_plan_misc_htg,
        v_plan_misc_usd,
        v_is_misc_mandatory
    FROM public.enrollments e
    JOIN public.fee_plans fp ON fp.academic_year_id = e.academic_year_id AND fp.class_id = e.class_id
    WHERE e.student_id = NEW.student_id AND e.academic_year_id = NEW.academic_year_id
    LIMIT 1;

    -- Si aucun plan trouvé (élève non encore inscrit ou plan sans academic_year_id), ne pas bloquer à tort
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    -- Déterminer s'il s'agit d'une réinscription (inscription antérieure à l'année ciblée)
    SELECT COALESCE(s.has_previous_enrollment, false) INTO v_has_previous_flag
    FROM public.students s
    WHERE s.id = NEW.student_id;

    SELECT ay.start_date INTO v_target_start_date
    FROM public.academic_years ay
    WHERE ay.id = NEW.academic_year_id;

    SELECT EXISTS (
        SELECT 1
        FROM public.enrollments e2
        LEFT JOIN public.academic_years ay2 ON ay2.id = e2.academic_year_id
        WHERE e2.student_id = NEW.student_id
          AND e2.academic_year_id <> NEW.academic_year_id
          AND COALESCE(ay2.status, '') <> 'FUTURE'
          AND (
              v_target_start_date IS NULL
              OR ay2.start_date IS NULL
              OR ay2.start_date < v_target_start_date
          )
    ) INTO v_has_prior_enrollment;

    IF v_has_prior_enrollment OR v_has_previous_flag THEN
        v_inscription_required := v_plan_reenroll_htg + (v_plan_reenroll_usd * v_active_rate);
    ELSE
        v_inscription_required := v_plan_inscription_htg + (v_plan_inscription_usd * v_active_rate);
    END IF;

    v_misc_required_htg := v_plan_misc_htg + (v_plan_misc_usd * v_active_rate);

    -- Total déjà payé en Inscription / Réinscription sur cette année (ou paiements orphelins s'il n'y a aucune année antérieure)
    SELECT COALESCE(SUM(COALESCE(amount_htg_equivalent, amount)), 0) INTO v_inscription_paid
    FROM public.payments
    WHERE student_id = NEW.student_id
      AND (
          academic_year_id = NEW.academic_year_id
          OR (academic_year_id IS NULL AND NOT v_has_prior_enrollment)
      )
      AND (
          UPPER(COALESCE(fee_type, '')) = 'INSCRIPTION'
          OR COALESCE(nature, '') ILIKE '%inscri%'
          OR COALESCE(nature, '') ILIKE '%reinscri%'
          OR COALESCE(nature, '') ILIKE '%réinscri%'
      )
      AND (status IS NULL OR UPPER(status) NOT IN ('ANNULE', 'ANNULÉ', 'CANCELLED', 'REJETE', 'REJETÉ'));

    -- Total déjà payé en Frais Divers obligatoires (hors campagnes)
    SELECT COALESCE(SUM(COALESCE(amount_htg_equivalent, amount)), 0) INTO v_misc_paid
    FROM public.payments
    WHERE student_id = NEW.student_id
      AND academic_year_id = NEW.academic_year_id
      AND UPPER(COALESCE(fee_type, '')) = 'DIVERS'
      AND ad_hoc_campaign_id IS NULL
      AND (nature IS NULL OR (nature NOT ILIKE '%campagne%' AND nature NOT ILIKE '%adhoc%'))
      AND (status IS NULL OR UPPER(status) NOT IN ('ANNULE', 'ANNULÉ', 'CANCELLED', 'REJETE', 'REJETÉ'));

    -- RÈGLE 1 : L'inscription / réinscription (si > 0) doit être réglée avant divers/scolarité/fournitures (tolérance 50 HTG pour arrondis USD)
    IF UPPER(COALESCE(NEW.fee_type, '')) IN ('DIVERS', 'SCOLARITE', 'FOURNITURE') THEN
        IF v_inscription_required > 0 AND (v_inscription_paid + 50) < v_inscription_required THEN
            RAISE EXCEPTION 'Règle stricte : Les frais d''inscription (% HTG) doivent être réglés avant tout autre paiement.', ROUND(v_inscription_required);
        END IF;
    END IF;

    -- RÈGLE 2 : Les frais divers obligatoires (si > 0) doivent être réglés avant l'écolage ou les fournitures
    IF UPPER(COALESCE(NEW.fee_type, '')) IN ('SCOLARITE', 'FOURNITURE') AND v_is_misc_mandatory = true THEN
        IF v_misc_required_htg > 0 AND (v_misc_paid + 50) < v_misc_required_htg THEN
            RAISE EXCEPTION 'Règle stricte : Les frais divers obligatoires doivent être réglés avant l''écolage ou les fournitures.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS enforce_payment_order_trigger ON public.payments;
CREATE TRIGGER enforce_payment_order_trigger
BEFORE INSERT ON public.payments
FOR EACH ROW EXECUTE FUNCTION public.check_payment_order();

NOTIFY pgrst, 'reload schema';
