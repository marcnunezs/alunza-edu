-- An opt-in is immutable and belongs to one upload in one allocation. The job
-- binds its authenticated teacher, class, source, version, and confirmed bytes.
create table app_private.principal_ai_pdf_consent (
  job_id uuid primary key references app.material_jobs(id),
  allocation_id uuid not null references app_private.principal_ai_grant(allocation_id),
  activity_id uuid not null references app.activities(id),
  consented_at timestamptz not null default clock_timestamp()
);
create index principal_ai_pdf_activity on app_private.principal_ai_pdf_consent(allocation_id,activity_id);
alter table app_private.principal_ai_pdf_consent enable row level security;
alter table app_private.principal_ai_pdf_consent force row level security;
revoke all on app_private.principal_ai_pdf_consent from public,anon,authenticated,service_role,alunza_app;
grant select,insert on app_private.principal_ai_pdf_consent to alunza_identity;
create policy principal_pdf_read on app_private.principal_ai_pdf_consent for select to alunza_identity using(true);
create policy principal_pdf_insert on app_private.principal_ai_pdf_consent for insert to alunza_identity with check(true);

grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
set local role alunza_identity;

-- The original grant binds the canonical classroom materials. Their owners
-- identify the authorized fixture teacher even if a class is later reassigned.
create function app_private.principal_ai_pdf_teacher(g app_private.principal_ai_grant, cls uuid, teacher uuid) returns boolean
language sql stable set search_path=pg_catalog as $$
  select exists (
    select 1 from app.classes c join app.sources anchor on anchor.class_id=c.id
    where c.id=cls and c.teacher_id=teacher and c.archived_at is null and anchor.owner_id=teacher
      and app_private.material_actor_role(teacher,c.organization_id)='TEACHER'
      and g.manifest->'materials' @> jsonb_build_array(jsonb_build_object(
        'organizationId',c.organization_id,'classId',cls,'sourceId',anchor.id)));
$$;
create function app_private.principal_ai_can_attach_pdf(cls uuid, act uuid) returns boolean
language sql stable security definer set search_path=pg_catalog as $$
  select app_private.session_is_active(app_private.actor_id(),nullif(current_setting('app.session_id',true),'')::uuid)
    and exists (
      select 1 from app.activities a cross join app_private.principal_ai_grant g
      where g.allocation_id::text=nullif(current_setting('alunza.principal_ai_allocation',true),'')
        and a.id=act and a.class_id=cls and a.state in ('DRAFT','PUBLISHED')
        and (app_private.organization_id() is null or a.organization_id=app_private.organization_id())
        and app_private.principal_ai_pdf_teacher(g,cls,app_private.actor_id()));
$$;

-- Keep older callers on the same idempotency path. The existing reservation
-- handles stale leases, optimistic revisions, and the upload/outbox atomically.
alter function app_private.material_reserve_upload(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid)
  rename to material_reserve_upload_core;
revoke all on function app_private.material_reserve_upload_core(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid)
  from public,anon,authenticated,service_role,alunza_app;
