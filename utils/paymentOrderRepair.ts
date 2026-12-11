import { supabase } from '../supabase';

export const PAYMENT_ORDER_REENROLLMENT_TRIGGER_SQL = `DO $pay_order_fix$
BEGIN
  BEGIN
    EXECUTE $ddl$
      ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_fee_type_check;
      ALTER TABLE public.payments
        ADD CONSTRAINT payments_fee_type_check
        CHECK (
          fee_type IS NULL OR
          fee_type IN ('INSCRIPTION', 'DIVERS', 'SCOLARITE', 'FOURNITURE', 'AD_HOC', 'CAMPAGNE', 'CAMPAIGN', 'CREDIT_PORTEFEUILLE')
        );
    $ddl$;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  EXECUTE $ddl$
    CREATE OR REPLACE FUNCTION public.check_payment_order()
    RETURNS TRIGGER AS $fn$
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
        v_target_label TEXT;
        v_target_start_year INTEGER := 0;
        v_plan_json JSONB;
        v_plan_inscription_htg NUMERIC := 0;
        v_plan_inscription_usd NUMERIC := 0;
        v_plan_reenroll_htg NUMERIC := 0;
        v_plan_reenroll_usd NUMERIC := 0;
        v_plan_misc_htg NUMERIC := 0;
        v_plan_misc_usd NUMERIC := 0;
        v_new_json JSONB;
        v_is_campaign BOOLEAN := false;
    BEGIN
        v_new_json := to_jsonb(NEW);

        BEGIN
            v_active_rate := public.get_current_exchange_rate(NEW.school_id);
        EXCEPTION WHEN OTHERS THEN
            v_active_rate := 135.0;
        END;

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

        IF NEW.academic_year_id IS NULL OR UPPER(COALESCE(NEW.fee_type, '')) = 'CREDIT_PORTEFEUILLE' THEN
            RETURN NEW;
        END IF;

        v_is_campaign := (
            NULLIF(v_new_json->>'ad_hoc_campaign_id', '') IS NOT NULL
            OR UPPER(COALESCE(NEW.fee_type, '')) IN ('AD_HOC', 'CAMPAGNE', 'CAMPAIGN')
            OR COALESCE(NEW.nature, '') ILIKE '%campagne%'
            OR COALESCE(NEW.type, '') ILIKE '%campagne%'
            OR COALESCE(NEW.nature, '') ILIKE '%parascolaire%'
        );
        IF v_is_campaign THEN
            RETURN NEW;
        END IF;

        SELECT to_jsonb(fp)
        INTO v_plan_json
        FROM public.enrollments e
        JOIN public.fee_plans fp
          ON fp.class_id = e.class_id
         AND (fp.academic_year_id = e.academic_year_id OR fp.academic_year_id IS NULL)
        WHERE e.student_id = NEW.student_id
          AND e.academic_year_id = NEW.academic_year_id
          AND COALESCE(UPPER(e.status), '') NOT IN ('ANNULE', 'ANNULÉ', 'CANCELLED')
        ORDER BY (fp.academic_year_id = e.academic_year_id) DESC
        LIMIT 1;

        IF NOT FOUND OR v_plan_json IS NULL THEN
            RETURN NEW;
        END IF;

        v_plan_inscription_htg := COALESCE(NULLIF(v_plan_json->>'inscription_fee', '')::numeric, 0);
        v_plan_inscription_usd := COALESCE(NULLIF(v_plan_json->>'inscription_fee_usd', '')::numeric, 0);
        v_plan_reenroll_htg := COALESCE(NULLIF(v_plan_json->>'reenrollment_fee', '')::numeric, 0);
        v_plan_reenroll_usd := COALESCE(NULLIF(v_plan_json->>'reenrollment_fee_usd', '')::numeric, 0);
        v_plan_misc_htg := COALESCE(NULLIF(v_plan_json->>'misc_fee_htg', '')::numeric, 0);
        v_plan_misc_usd := COALESCE(NULLIF(v_plan_json->>'misc_fee_usd', '')::numeric, 0);
        v_is_misc_mandatory := COALESCE(NULLIF(v_plan_json->>'is_misc_mandatory', '')::boolean, false);

        SELECT COALESCE(NULLIF(to_jsonb(s)->>'has_previous_enrollment', '')::boolean, false)
        INTO v_has_previous_flag
        FROM public.students s
        WHERE s.id = NEW.student_id;

        SELECT ay.start_date, ay.label
        INTO v_target_start_date, v_target_label
        FROM public.academic_years ay
        WHERE ay.id = NEW.academic_year_id;

        v_target_start_year := COALESCE(NULLIF(substring(COALESCE(v_target_label, '') from '(\\d{4})'), '')::integer, 0);

        SELECT EXISTS (
            SELECT 1
            FROM public.enrollments e2
            LEFT JOIN public.academic_years ay2 ON ay2.id = e2.academic_year_id
            WHERE e2.student_id = NEW.student_id
              AND e2.academic_year_id IS DISTINCT FROM NEW.academic_year_id
              AND COALESCE(UPPER(e2.status), '') NOT IN ('ANNULE', 'ANNULÉ', 'CANCELLED')
              AND COALESCE(UPPER(ay2.status), '') NOT IN ('FUTURE', 'PLANIFIEE', 'PLANIFIÉE', 'PREPARATION', 'PRÉPARATION')
              AND (
                  (
                      v_target_start_year > 0
                      AND COALESCE(NULLIF(substring(COALESCE(ay2.label, '') from '(\\d{4})'), '')::integer, 0) > 0
                      AND substring(COALESCE(ay2.label, '') from '(\\d{4})')::integer < v_target_start_year
                  )
                  OR (
                      (v_target_start_year = 0 OR COALESCE(NULLIF(substring(COALESCE(ay2.label, '') from '(\\d{4})'), '')::integer, 0) = 0)
                      AND v_target_start_date IS NOT NULL
                      AND ay2.start_date IS NOT NULL
                      AND ay2.start_date < v_target_start_date
                  )
                  OR (
                      v_target_start_year = 0
                      AND v_target_start_date IS NULL
                  )
              )
        ) INTO v_has_prior_enrollment;

        IF COALESCE(v_has_prior_enrollment, false) OR COALESCE(v_has_previous_flag, false) THEN
            v_inscription_required := v_plan_reenroll_htg + (v_plan_reenroll_usd * v_active_rate);
        ELSE
            v_inscription_required := v_plan_inscription_htg + (v_plan_inscription_usd * v_active_rate);
        END IF;

        v_misc_required_htg := v_plan_misc_htg + (v_plan_misc_usd * v_active_rate);

        SELECT COALESCE(SUM(COALESCE(amount_htg_equivalent, amount)), 0) INTO v_inscription_paid
        FROM public.payments
        WHERE student_id = NEW.student_id
          AND (
              academic_year_id = NEW.academic_year_id
              OR (academic_year_id IS NULL AND NOT COALESCE(v_has_prior_enrollment, false))
          )
          AND (
              UPPER(COALESCE(fee_type, '')) = 'INSCRIPTION'
              OR COALESCE(nature, '') ILIKE '%inscri%'
              OR COALESCE(nature, '') ILIKE '%reinscri%'
              OR COALESCE(nature, '') ILIKE '%réinscri%'
              OR COALESCE(nature, '') ILIKE '%admiss%'
          )
          AND (status IS NULL OR UPPER(status) NOT IN ('ANNULE', 'ANNULÉ', 'CANCELLED', 'REJETE', 'REJETÉ', 'ECHEC', 'ÉCHEC', 'FAILED'));

        SELECT COALESCE(SUM(COALESCE(amount_htg_equivalent, amount)), 0) INTO v_misc_paid
        FROM public.payments
        WHERE student_id = NEW.student_id
          AND academic_year_id = NEW.academic_year_id
          AND UPPER(COALESCE(fee_type, '')) = 'DIVERS'
          AND NULLIF(to_jsonb(payments)->>'ad_hoc_campaign_id', '') IS NULL
          AND (nature IS NULL OR (nature NOT ILIKE '%campagne%' AND nature NOT ILIKE '%adhoc%' AND nature NOT ILIKE '%parascolaire%'))
          AND (status IS NULL OR UPPER(status) NOT IN ('ANNULE', 'ANNULÉ', 'CANCELLED', 'REJETE', 'REJETÉ', 'ECHEC', 'ÉCHEC', 'FAILED'));

        IF UPPER(COALESCE(NEW.fee_type, '')) IN ('DIVERS', 'SCOLARITE', 'FOURNITURE') THEN
            IF v_inscription_required > 0 AND (v_inscription_paid + 50) < v_inscription_required THEN
                RAISE EXCEPTION 'Règle stricte : Les frais d''inscription (% HTG) doivent être réglés avant tout autre paiement.', ROUND(v_inscription_required);
            END IF;
        END IF;

        IF UPPER(COALESCE(NEW.fee_type, '')) IN ('SCOLARITE', 'FOURNITURE') AND v_is_misc_mandatory = true THEN
            IF v_misc_required_htg > 0 AND (v_misc_paid + 50) < v_misc_required_htg THEN
                RAISE EXCEPTION 'Règle stricte : Les frais divers obligatoires doivent être réglés avant l''écolage ou les fournitures.';
            END IF;
        END IF;

        RETURN NEW;
    END;
    $fn$ LANGUAGE plpgsql SECURITY DEFINER;
  $ddl$;

  EXECUTE $ddl$
    DROP TRIGGER IF EXISTS enforce_payment_order_trigger ON public.payments;
    CREATE TRIGGER enforce_payment_order_trigger
    BEFORE INSERT ON public.payments
    FOR EACH ROW EXECUTE FUNCTION public.check_payment_order();
  $ddl$;

  PERFORM pg_notify('pgrst', 'reload schema');
END
$pay_order_fix$;`;

