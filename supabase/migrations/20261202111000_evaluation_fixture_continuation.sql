-- Admit one newly submitted correction in the explicit local delivery grant.
-- The regular product still validates membership, leases and the shared budget
-- on every provider call. All evaluation runs without this opt-in bypass this trigger.
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
create function app_private.evaluation_fixture_continuation()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare
  grant_row app_private.evaluation_runs;
  source_binding app_private.evaluation_bindings;
  submitted app.attempts;
  policy jsonb;
begin
  -- This is the one synthetic student and class in the delivery exercise.
  if new.student_id <> '20000000-0000-4000-8000-000000000003'::uuid
    or new.organization_id <> '10000000-0000-4000-8000-000000000001'::uuid
    or new.class_id <> '40000000-0000-4000-8000-000000000001'::uuid
  then return new; end if;

  select r.* into grant_row
    from app_private.evaluation_runs r
    join app_private.evaluation_stages s on s.run_id=r.id
    where r.state='RUNNING' and r.environment='LAB-EVAL' and r.provider='AZURE'
      and r.expires_at>clock_timestamp() and s.stage='FUNCTIONAL' and s.state='RUNNING'
      and r.manifest->>'environmentHash'='3d2a3d893192e3cfeabd78ca2f5a2304e000e1e2a90f5fe80814b0de29bedd32'
      and r.manifest ? 'fixtureContinuation'
    for update of r;
  if not found then return new; end if;
  policy:=grant_row.manifest->'fixtureContinuation';
  if policy->'maxAttempts' is distinct from '1'::jsonb
    or policy->'maxOperationsPerAttempt' is distinct from '1'::jsonb
  then return new; end if;

  select b.* into source_binding from app_private.evaluation_bindings b
    where b.run_id=grant_row.id and b.id::text=policy->>'sourceBindingId'
      and b.kind='HELP' and b.stage='FUNCTIONAL'
      and b.actor_id=new.student_id and b.organization_id=new.organization_id
      and b.class_id=new.class_id and b.activity_id=new.activity_id;
  if not found then return new; end if;
  select a.* into submitted from app.attempts a join app.attempts original on original.id=source_binding.attempt_id
    where a.id=new.attempt_id and a.student_id=new.student_id and a.organization_id=new.organization_id
      and a.class_id=new.class_id and a.activity_id=new.activity_id and a.admitted_at>=grant_row.created_at
      and a.exercise_version_id=original.exercise_version_id and a.activity_exercise_id=original.activity_exercise_id
      and a.code_hash=policy->>'correctedCodeHash' and a.technical_result->>'diagnosisCode'='SUCCESS';
  if not found or new.kind<>'FEEDBACK' then return new; end if;

  -- All remaining functional bindings in the grant are immutable. A locked
  -- grant therefore prevents two parallel requests from consuming one slot twice.
  if exists(select 1 from app_private.evaluation_bindings b where b.run_id=grant_row.id and b.stage='FUNCTIONAL'
    and (b.attempt_id=submitted.id or b.actor_id=source_binding.actor_id and b.activity_id=source_binding.activity_id
      and not exists(select 1 from jsonb_array_elements(grant_row.manifest->'cases') declared where declared->>'id'=b.id::text)))
  then return new; end if;
  insert into app_private.evaluation_bindings(id,run_id,stage,kind,organization_id,class_id,activity_id,actor_id,content_hash,attempt_id,max_operations)
    values(gen_random_uuid(),grant_row.id,'FUNCTIONAL','HELP',submitted.organization_id,submitted.class_id,submitted.activity_id,
      submitted.student_id,submitted.code_hash,submitted.id,1);
  return new;
end $$;
alter function app_private.evaluation_fixture_continuation() owner to alunza_identity;
revoke all on function app_private.evaluation_fixture_continuation() from public,anon,authenticated,service_role,alunza_app;
create trigger evaluation_fixture_continuation after insert on app.feedback_requests
  for each row execute function app_private.evaluation_fixture_continuation();
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