create function app_private.material_reserve_upload(cls uuid, act uuid, source uuid, expected_revision integer, title_value text,
  original_name_value text, format_value text, mime_value text, size_value integer, hash_value text, operation_key text,
  correlation uuid, use_for_activity_ai boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  org uuid; old_job uuid; old_allocation uuid; result jsonb;
  allocation text:=nullif(current_setting('alunza.principal_ai_allocation',true),'');
begin
  if source is not null then select s.class_id,s.activity_id into cls,act from app.sources s where s.id=source; end if;
  -- This is the same organization lock the core takes before reserving a job.
  org:=app_private.material_assert_class(cls,act);
  if use_for_activity_ai is null then raise exception using errcode='23514',message='INVALID_MATERIAL_CONSENT'; end if;
  select j.id,x.allocation_id into old_job,old_allocation from app.operation_keys k
    join app.material_jobs j on j.operation_id=k.id left join app_private.principal_ai_pdf_consent x on x.job_id=j.id
    where k.organization_id=org and k.actor_id=app_private.actor_id() and k.key=operation_key
      and k.operation=case when source is null then 'material.upload' else 'material.replace' end;
  if old_job is not null and (use_for_activity_ai<>(old_allocation is not null)
    or (use_for_activity_ai and old_allocation::text is distinct from allocation)) then
    raise exception using errcode='P0001',message='IDEMPOTENCY_CONFLICT';
  end if;
  if use_for_activity_ai and ((format_value,mime_value) is distinct from ('PDF'::text,'application/pdf'::text)
    or not app_private.principal_ai_can_attach_pdf(cls,act)) then
    raise exception using errcode='42501',message='PRINCIPAL_AI_SCOPE_DENIED';
  end if;
  result:=app_private.material_reserve_upload_core(cls,act,source,expected_revision,title_value,
    original_name_value,format_value,mime_value,size_value,hash_value,operation_key,correlation);
  if use_for_activity_ai and old_job is null and result->>'kind'='reserved' then
    insert into app_private.principal_ai_pdf_consent(job_id,allocation_id,activity_id)
      values((result->>'jobId')::uuid,allocation::uuid,act);
  end if;
  return result;
end $$;
create function app_private.material_reserve_upload(cls uuid, act uuid, source uuid, expected_revision integer, title_value text,
  original_name_value text, format_value text, mime_value text, size_value integer, hash_value text, operation_key text, correlation uuid) returns jsonb
language sql security definer set search_path=pg_catalog as $$
 select app_private.material_reserve_upload(cls,act,source,expected_revision,title_value,
   original_name_value,format_value,mime_value,size_value,hash_value,operation_key,correlation,false);
$$;

-- Upload recovery must have confirmed Storage before the first embedding.
-- A confirmed replacement withdraws its predecessor even if indexing fails.
create function app_private.principal_ai_activity_pdfs(g app_private.principal_ai_grant, cls uuid, act uuid)
returns table(source_id uuid, version_id uuid, upload_job uuid, teacher_id uuid)
language sql stable set search_path=pg_catalog as $$
  select s.id,v.id,j.id,j.requested_by from app_private.principal_ai_pdf_consent p
  join app.material_jobs j on j.id=p.job_id
  join app_private.material_upload_objects u on u.job_id=j.id
  join app.source_versions v on v.id=j.source_version_id
  join app.sources s on s.id=j.source_id
  join app.activities a on a.id=s.activity_id
  where p.allocation_id=g.allocation_id and p.activity_id=act and s.activity_id=act and s.class_id=cls
    and s.archived_at is null and s.visibility='VISIBLE'
    and s.owner_id=j.requested_by and v.created_by=j.requested_by and j.kind in ('UPLOAD','REPLACE')
    and app_private.principal_ai_pdf_teacher(g,cls,j.requested_by)
    and v.format='PDF' and v.mime_type='application/pdf' and u.lifecycle_status='CONFIRMED'
    and u.storage_object_key=v.storage_object_key
    and not exists (
      select 1 from app.source_versions newer join app.material_jobs next_job on next_job.source_version_id=newer.id
      join app_private.material_upload_objects next_object on next_object.job_id=next_job.id
      where newer.source_id=s.id and newer.version>v.version and next_object.lifecycle_status='CONFIRMED');
$$;
create function app_private.principal_ai_index_receipt(allocation uuid, generation uuid, chunk_number integer) returns boolean
language sql stable set search_path=pg_catalog as $$
  select exists (
    select 1 from app.material_jobs j join app_private.ai_call_receipts receipt on receipt.material_job_id=j.id
    where j.generation_id=generation and j.lifecycle_status='SUCCEEDED'
      and receipt.principal_allocation_id=allocation and receipt.phase='EMBEDDING' and receipt.state='COMPLETED'
      and receipt.result is not null and receipt.logical_key='batch:'||(chunk_number/32*32));
$$;
create function app_private.principal_ai_attempt_mode(g app_private.principal_ai_grant, a app.attempts) returns text
language sql stable set search_path=pg_catalog as $$
  select case
    when a.admitted_at>=g.activated_at
      and g.manifest->'help' @> jsonb_build_array(jsonb_build_object(
        'organizationId',a.organization_id,'classId',a.class_id,'actorId',a.student_id))
      and app_private.help_actor_allowed(a.student_id,a.id)
      and exists (
        select 1 from app.activities act join app.activity_exercises x on x.activity_id=act.id
        where act.id=a.activity_id and act.class_id=a.class_id and act.state in ('PUBLISHED','CLOSED')
          and x.exercise_version_id=a.exercise_version_id)
      and exists (
        select 1 from app_private.principal_ai_activity_pdfs(g,a.class_id,a.activity_id) p
        join app.sources s on s.id=p.source_id and s.current_version_id=p.version_id
        join app.source_versions v on v.id=p.version_id
        join app.source_index_generations idx on idx.id=v.current_generation_id
        where idx.index_status='READY' and idx.configuration_id=g.manifest#>>'{profiles,EMBEDDING,id}'
          and idx.embedding_model=g.manifest#>>'{profiles,EMBEDDING,model}'
          and idx.embedding_dimension::text=g.manifest#>>'{profiles,EMBEDDING,dimensions}'
          and app_private.principal_ai_index_receipt(g.allocation_id,idx.id,0))
      then 'PDF'
    when exists (
      select 1 from jsonb_array_elements(g.manifest->'help') scope
      where scope @> jsonb_build_object('organizationId',a.organization_id,'classId',a.class_id,
        'actorId',a.student_id,'activityId',a.activity_id,'exerciseVersionId',a.exercise_version_id)
      and (a.admitted_at>=g.activated_at or scope->'codeHashes' ? a.code_hash))
      then 'CANONICAL' end;
$$;


create or replace function app_private.principal_ai_guard_dispatch() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  allocation text := nullif(current_setting('alunza.principal_ai_allocation', true), '');
  g app_private.principal_ai_grant;
  profile jsonb;
  charge numeric;
  saved_input jsonb;
  help_mode text;
  help_activity uuid;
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
          and j.requested_by = new.actor_id and (
            (j.kind='REINDEX' and g.manifest->'materials' @> jsonb_build_array(jsonb_build_object(
              'organizationId',j.organization_id,'classId',j.class_id,'actorId',j.requested_by,
              'sourceId',j.source_id,'sourceVersionId',v.id,'sha256',v.content_hash)))
            or exists (
              select 1 from app.sources s
              cross join lateral app_private.principal_ai_activity_pdfs(g,s.class_id,s.activity_id) p
              where s.id=j.source_id and p.source_id=s.id and p.version_id=v.id and p.teacher_id=j.requested_by
                and (p.upload_job=j.id or j.kind='REINDEX')
                and j.lifecycle_status='RUNNING' and j.lease_until>clock_timestamp()))
      ) then raise exception using errcode = '42501', message = 'PRINCIPAL_AI_SCOPE_DENIED'; end if;
    -- Ingestion batches have at most 32 chunks of 500 tokens.
    input_bound := 16000;
  elsif new.owner_kind = 'HELP' then
    select app_private.principal_ai_attempt_mode(g,a),a.activity_id into help_mode,help_activity
      from app.feedback_requests r join app.attempts a on a.id=r.attempt_id
      where r.id=new.owner_id and r.organization_id=new.organization_id and r.class_id=new.class_id
        and r.student_id=new.actor_id;
    if help_mode is null then raise exception using errcode='42501',message='PRINCIPAL_AI_SCOPE_DENIED'; end if;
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
            and app_private.principal_ai_index_receipt(g.allocation_id,idx.id,c.chunk_index)
            and ((help_mode='CANONICAL' and g.manifest->'materials' @> jsonb_build_array(jsonb_build_object(
              'organizationId',new.organization_id,'classId',new.class_id,
              'sourceId',v.source_id,'sourceVersionId',v.id,'sha256',v.content_hash)))
              or (help_mode='PDF' and exists (
                select 1 from app_private.principal_ai_activity_pdfs(g,new.class_id,help_activity) p
                join app.sources s on s.id=p.source_id and s.current_version_id=p.version_id
                where v.id=p.version_id and v.current_generation_id=idx.id and idx.index_status='READY')))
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

