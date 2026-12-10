-- The audit history never holds an email address (008_audit_history). A sign-in rule for a single address is recorded
-- as changed without its value; a domain rule keeps its value, so the history still says which college was allowed or
-- removed. One trigger per event and kind, because a trigger's WHEN may name only the row the event has.
DROP TRIGGER IF EXISTS audit_signin_access_rules ON public.signin_access_rules;

CREATE TRIGGER audit_signin_access_domain_insert AFTER INSERT ON public.signin_access_rules
  FOR EACH ROW WHEN (NEW.kind = 'domain') EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_signin_access_email_insert AFTER INSERT ON public.signin_access_rules
  FOR EACH ROW WHEN (NEW.kind <> 'domain') EXECUTE FUNCTION public.audit_row_change('id', 'value');

CREATE TRIGGER audit_signin_access_domain_delete AFTER DELETE ON public.signin_access_rules
  FOR EACH ROW WHEN (OLD.kind = 'domain') EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_signin_access_email_delete AFTER DELETE ON public.signin_access_rules
  FOR EACH ROW WHEN (OLD.kind <> 'domain') EXECUTE FUNCTION public.audit_row_change('id', 'value');

CREATE TRIGGER audit_signin_access_domain_update AFTER UPDATE ON public.signin_access_rules
  FOR EACH ROW WHEN (OLD.kind = 'domain' AND NEW.kind = 'domain') EXECUTE FUNCTION public.audit_row_change();
CREATE TRIGGER audit_signin_access_email_update AFTER UPDATE ON public.signin_access_rules
  FOR EACH ROW WHEN (OLD.kind <> 'domain' OR NEW.kind <> 'domain') EXECUTE FUNCTION public.audit_row_change('id', 'value');
