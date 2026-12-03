-- Keep the causal order of a submission when the host wall clock steps back.
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
set local role alunza_identity;

-- The signal worker fingerprints this function together with the related
-- guards and triggers. Only roll forward from the already approved definition.
do $$
begin
  perform 1 from app_private.signal_capture_registry order by source for update;
  if not exists (
    select 1 from app_private.signal_capture_registry
    where source = 'ATTEMPT'
      and expected_definition_hash = app_private.signal_capture_definition('ATTEMPT')
  ) then
    raise exception 'SIGNAL_CAPTURER_NOT_APPROVED';
  end if;
end $$;

create or replace function app_private.finish_practice_submit(execution uuid, token uuid, cleaned boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  s app_private.submission_reservations%rowtype;
  a app.attempts%rowtype;
  response jsonb;
  observed_at timestamptz;
  committed_at timestamptz;
begin
  if app_private.actor_id() is not null or nullif(current_setting('app.session_id', true), '') is not null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;
  select * into s from app_private.submission_reservations where id = execution for update;
  observed_at := clock_timestamp();
  if s.id is null or token is distinct from s.lease_token or s.lifecycle_status = 'COMPLETED' or s.lease_until <= observed_at then
    raise exception using errcode = 'P0001', message = 'REQUEST_IN_PROGRESS';
  end if;
  if cleaned is distinct from true then
    update app_private.submission_reservations
    set lifecycle_status = 'RECOVERING', lease_until = greatest(observed_at + interval '15 seconds', s.admitted_at + interval '60 seconds'), lease_token = gen_random_uuid()
    where id = s.id;
    return null;
  end if;
  if s.staged_result is null then
    raise exception using errcode = '23514', message = 'SUBMIT_RESULT_REQUIRED';
  end if;

  -- Lease checks above use physical time. The attempt, its events and its
  -- idempotency receipt represent one logical completion after admission.
  committed_at := greatest(observed_at, s.admitted_at);
  insert into app.attempts(execution_id, organization_id, class_id, activity_id, activity_exercise_id, exercise_version_id, student_id,
    code, code_hash, test_suite_hash, attempt_number, previous_attempt_id, admitted_at, submitted_at, technical_result)
  values(s.id, s.organization_id, s.class_id, s.activity_id, s.activity_exercise_id, s.exercise_version_id, s.student_id,
    s.code, s.code_hash, s.test_suite_hash, s.attempt_number, s.previous_attempt_id, s.admitted_at, committed_at, s.staged_result)
  returning * into a;
  insert into app_private.attempt_results(attempt_id, organization_id, runner_version, test_suite_hash, private_test_results)
  values(a.id, s.organization_id, s.runner_version, s.test_suite_hash, s.staged_private_results);
  insert into app_private.attempt_events(organization_id, class_id, activity_id, activity_exercise_id, exercise_version_id, student_id, attempt_id, event_type, occurred_at)
  select s.organization_id, s.class_id, s.activity_id, s.activity_exercise_id, s.exercise_version_id, s.student_id, a.id, event_type, committed_at
  from unnest(array['ATTEMPT_SUBMITTED','EXECUTION_COMPLETED']) event_type;
  response := app_private.attempt_payload(a);
  update app_private.submission_reservations
  set lifecycle_status = 'COMPLETED', finished_at = committed_at, lease_until = null, response_body = response, cleanup_verified = true, attempt_id = a.id where id = s.id;
  update app.operation_keys
  set state = 'COMPLETED', resource_type = 'attempt', resource_id = a.id, response_status = 201, response_body = response, lease_until = null, updated_at = committed_at
  where id = s.operation_id;
  return response;
end $$;

-- The existing DDL guard closes the former epoch on the function change.
-- Preserve its history and start coverage for the newly approved source.
update app_private.signal_capture_registry
set expected_definition_hash = app_private.signal_capture_definition('ATTEMPT')
where source = 'ATTEMPT';
do $$
declare
  boundary timestamptz;
  epoch_id uuid;
begin
  insert into app_private.signal_evidence_clocks(component, scope_key)
  values('COVERAGE', 'ATTEMPT') on conflict do nothing;
  perform 1 from app_private.signal_evidence_clocks where component='COVERAGE' and scope_key='ATTEMPT' for update;
  -- The DDL guard closes the prior epoch at its last verified time. That
  -- boundary can still be in the future if the host clock has stepped back.
  select greatest(clock_timestamp(), max(ends_at)) into boundary
  from app_private.signal_coverage_epochs where source='ATTEMPT';
  insert into app_private.signal_coverage_epochs(source, starts_at, verified_through, capture_version, definition_hash, reason)
  select source, boundary, boundary, 'signals.capture.v1', expected_definition_hash, 'SUBMIT_COMPLETION_CLOCK'
  from app_private.signal_capture_registry where source='ATTEMPT'
  returning id into epoch_id;
  perform app_private.signal_record_change('COVERAGE','ATTEMPT',null,'signal_coverage_epochs',
    epoch_id,boundary,null,jsonb_build_object('epochId',epoch_id,'reason','SUBMIT_COMPLETION_CLOCK'));
end $$;

reset role;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