-- Check the exact batch in both the initial selection and any saved retry.
create function app_private.principal_ai_chunk_allowed(g app_private.principal_ai_grant, mode text, cls uuid, act uuid, chunk app.source_chunks)
returns boolean language sql stable set search_path=pg_catalog as $$
  select app_private.principal_ai_index_receipt(g.allocation_id,chunk.generation_id,chunk.chunk_index) and exists (
    select 1 from app.sources s join app.source_versions v on v.id=s.current_version_id
    join app.source_index_generations idx on idx.id=v.current_generation_id
    where s.id=chunk.source_id and v.id=chunk.source_version_id and idx.id=chunk.generation_id
      and s.class_id=cls and (s.activity_id is null or s.activity_id=act) and s.visibility='VISIBLE'
      and s.archived_at is null and idx.index_status='READY' and
      ((mode='CANONICAL' and g.manifest->'materials' @> jsonb_build_array(jsonb_build_object(
        'organizationId',s.organization_id,'classId',cls,'sourceId',s.id,'sourceVersionId',v.id,'sha256',v.content_hash)))
       or (mode='PDF' and exists (select 1 from app_private.principal_ai_activity_pdfs(g,cls,act) p where p.version_id=v.id))));
$$;

create or replace function app_private.help_retrieve(request uuid, token uuid, config_value text, model_value text, dimension_value integer, vector_value extensions.vector) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare r app.feedback_requests; result_value jsonb; g app_private.principal_ai_grant; help_mode text; statement_value text;
  allocation text:=nullif(current_setting('alunza.principal_ai_allocation',true),'');
  statement_terms text[];
