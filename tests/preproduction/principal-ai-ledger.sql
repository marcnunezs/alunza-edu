-- Run against the local-ai PostgreSQL ledger after allocating the principal.
-- All synthetic grants in this check are rolled back.
begin;
select pg_advisory_xact_lock(hashtext('local-ai-delivery-budget'));
do $test$
declare
  allocation app_private.principal_ai_allocation;
  original app_private.evaluation_runs;
  remaining numeric;
  synthetic uuid := gen_random_uuid();
begin
  select * into strict allocation from app_private.principal_ai_allocation;
  select * into strict original from app_private.evaluation_runs where id=allocation.source_run;
  remaining := 5000000 - allocation.cap_micro_usd - allocation.prior_lab_cost_micro_usd
    - app_private.principal_ai_committed(null);
  if remaining <= 0 then raise exception 'This check requires unallocated funds'; end if;
  -- This is the INSERT used by the old authorization path. Charge the historical
  -- totals and the principal allocation even if that caller omits the latter.
  begin
    insert into app_private.evaluation_runs(id,manifest,manifest_hash,capability_hash,environment,provider,expires_at)
    values (synthetic,jsonb_set(original.manifest,'{globalBudget,maxCostMicroUsd}',to_jsonb((remaining + 1)::text)),
      original.manifest_hash,original.capability_hash,original.environment,'AZURE',clock_timestamp()+interval '1 hour');
    raise exception 'Oversized authorization was accepted';
  exception when raise_exception then
    if sqlerrm <> 'LOCAL_AI_TOTAL_BUDGET_EXCEEDED' then raise; end if;
  end;
  insert into app_private.evaluation_runs(id,manifest,manifest_hash,capability_hash,environment,provider,expires_at)
  values (synthetic,jsonb_set(original.manifest,'{globalBudget,maxCostMicroUsd}',to_jsonb(remaining::text)),
    original.manifest_hash,original.capability_hash,original.environment,'AZURE',clock_timestamp()+interval '1 hour');
  if app_private.principal_ai_committed(null) + allocation.cap_micro_usd + allocation.prior_lab_cost_micro_usd <> 5000000
    then raise exception 'The approved amount was not reserved exactly once'; end if;
end $test$;
rollback;
