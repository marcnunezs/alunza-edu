-- One durable content correction on the original request, within its own
-- lease, absolute deadline, hint level and existing provider allocation.
alter table app_private.help_calls
  add column content_round integer not null default 1,
  add column content_rejection text,
  drop constraint help_calls_pkey,
  add primary key(request_id,phase,content_round),
  add check(content_round=1 or (content_round=2 and phase in ('GENERATION','REVIEW'))),
  add check(content_rejection is null or (content_round=1 and state='COMPLETED' and phase in ('GENERATION','REVIEW')));
create unique index help_one_content_retry on app_private.help_calls(request_id) where content_rejection is not null;

grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
set local role alunza_identity;

create function app_private.help_retryable_rejection(phase_value text, reason text) returns boolean
language sql immutable set search_path=pg_catalog as $$
 select case phase_value when 'GENERATION' then reason in (
   'PRESCRIBED_EDIT','UNADAPTED_RESPONSE','SCHEMA_INVALID','JSON_INVALID','TEXT_INVALID','DIAGNOSIS_MISMATCH',
   'REFERENCES_DUPLICATE','REFERENCE_NOT_ALLOWED','KIND_MISMATCH','CONTENT_INVALID','BYTE_LIMIT_EXCEEDED','TOKEN_LIMIT_EXCEEDED')
   when 'REVIEW' then reason in ('UNSUPPORTED_CLAIM','DIAGNOSIS_CONTRADICTION','UNADAPTED_RESPONSE',
     'INVALID_HINT_LEVEL','SOLUTION_DISCLOSURE','INVALID_REFERENCE') else false end;
$$;

create function app_private.help_authorize_content_retry(request uuid, token uuid, phase_value text, reason text) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
declare r app.feedback_requests; c app_private.help_calls; cr app_private.ai_call_receipts;
  g app_private.principal_ai_grant; a app.attempts; allocation text:=nullif(current_setting('alunza.principal_ai_allocation',true),'');
  pair_cost numeric; prior app_private.help_calls;