begin
 perform app_private.help_worker_only();
 select * into r from app.feedback_requests where id=request for update;
 if not app_private.help_job_live(request,token) then return null; end if;
 if not exists(select 1 from app_private.material_embedding_profile where configuration_id=config_value and model=model_value and dimensions=dimension_value)
  and exists(select 1 from app_private.material_embedding_profile) then raise exception using errcode='23514',message='INVALID_EMBEDDING_PROFILE'; end if;
 if extensions.vector_dims(vector_value) is distinct from dimension_value or extensions.vector_norm(vector_value)=0 then raise exception using errcode='23514',message='INVALID_VECTOR'; end if;
 if allocation is not null then
   select * into g from app_private.principal_ai_grant where allocation_id::text=allocation;
   select app_private.principal_ai_attempt_mode(g,a),e.statement into help_mode,statement_value from app.attempts a
     join app.exercise_versions e on e.id=a.exercise_version_id where a.id=r.attempt_id;
   if help_mode is null then return '[]'::jsonb; end if;
   if help_mode='PDF' then
     select array(select unnest(tsvector_to_array(to_tsvector('pg_catalog.spanish',statement_value)))
       except select unnest(tsvector_to_array(to_tsvector('pg_catalog.spanish',
         'actividad ejercicio implementar función solve javascript código programa ejemplo devolver retornar resultado valor recibir'))))
       into statement_terms;
   end if;
 end if;
 if r.retrieved_at is null then
  with scoped as materialized (
   select c.id,c.source_id,c.source_version_id,c.locator,c.embedding from app.source_chunks c join app.sources s on s.id=c.source_id
   join app.source_versions v on v.id=s.current_version_id join app.source_index_generations idx on idx.id=v.current_generation_id and c.generation_id=idx.id
   where s.organization_id=r.organization_id and s.class_id=r.class_id and (s.activity_id is null or s.activity_id=r.activity_id)
   and s.visibility='VISIBLE' and s.archived_at is null and idx.index_status='READY' and idx.configuration_id=config_value and idx.embedding_dimension=dimension_value and idx.embedding_model=model_value
   and (allocation is null or app_private.principal_ai_chunk_allowed(g,help_mode,r.class_id,r.activity_id,c))
  ) insert into app_private.help_context_refs(organization_id,request_id,source_id,source_version_id,chunk_id,locator,distance)
  select r.organization_id,r.id,q.source_id,q.source_version_id,q.id,q.locator,q.embedding operator(extensions.<=>) vector_value
   from scoped q order by q.embedding operator(extensions.<=>) vector_value,q.id limit 5;
  update app.feedback_requests set retrieved_at=clock_timestamp() where id=r.id;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('source_id',x.source_id,'source_version_id',x.source_version_id,'chunk_id',x.chunk_id,'locator',x.locator,'text',c.text,'distance',x.distance)
   || case when help_mode='PDF' then jsonb_build_object('activity_pdf',true,'topic_overlap',
     (select count(*)>=2 from unnest(statement_terms) t(term)
        where t.term=any(tsvector_to_array(to_tsvector('pg_catalog.spanish',c.text))))) else '{}'::jsonb end order by x.distance,x.chunk_id),'[]')
 into result_value from app_private.help_context_refs x join app.source_chunks c on c.id=x.chunk_id where x.request_id=r.id
   and (allocation is null or app_private.principal_ai_chunk_allowed(g,help_mode,r.class_id,r.activity_id,c));
 return result_value;
