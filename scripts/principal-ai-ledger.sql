-- Maintenance on the canonical local-ai ledger only. This allocation counts
-- at its full face value while the principal can still spend it offline.
create table if not exists app_private.principal_ai_allocation (
  singleton boolean primary key default true check (singleton),
  id uuid unique not null default gen_random_uuid(),
  destination_id text not null,
  destination_fingerprint text not null check (destination_fingerprint ~ '^[a-f0-9]{64}$'),
  source_run uuid not null references app_private.evaluation_runs(id),
  artifact_hash text not null check (artifact_hash ~ '^[a-f0-9]{64}$'),
  prior_lab_cost_micro_usd integer not null check (prior_lab_cost_micro_usd >= 0),
  cap_micro_usd integer not null check (cap_micro_usd between 1 and 1000000),
  created_at timestamptz not null default clock_timestamp()
);
revoke all on app_private.principal_ai_allocation from public, anon, authenticated, service_role, alunza_app;

create or replace function app_private.principal_ai_committed(excluded uuid)
returns numeric language sql stable set search_path = pg_catalog as $$
  select coalesce(sum(case when r.state in ('AUTHORIZED','RUNNING')
    then greatest((r.manifest->'globalBudget'->>'maxCostMicroUsd')::numeric, s.cost)
    else s.cost end),0)
  from app_private.evaluation_runs r
  cross join lateral (
    select coalesce(sum(case when c.state = 'COMPLETED'
      then coalesce(c.observed_cost, c.reserved_cost)
      else greatest(coalesce(c.observed_cost,0), c.reserved_cost) end),0) as cost
    from app_private.ai_call_receipts c where c.run_id = r.id
  ) s
  where r.provider = 'AZURE' and r.id is distinct from excluded
$$;
revoke all on function app_private.principal_ai_committed(uuid) from public, anon, authenticated, service_role, alunza_app;

-- Existing laboratory clients already acquire this lock but do not know about
-- the principal. Enforce the combined cap in PostgreSQL for those clients too.
create or replace function app_private.principal_ai_guard_run()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare assigned numeric;
begin
  perform pg_advisory_xact_lock(hashtext('local-ai-delivery-budget'));
  select cap_micro_usd + prior_lab_cost_micro_usd into assigned from app_private.principal_ai_allocation where singleton;
  if assigned is not null and
    app_private.principal_ai_committed(new.id) + assigned
    + (new.manifest->'globalBudget'->>'maxCostMicroUsd')::numeric > 5000000 then
    raise exception using errcode='P0001',message='LOCAL_AI_TOTAL_BUDGET_EXCEEDED';
  end if;
  return new;
end $$;
revoke all on function app_private.principal_ai_guard_run() from public, anon, authenticated, service_role, alunza_app;
create or replace trigger principal_ai_guard_authorization
before insert or update of manifest, provider, state on app_private.evaluation_runs
for each row when (new.provider='AZURE' and new.state in ('AUTHORIZED','RUNNING'))
execute function app_private.principal_ai_guard_run();