begin
  perform app_private.help_worker_only();
  perform 1 from app.organizations where id=(select organization_id from app.feedback_requests where id=request) for update;
  select * into r from app.feedback_requests where id=request for update;
  if not app_private.help_job_live(request,token) or not r.context_fixed or
    app_private.help_retryable_rejection(phase_value,reason) is not true then return false; end if;
  if allocation is not null then
    select * into g from app_private.principal_ai_grant where allocation_id::text=allocation;
    select * into a from app.attempts where id=r.attempt_id;
    if g.allocation_id is null or app_private.principal_ai_attempt_mode(g,a) is null then return false; end if;
  end if;
  select * into prior from app_private.help_calls where request_id=request and content_rejection is not null;
  if found then return prior.phase=phase_value and prior.content_rejection=reason; end if;
  select * into c from app_private.help_calls where request_id=request and phase=phase_value and content_round=1;
  if c.state is distinct from 'COMPLETED' then return false; end if;
  if phase_value='REVIEW' then
    if c.result#>>'{verification,verdict}' is distinct from 'REJECT'
      or c.result#>>'{verification,reason}' is distinct from reason
      or c.result#>'{verification,source_refs}' is distinct from '[]'::jsonb then return false; end if;
  else
    if c.result->>'failure' is distinct from 'INVALID_OUTPUT' or c.result->>'rejectionReason' is distinct from reason
      or exists(select 1 from app_private.help_calls where request_id=request and phase='REVIEW') then return false; end if;
  end if;
  select * into cr from app_private.ai_call_receipts where help_request_id=request and phase=phase_value
    and logical_key=phase_value and attempt=1;
  -- Pure local test providers may run without a gateway. A metered provider
  -- needs a settled, identifiable response matching the application checkpoint.
  if cr.id is not null or allocation is not null or exists (
    select 1 from app_private.evaluation_owners where owner_kind='HELP' and owner_id=request) then
    if cr.state is distinct from 'COMPLETED' or cr.outcome is distinct from 'RESPONSE' or cr.aborted is true
      or cr.observed_model is distinct from cr.configuration->>'model'
      or (allocation is not null and cr.principal_allocation_id is distinct from g.allocation_id)
      or (phase_value='REVIEW' and cr.result->'verification' is distinct from c.result->'verification')
      or (phase_value='GENERATION' and (cr.failure->>'code' is distinct from 'INVALID_OUTPUT'
        or cr.failure->>'rejectionReason' is distinct from reason)) then return false; end if;
  end if;
  if allocation is not null then
    select sum(ceil((8000*(g.manifest#>>array['profiles',phase,'inputMicroUsdPerMillion'])::numeric+
      max_output*(g.manifest#>>array['profiles',phase,'outputMicroUsdPerMillion'])::numeric)/1000000))
      into pair_cost from (values('GENERATION',2048),('REVIEW',512)) limits(phase,max_output);
    if pair_cost is null or pair_cost>g.cap_micro_usd-g.reserved_micro_usd then return false; end if;
  end if;
  update app_private.help_calls set content_rejection=reason where request_id=request and phase=phase_value and content_round=1;
  return true;
end $$;

create function app_private.help_begin_call(request uuid, token uuid, phase_value text, round_value integer) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare r app.feedback_requests; call_value app_private.help_calls; authorized boolean;
begin
 perform app_private.help_worker_only();
 perform 1 from app.organizations where id=(select organization_id from app.feedback_requests where id=request) for update;
 select * into r from app.feedback_requests where id=request for update;
 if not app_private.help_job_live(request,token) then return jsonb_build_object('state','STOP'); end if;
 if phase_value is null or phase_value not in('EMBEDDING','GENERATION','REVIEW') or round_value is null or round_value not in (1,2)
   or (round_value=2 and phase_value='EMBEDDING') then raise exception using errcode='23514',message='INVALID_HELP_PHASE'; end if;
 select exists(select 1 from app_private.help_calls where request_id=request and content_rejection is not null) into authorized;
 if round_value=2 and not authorized then return jsonb_build_object('state','STOP'); end if;
 select * into call_value from app_private.help_calls where request_id=request and phase=phase_value and content_round=round_value;
 if call_value.state='COMPLETED' then return jsonb_build_object('state','COMPLETED','result',call_value.result); end if;
 if call_value.state='DISPATCHED' or (round_value=1 and authorized) then return jsonb_build_object('state','STOP'); end if;
 if phase_value in('GENERATION','REVIEW') and not r.context_fixed then raise exception using errcode='23514',message='MISSING_HELP_CONTEXT'; end if;
 if phase_value='GENERATION' and not exists(select 1 from app_private.help_inputs where request_id=request) then raise exception using errcode='23514',message='MISSING_HELP_INPUT'; end if;
 if phase_value='REVIEW' and not exists(select 1 from app_private.help_calls where request_id=request and phase='GENERATION'
   and content_round=round_value and state='COMPLETED' and (round_value=1 or result#>>'{candidate,status}'='SUPPORTED'))
   then raise exception using errcode='23514',message='MISSING_HELP_CANDIDATE'; end if;
 insert into app_private.help_calls(organization_id,request_id,phase,content_round,state) values(r.organization_id,r.id,phase_value,round_value,'DISPATCHED');
 return jsonb_build_object('state','DISPATCH');
end $$;
create or replace function app_private.help_begin_call(request uuid, token uuid, phase_value text) returns jsonb
language sql security definer set search_path=pg_catalog as $$select app_private.help_begin_call(request,token,phase_value,1)$$;

create function app_private.help_complete_call(request uuid, token uuid, phase_value text, result_value jsonb, usage_value jsonb, round_value integer) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$ begin
 perform app_private.help_worker_only();
 perform 1 from app.feedback_requests where id=request for update;
 if not app_private.help_job_live(request,token) then return false; end if;
 if result_value is null or octet_length(result_value::text)>262144 then raise exception using errcode='23514',message='INVALID_HELP_CHECKPOINT'; end if;
 update app_private.help_calls set state='COMPLETED',completed_at=clock_timestamp(),result=result_value,usage=usage_value
 where request_id=request and phase=phase_value and content_round=round_value and state='DISPATCHED'; return found;
end $$;
create or replace function app_private.help_complete_call(request uuid, token uuid, phase_value text, result_value jsonb, usage_value jsonb default null) returns boolean
language sql security definer set search_path=pg_catalog as $$select app_private.help_complete_call(request,token,phase_value,result_value,usage_value,1)$$;

-- The evaluation gateway uses the original phase as its first logical key.
-- A second transport attempt under the same key must never generate help.
alter function app_private.evaluation_reserve(jsonb,boolean) rename to evaluation_reserve_core;
revoke all on function app_private.evaluation_reserve_core(jsonb,boolean) from public,anon,authenticated,service_role,alunza_app;
create function app_private.evaluation_reserve(spec jsonb, required_value boolean) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare phase_value text:=spec->>'phase'; logical text:=spec->>'logicalKey'; request uuid;
begin
 if spec#>>'{owner,kind}'='HELP' then
   perform app_private.help_worker_only();
   request:=(spec#>>'{owner,id}')::uuid;
   if logical is null or logical not in (phase_value,phase_value||':content-retry') or coalesce((spec->>'attempt')::integer,1)<>1 then
     raise exception using errcode='23514',message='INVALID_HELP_CALL_KEY'; end if;
   if logical<>phase_value and (phase_value not in ('GENERATION','REVIEW') or not exists (
     select 1 from app_private.help_calls c where c.request_id=request and c.phase=phase_value and c.content_round=2
       and exists (select 1 from app_private.help_calls p where p.request_id=request and p.content_rejection is not null)))
     then raise exception using errcode='42501',message='HELP_CONTENT_RETRY_DENIED'; end if;
 end if;
 return app_private.evaluation_reserve_core(spec,required_value);
end $$;


create or replace function app_private.help_store_result(request uuid, rag jsonb, metadata_value jsonb, code_value text default null) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
declare r app.feedback_requests; a app.attempts; f uuid:=gen_random_uuid(); ref jsonb; pos integer:=0; scope_ok boolean; accepted_round integer;
begin
 select * into r from app.feedback_requests where id=request for update;
 if r.id is null or r.lifecycle_status not in('QUEUED','RUNNING') then return false; end if;
 select * into a from app.attempts where id=r.attempt_id;
 scope_ok:=app_private.help_scope_valid(r.id);
 if not scope_ok then rag:=app_private.help_fallback(a.technical_result->>'diagnosisCode','NO_EVIDENCE'); code_value:='EVIDENCE_REVOKED'; end if;
 if jsonb_typeof(rag)<>'object' or (select count(*) from jsonb_object_keys(rag))<>5
  or not(rag ?& array['diagnosis_code','explanation','hint','source_refs','status'])
  or rag->>'diagnosis_code' is distinct from a.technical_result->>'diagnosisCode'
  or jsonb_typeof(rag->'source_refs')<>'array' or jsonb_array_length(rag->'source_refs')>5
  or jsonb_typeof(rag->'explanation')<>'string' or jsonb_typeof(rag->'hint')<>'string'
  or rag->>'status' not in('SUPPORTED','NO_EVIDENCE','PROVIDER_UNAVAILABLE') then raise exception using errcode='23514',message='INVALID_HELP_RESULT'; end if;
 if (r.kind='FEEDBACK' and rag->>'hint'<>'') or (rag->>'status'<>'SUPPORTED' and (rag->>'hint'<>'' or jsonb_array_length(rag->'source_refs')<>0))
  or (rag->>'status'='SUPPORTED' and (jsonb_array_length(rag->'source_refs')=0 or (r.kind='HINT' and length(btrim(rag->>'hint'))=0))) then raise exception using errcode='23514',message='INVALID_HELP_RESULT'; end if;
 select case when exists(select 1 from app_private.help_calls where request_id=r.id and content_rejection is not null)
   then 2 else 1 end into accepted_round;
 if rag->>'status'='SUPPORTED' and not exists(select 1 from app_private.help_calls where request_id=r.id and content_round=accepted_round and phase='REVIEW' and state='COMPLETED'
  and result->'verification'->>'verdict'='ACCEPT') then raise exception using errcode='23514',message='UNREVIEWED_HELP'; end if;
 if rag->>'status'='SUPPORTED' and (not exists(select 1 from app_private.help_calls where request_id=r.id and content_round=accepted_round and phase='GENERATION' and state='COMPLETED' and result->'candidate'=rag)
 or not exists(select 1 from app_private.help_calls where request_id=r.id and content_round=accepted_round and phase='REVIEW' and state='COMPLETED'
  and result#>>'{verification,verdict}'='ACCEPT' and (result->'verification'->'source_refs') @> (rag->'source_refs') and (result->'verification'->'source_refs') <@ (rag->'source_refs'))) then raise exception using errcode='23514',message='HELP_REVIEW_MISMATCH'; end if;
 insert into app.feedbacks(id,organization_id,attempt_id,request_id,diagnosis_code,explanation,hint,rag_status,metadata,suppressed_at)
 values(f,r.organization_id,r.attempt_id,r.id,rag->>'diagnosis_code',rag->>'explanation',rag->>'hint',rag->>'status',coalesce(metadata_value,'{}'),case when scope_ok then null else clock_timestamp() end);
 for ref in select value from jsonb_array_elements(rag->'source_refs') loop
  if (select count(*) from jsonb_object_keys(ref))<>4 or not exists(select 1 from app_private.help_context_refs x where x.request_id=r.id and x.used
   and x.source_id=(ref->>'source_id')::uuid and x.source_version_id=(ref->>'source_version_id')::uuid and x.chunk_id=(ref->>'chunk_id')::uuid and x.locator=ref->>'locator') then raise exception using errcode='23514',message='INVALID_HELP_REFERENCE'; end if;
  insert into app.feedback_source_refs(organization_id,request_id,feedback_id,source_id,source_version_id,chunk_id,locator,position)
  values(r.organization_id,r.id,f,(ref->>'source_id')::uuid,(ref->>'source_version_id')::uuid,(ref->>'chunk_id')::uuid,ref->>'locator',pos);
  pos:=pos+1;
 end loop;
 update app.feedback_requests set lifecycle_status='SUCCEEDED',completed_at=clock_timestamp(),lease_token=null,lease_until=null,
 level_reserved=kind='HINT' and rag->>'status'='SUPPORTED',last_error_code=left(code_value,80) where id=r.id;
 return true;
end $$;

create or replace function app_private.help_claim() returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare r app.feedback_requests; token uuid:=gen_random_uuid(); diagnosis text;
begin
 perform app_private.help_worker_only();
 select * into r from app.feedback_requests where lifecycle_status='QUEUED'
 or(lifecycle_status='RUNNING' and(deadline_at<=clock_timestamp() or lease_until<=clock_timestamp())) order by requested_at,id for update skip locked limit 1;
 if r.id is null then return null; end if;
 select technical_result->>'diagnosisCode' into diagnosis from app.attempts where id=r.attempt_id;
 if not app_private.help_scope_valid(r.id) then perform app_private.help_store_result(r.id,app_private.help_fallback(diagnosis,'NO_EVIDENCE'),'{}','EVIDENCE_REVOKED'); return null; end if;
 if r.deadline_at<=clock_timestamp() or exists(select 1 from app_private.evaluation_owners o join app_private.evaluation_runs er on er.id=o.run_id
  where o.owner_kind='HELP' and o.owner_id=r.id and(er.state<>'RUNNING' or er.expires_at<=clock_timestamp())) then
  perform app_private.help_store_result(r.id,app_private.help_fallback(diagnosis,'PROVIDER_UNAVAILABLE'),'{}','DEADLINE_EXCEEDED'); return null;
 end if;
 -- Recover the exact logical call, including a typed model-response rejection
 -- that reached the ledger before the worker could commit its checkpoint.
 update app_private.help_calls hc set state='COMPLETED',completed_at=clock_timestamp(),
 result=coalesce(cr.result,jsonb_build_object('failure','INVALID_OUTPUT','rejectionReason',cr.failure->>'rejectionReason')),
 usage=coalesce(cr.result->'usage',jsonb_strip_nulls(jsonb_build_object('inputTokens',cr.input_tokens,'outputTokens',cr.output_tokens,'model',cr.observed_model,'requestId',cr.provider_request_id)))
 from app_private.ai_call_receipts cr where hc.request_id=r.id and hc.state='DISPATCHED'
   and cr.help_request_id=r.id and cr.phase=hc.phase and cr.attempt=1 and cr.state='COMPLETED'
   and cr.logical_key=case when hc.content_round=1 then hc.phase else hc.phase||':content-retry' end
   and (cr.result is not null or (cr.phase='GENERATION' and cr.outcome='RESPONSE' and cr.aborted is not true
     and cr.failure->>'code'='INVALID_OUTPUT' and app_private.help_retryable_rejection(cr.phase,cr.failure->>'rejectionReason')));
 if exists(select 1 from app_private.help_calls where request_id=r.id and state='DISPATCHED') then
  update app.feedback_requests set lifecycle_status='RUNNING',lease_token=token,lease_until=deadline_at where id=r.id; return null;
 end if;
 update app.feedback_requests set lifecycle_status='RUNNING',lease_token=token,lease_until=least(deadline_at,clock_timestamp()+interval '10 seconds') where id=r.id;
 return jsonb_build_object('id',r.id,'token',token,'attemptId',r.attempt_id,'kind',r.kind,'hintLevel',r.hint_level,'deadlineAt',r.deadline_at);
end $$;

revoke all on function app_private.help_retryable_rejection(text,text),
  app_private.help_authorize_content_retry(uuid,uuid,text,text),app_private.help_begin_call(uuid,uuid,text,integer),
  app_private.help_complete_call(uuid,uuid,text,jsonb,jsonb,integer),app_private.evaluation_reserve(jsonb,boolean)
  from public,anon,authenticated,service_role,alunza_app;
grant execute on function app_private.help_authorize_content_retry(uuid,uuid,text,text),app_private.help_begin_call(uuid,uuid,text,integer),
  app_private.help_complete_call(uuid,uuid,text,jsonb,jsonb,integer),app_private.evaluation_reserve(jsonb,boolean) to alunza_app;
reset role;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