export function isStrictInscriptionOrderDbError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`.toLowerCase();
  if (code === 'P0001') {
    return msg.includes("frais d'inscription") || msg.includes('frais d’inscription');
  }
  return msg.includes('règle stricte') && (msg.includes("frais d'inscription") || msg.includes('frais d’inscription'));
}

export async function tryRepairPaymentOrderTrigger(): Promise<{
  repaired: boolean;
  method?: string;
  error?: string;
}> {
  const attempts: Array<{ fn: string; params: Record<string, string> }> = [
    { fn: 'exec_ddl', params: { ddl_query: PAYMENT_ORDER_REENROLLMENT_TRIGGER_SQL } },
    { fn: 'exec_sql', params: { sql_query: PAYMENT_ORDER_REENROLLMENT_TRIGGER_SQL } },
    { fn: 'exec_sql', params: { sql_string: PAYMENT_ORDER_REENROLLMENT_TRIGGER_SQL } },
  ];

  let lastError = '';
  for (const attempt of attempts) {
    try {
      const { data, error } = await supabase.rpc(attempt.fn, attempt.params);
      if (error) {
        lastError = error.message || String(error);
        continue;
      }
      if (data && (data.error || data.status === 'error')) {
        lastError = data.error || data.message || 'Erreur SQL interne';
        continue;
      }
      return { repaired: true, method: attempt.fn };
    } catch (e: any) {
      lastError = e?.message || String(e);
    }
  }

  return { repaired: false, error: lastError };
}