end $$;

create or replace function app_private.help_capabilities(attempt uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare a app.attempts; pending app.feedback_requests; prepared uuid; level_next integer; available_value boolean; can_hint boolean; reason_value text;
begin
 a:=app_private.help_assert_attempt(attempt,false);
 select * into pending from app.feedback_requests where attempt_id=attempt and lifecycle_status in('QUEUED','RUNNING') order by requested_at limit 1;
 select f.id into prepared from app.feedbacks f join app.feedback_requests r on r.id=f.request_id where r.attempt_id=attempt and r.level_reserved and f.suppressed_at is null;
 select coalesce(max(hint_level),0)+1 into level_next from app_private.help_events where attempt_id=attempt and event_type='HINT_DELIVERED';
 available_value:=app_private.help_actor_allowed(a.student_id,attempt) and pending.id is null and prepared is null;
 can_hint:=available_value and level_next<=3 and not(a.technical_result->>'diagnosisCode'='SUCCESS'
  or (a.technical_result->>'diagnosisCode'='UNKNOWN' and a.technical_result->>'infrastructureStatus'='FAILED'));
 reason_value:=case when not app_private.help_actor_allowed(a.student_id,attempt) then 'CLASS_ARCHIVED'
 when pending.id is not null then 'REQUEST_IN_PROGRESS' when prepared is not null then 'VIEW_PENDING_HINT'
 when level_next>3 then 'HINT_LEVELS_EXHAUSTED' when not can_hint then 'EXPLANATION_ONLY' else null end;
 if available_value and nullif(current_setting('alunza.principal_ai_allocation',true),'') is not null
   and not exists(select 1 from app_private.principal_ai_grant g
     where g.allocation_id::text=current_setting('alunza.principal_ai_allocation',true)
       and app_private.principal_ai_attempt_mode(g,a) is not null) then
   available_value:=false; can_hint:=false; reason_value:='TUTOR_NOT_ENABLED_FOR_ATTEMPT';
 end if;
 return jsonb_build_object('canExplain',available_value,'canHint',can_hint,'nextHintLevel',case when can_hint then level_next else null end,
 'reason',reason_value,'pendingRequest',case when pending.id is null then null else app_private.help_request_payload(pending) end,'preparedFeedbackId',prepared);
end $$;

create or replace function app_private.help_reserve(attempt uuid, kind_value text, level_value integer, operation_key text, correlation uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare a app.attempts; r app.feedback_requests; k app.operation_keys; payload_hash text; level_next integer; ts timestamptz:=clock_timestamp(); request uuid;
  allocation text:=nullif(current_setting('alunza.principal_ai_allocation',true),'');
  g app_private.principal_ai_grant; help_mode text;
begin
 a:=app_private.help_assert_attempt(attempt);
 perform 1 from app.organizations where id=a.organization_id for update;
 perform pg_advisory_xact_lock(hashtextextended(a.student_id::text,4917));
 a:=app_private.help_assert_attempt(attempt);
 perform pg_advisory_xact_lock(hashtextextended(attempt::text,4918));
 if kind_value is null or kind_value not in('FEEDBACK','HINT') or (kind_value='FEEDBACK' and level_value is not null) then raise exception using errcode='23514',message='INVALID_HELP_KIND'; end if;
 if operation_key is null or operation_key !~ '^[A-Za-z0-9._:-]{8,128}$' or correlation is null then raise exception using errcode='23514',message='INVALID_HELP_REQUEST'; end if;
 payload_hash:=encode(sha256(convert_to(jsonb_build_array(attempt,kind_value,level_value)::text,'UTF8')),'hex');
 select * into k from app.operation_keys where actor_id=a.student_id and organization_id=a.organization_id and operation='help.request' and key=operation_key;
 if k.id is not null then
  if k.payload_hash<>payload_hash then raise exception using errcode='P0001',message='IDEMPOTENCY_CONFLICT'; end if;
  select * into r from app.feedback_requests where id=k.resource_id; return app_private.help_request_payload(r);
 end if;
 if allocation is not null then
  select * into g from app_private.principal_ai_grant where allocation_id::text=allocation;
  help_mode:=app_private.principal_ai_attempt_mode(g,a);
 end if;
 -- Lazily suppress stale prepared responses before examining the held level.
 for r in select * from app.feedback_requests where attempt_id=attempt and lifecycle_status='SUCCEEDED' loop
  if not app_private.help_scope_valid(r.id) then perform app_private.help_suppress(r.id); end if;
 end loop;
 if kind_value='FEEDBACK' then
  select q.* into r from app.feedback_requests q join app.feedbacks f on f.request_id=q.id where q.attempt_id=attempt and q.kind='FEEDBACK'
   and f.rag_status='SUPPORTED' and f.suppressed_at is null
   -- Keep historical answers visible. A fresh intention may replace a simulated
   -- explanation only on this authorized Azure installation and demo attempt.
   and not (help_mode is not null and exists (
         select 1 from app_private.ai_call_receipts c
         where c.help_request_id=q.id and c.phase='GENERATION' and c.state='COMPLETED'
           and c.outcome='RESPONSE' and c.observed_model=c.configuration->>'model'
           and c.provider in ('TEST','UNSPECIFIED')
           and app_private.principal_ai_test_profile(c.phase,c.configuration)
       ))
   -- A new intention in an activity with an explicitly chosen PDF must use
   -- the current version. Stored explanations and exact replays stay readable.
   and (allocation is null or (
     (help_mode is distinct from 'PDF' or exists (select 1 from app.feedback_source_refs x where x.feedback_id=f.id))
     and not exists (
       select 1 from app.feedback_source_refs x join app.source_chunks c on c.id=x.chunk_id
       where x.feedback_id=f.id and
         (help_mode='PDF' or exists (
           select 1 from app_private.principal_ai_pdf_consent consent join app.material_jobs j on j.id=consent.job_id
           where j.source_version_id=x.source_version_id))
         and not app_private.principal_ai_chunk_allowed(g,'PDF',a.class_id,a.activity_id,c))))
   order by q.requested_at desc limit 1;
  if r.id is not null then request:=r.id; end if;
 end if;
 if request is null then
  if exists(select 1 from app.feedback_requests where attempt_id=attempt and (lifecycle_status in('QUEUED','RUNNING') or level_reserved)) then raise exception using errcode='P0001',message='REQUEST_IN_PROGRESS'; end if;
  if allocation is not null and help_mode is null then
   raise exception using errcode='23514',message='TUTOR_NOT_ENABLED_FOR_ATTEMPT';
  end if;
  if exists(select 1 from app.feedback_requests where student_id=a.student_id and lifecycle_status in('QUEUED','RUNNING'))
   or (select count(*) from app.feedback_requests where organization_id=a.organization_id and lifecycle_status in('QUEUED','RUNNING'))>=4
   or (select count(*) from app.feedback_requests where student_id=a.student_id and requested_at>ts-interval '60 seconds')>=6
   or (select count(*) from app.feedback_requests where organization_id=a.organization_id and requested_at>ts-interval '60 seconds')>=60 then raise exception using errcode='P0001',message='RATE_LIMITED'; end if;
  if kind_value='HINT' then
   if a.technical_result->>'diagnosisCode'='SUCCESS' or (a.technical_result->>'diagnosisCode'='UNKNOWN' and a.technical_result->>'infrastructureStatus'='FAILED') then raise exception using errcode='23514',message='HINT_NOT_AVAILABLE'; end if;
   select coalesce(max(hint_level),0)+1 into level_next from app_private.help_events where attempt_id=attempt and event_type='HINT_DELIVERED';
   if level_next>3 or (level_value is not null and level_value<>level_next) then raise exception using errcode='23514',message='INVALID_HINT_LEVEL'; end if;
  end if;
  insert into app.feedback_requests(organization_id,class_id,activity_id,student_id,attempt_id,kind,hint_level,level_reserved,requested_at,deadline_at,correlation_id)
  values(a.organization_id,a.class_id,a.activity_id,a.student_id,a.id,kind_value,level_next,kind_value='HINT',ts,ts+interval '15 seconds',correlation) returning * into r;
  request:=r.id;
  insert into app_private.help_events(organization_id,attempt_id,request_id,event_type) values(a.organization_id,a.id,r.id,'HELP_REQUESTED');
 end if;
 insert into app.operation_keys(organization_id,actor_id,operation,key,payload_hash,state,resource_type,resource_id,response_status,response_body)
 values(a.organization_id,a.student_id,'help.request',operation_key,payload_hash,'COMPLETED','feedback_request',request,202,jsonb_build_object('requestId',request));
 return app_private.help_request_payload(r);
end $$;

-- Only the authenticated repository reads eligibility and reserves uploads.
revoke all on function app_private.principal_ai_chunk_allowed(app_private.principal_ai_grant,text,uuid,uuid,app.source_chunks),
  app_private.principal_ai_pdf_teacher(app_private.principal_ai_grant,uuid,uuid),
  app_private.principal_ai_activity_pdfs(app_private.principal_ai_grant,uuid,uuid),
  app_private.principal_ai_index_receipt(uuid,uuid,integer),
  app_private.principal_ai_attempt_mode(app_private.principal_ai_grant,app.attempts),
  app_private.principal_ai_can_attach_pdf(uuid,uuid),
  app_private.material_reserve_upload(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid),
  app_private.material_reserve_upload(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid,boolean)
  from public,anon,authenticated,service_role,alunza_app;
grant execute on function app_private.principal_ai_can_attach_pdf(uuid,uuid),
  app_private.material_reserve_upload(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid),
  app_private.material_reserve_upload(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid,boolean) to alunza_app;
reset role;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
