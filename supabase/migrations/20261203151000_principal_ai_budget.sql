-- A single maintenance allocation on the local principal. Its whole cap is
-- reserved against the historical evaluation ledger before installation.
create table app_private.principal_ai_grant (
  singleton boolean primary key default true check (singleton),
  allocation_id uuid not null unique,
  cap_micro_usd bigint not null check (cap_micro_usd between 1 and 5000000),
  reserved_micro_usd bigint not null default 0 check (reserved_micro_usd between 0 and cap_micro_usd),
  activated_at timestamptz not null default clock_timestamp(),
  manifest jsonb not null,
  calibration_artifact jsonb not null,
  calibration_hash text not null check (calibration_hash ~ '^[a-f0-9]{64}$'),
  embedding_fingerprint text not null check (embedding_fingerprint ~ '^[a-f0-9]{64}$'),
  check ((jsonb_typeof(manifest->'materials') = 'array'
    and jsonb_array_length(manifest->'materials') between 1 and 6
    and jsonb_typeof(manifest->'help') = 'array' and jsonb_array_length(manifest->'help') > 0
    and jsonb_typeof(manifest->'profiles') = 'object'
    and manifest->'profiles' ?& array['EMBEDDING','GENERATION','REVIEW']
    and embedding_fingerprint = manifest#>>'{profiles,EMBEDDING,fingerprint}'
    and calibration_artifact->>'version' = 'help-evidence-2'
    and calibration_artifact->>'origin' = 'AZURE'
    and calibration_artifact#>>'{measurement,binding,configurationId}' = manifest#>>'{profiles,EMBEDDING,id}'
    and calibration_artifact#>>'{measurement,binding,embeddingModel}' = manifest#>>'{profiles,EMBEDDING,model}'
    and calibration_artifact#>>'{measurement,binding,dimensions}' = manifest#>>'{profiles,EMBEDDING,dimensions}') is true)
);
alter table app_private.principal_ai_grant enable row level security;
alter table app_private.principal_ai_grant force row level security;
revoke all on app_private.principal_ai_grant from public, anon, authenticated, service_role, alunza_app, alunza_identity;
grant select, update (reserved_micro_usd) on app_private.principal_ai_grant to alunza_identity;
create policy principal_grant_read on app_private.principal_ai_grant for select to alunza_identity using (true);
create policy principal_grant_reserve on app_private.principal_ai_grant for update to alunza_identity using (true) with check (true);

alter table app_private.ai_call_receipts add column principal_allocation_id uuid references app_private.principal_ai_grant(allocation_id);
create index principal_ai_receipts on app_private.ai_call_receipts(principal_allocation_id) where principal_allocation_id is not null;

create function app_private.principal_ai_calibration_hash(artifact jsonb, fingerprint text) returns text
language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  perform app_private.help_worker_only();
  return (select calibration_hash from app_private.principal_ai_grant
    where allocation_id::text = nullif(current_setting('alunza.principal_ai_allocation', true), '')
      and calibration_artifact = artifact and embedding_fingerprint = fingerprint);
end $$;

-- Same ordered JSON representation as evaluationProviderFingerprint for TEST.
-- Hash the decoded strings with JSON escaping, including any internal spaces.
create function app_private.principal_ai_test_profile(phase text, profile jsonb) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select (profile->>'fingerprint' = encode(sha256(convert_to(
    '{"origin":"TEST","phase":' || to_json(phase)::text ||
    ',"id":' || to_json(profile->>'id')::text ||
    ',"model":' || to_json(profile->>'model')::text ||
    case when profile ? 'dimensions' then ',"dimensions":' || ((profile->>'dimensions')::integer)::text else '' end || '}',
    'UTF8')), 'hex')) is true
$$;

create function app_private.principal_ai_guard_dispatch() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  allocation text := nullif(current_setting('alunza.principal_ai_allocation', true), '');
  g app_private.principal_ai_grant;
  profile jsonb;
  charge numeric;
  saved_input jsonb;
  input_bound bigint;
begin
  -- Stage dispatch in the evaluation environment still uses its own ledger.
  if allocation is null and (new.run_id is not null or not exists (select 1 from app_private.principal_ai_grant)) then
    return new;
  end if;
  if allocation is null and app_private.principal_ai_test_profile(new.phase, new.configuration) then
    new.provider := 'TEST';
    return new;
  end if;
  select * into g from app_private.principal_ai_grant where allocation_id::text = allocation;
  if not found or new.run_id is not null then
    raise exception using errcode = '42501', message = 'PRINCIPAL_AI_ALLOCATION_REQUIRED';
  end if;
  profile := g.manifest->'profiles'->new.phase;
  if (profile - 'inputMicroUsdPerMillion' - 'outputMicroUsdPerMillion') is distinct from new.configuration
    or (profile->>'inputMicroUsdPerMillion' ~ '^[1-9][0-9]{0,12}$') is not true
    or (profile->>'outputMicroUsdPerMillion' ~ '^[0-9]{1,13}$') is not true
    or (new.phase <> 'EMBEDDING' and (profile->>'outputMicroUsdPerMillion')::numeric = 0) then
    raise exception using errcode = '23514', message = 'INVALID_PRINCIPAL_AI_PROFILE';
  end if;
  if new.owner_kind = 'MATERIAL' then
    if new.phase <> 'EMBEDDING' or new.max_output_tokens <> 0 or new.reserved_input_tokens not between 1 and 16000
      or not exists (
        select 1 from app.material_jobs j join app.source_versions v on v.id = j.source_version_id
        where j.id = new.owner_id and j.organization_id = new.organization_id and j.class_id = new.class_id
          and j.requested_by = new.actor_id and j.kind = 'REINDEX'
          and g.manifest->'materials' @> jsonb_build_array(jsonb_build_object(
            'organizationId', j.organization_id, 'classId', j.class_id, 'actorId', j.requested_by,
            'sourceId', j.source_id, 'sourceVersionId', v.id, 'sha256', v.content_hash))
      ) then raise exception using errcode = '42501', message = 'PRINCIPAL_AI_SCOPE_DENIED'; end if;
    -- Ingestion batches have at most 32 chunks of 500 tokens.
    input_bound := 16000;
  elsif new.owner_kind = 'HELP' then
    if not exists (
      select 1 from app.feedback_requests r join app.attempts a on a.id = r.attempt_id
      cross join jsonb_array_elements(g.manifest->'help') scope
      where r.id = new.owner_id and r.organization_id = new.organization_id and r.class_id = new.class_id
        and r.student_id = new.actor_id and scope @> jsonb_build_object(
          'organizationId', a.organization_id, 'classId', a.class_id, 'actorId', a.student_id,
          'activityId', a.activity_id, 'exerciseVersionId', a.exercise_version_id)
        and (a.admitted_at >= g.activated_at or scope->'codeHashes' ? a.code_hash)
    ) then raise exception using errcode = '42501', message = 'PRINCIPAL_AI_SCOPE_DENIED'; end if;
    if new.phase = 'EMBEDDING' then
      input_bound := 500;
      if new.reserved_input_tokens <> input_bound or new.max_output_tokens <> 0 then
        raise exception using errcode = '23514', message = 'INVALID_PRINCIPAL_AI_TOKEN_BOUND';
      end if;
    else
      input_bound := 8000;
      if new.reserved_input_tokens <> input_bound
        or new.max_output_tokens <> (case when new.phase = 'GENERATION' then 2048 else 512 end) then
        raise exception using errcode = '23514', message = 'INVALID_PRINCIPAL_AI_TOKEN_BOUND';
      end if;
      select input into saved_input from app_private.help_inputs where request_id = new.owner_id;
      -- The worker dispatches the immutable prepared input. Check the exact
      -- chunks it will transmit, including their text and the indexing profile.
      if coalesce(jsonb_array_length(saved_input->'chunks'), 0) not between 1 and 5 or exists (
        select 1 from jsonb_array_elements(saved_input->'chunks') item
        where not exists (
          select 1 from app_private.help_context_refs x
          join app.source_chunks c on c.id = x.chunk_id
          join app.source_versions v on v.id = c.source_version_id
          join app.source_index_generations idx on idx.id = c.generation_id
          where x.request_id = new.owner_id and x.used
            and (item->>'chunk_id', item->>'source_version_id', item->>'source_id', item->>'locator', item->>'text')
              = (c.id::text, v.id::text, v.source_id::text, c.locator, c.text)
            and idx.configuration_id = g.manifest#>>'{profiles,EMBEDDING,id}'
            and idx.embedding_model = g.manifest#>>'{profiles,EMBEDDING,model}'
            and idx.embedding_dimension::text = g.manifest#>>'{profiles,EMBEDDING,dimensions}'
            and exists (
              select 1 from app.material_jobs j join app_private.ai_call_receipts cr on cr.material_job_id = j.id
              where j.generation_id = idx.id and j.lifecycle_status = 'SUCCEEDED'
                and cr.principal_allocation_id = g.allocation_id and cr.phase = 'EMBEDDING' and cr.state = 'COMPLETED'
                and cr.result is not null and cr.logical_key = 'batch:' || (c.chunk_index / 32 * 32)
            )
            and g.manifest->'materials' @> jsonb_build_array(jsonb_build_object(
              'organizationId', new.organization_id, 'classId', new.class_id,
              'sourceId', v.source_id, 'sourceVersionId', v.id, 'sha256', v.content_hash))
        )
      ) then raise exception using errcode = '42501', message = 'PRINCIPAL_AI_SOURCE_DENIED'; end if;
    end if;
  else
    raise exception using errcode = '42501', message = 'PRINCIPAL_AI_SCOPE_DENIED';
  end if;
  new.input_price := (profile->>'inputMicroUsdPerMillion')::numeric;
  new.output_price := (profile->>'outputMicroUsdPerMillion')::numeric;
  charge := ceil((input_bound * new.input_price + new.max_output_tokens * new.output_price) / 1000000);
  -- Atomic capacity across all three phases, workers and independent leases.
  -- A timeout, missing usage, restart or retried call never releases money.
  update app_private.principal_ai_grant set reserved_micro_usd = reserved_micro_usd + charge
    where allocation_id = g.allocation_id and reserved_micro_usd + charge <= cap_micro_usd;
  if not found then raise exception using errcode = 'P0001', message = 'RATE_LIMITED'; end if;
  new.principal_allocation_id := g.allocation_id;
  new.provider := 'AZURE';
  new.reserved_cost := charge;
  return new;
end $$;

create trigger principal_ai_guard_dispatch before insert on app_private.ai_call_receipts
for each row execute function app_private.principal_ai_guard_dispatch();
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
alter function app_private.principal_ai_guard_dispatch() owner to alunza_identity;
alter function app_private.principal_ai_calibration_hash(jsonb,text) owner to alunza_identity;
alter function app_private.principal_ai_test_profile(text,jsonb) owner to alunza_identity;
revoke all on function app_private.principal_ai_guard_dispatch(), app_private.principal_ai_calibration_hash(jsonb,text),
  app_private.principal_ai_test_profile(text,jsonb) from public, anon, authenticated, service_role, alunza_app;
grant execute on function app_private.principal_ai_calibration_hash(jsonb,text) to alunza_app;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
