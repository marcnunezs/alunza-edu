-- Replace the cached-explanation lookup only. Existing keys, hints, historical
-- source access and the original function privileges are preserved.
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
set local role alunza_identity;
create or replace function app_private.help_reserve(attempt uuid, kind_value text, level_value integer, operation_key text, correlation uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare a app.attempts; r app.feedback_requests; k app.operation_keys; payload_hash text; level_next integer; ts timestamptz:=clock_timestamp(); request uuid;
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
 -- Lazily suppress stale prepared responses before examining the held level.
 for r in select * from app.feedback_requests where attempt_id=attempt and lifecycle_status='SUCCEEDED' loop
  if not app_private.help_scope_valid(r.id) then perform app_private.help_suppress(r.id); end if;
 end loop;
 if kind_value='FEEDBACK' then
  select q.* into r from app.feedback_requests q join app.feedbacks f on f.request_id=q.id where q.attempt_id=attempt and q.kind='FEEDBACK'
   and f.rag_status='SUPPORTED' and f.suppressed_at is null
   -- Keep historical answers visible. A fresh intention may replace a simulated
   -- explanation only on this authorized Azure installation and demo attempt.
   and not exists (
     select 1 from app_private.principal_ai_grant g
     cross join jsonb_array_elements(g.manifest->'help') scope
     where g.allocation_id::text=nullif(current_setting('alunza.principal_ai_allocation',true),'')
       and scope @> jsonb_build_object('organizationId',a.organization_id,'classId',a.class_id,
         'actorId',a.student_id,'activityId',a.activity_id,'exerciseVersionId',a.exercise_version_id)
       and (a.admitted_at>=g.activated_at or scope->'codeHashes' ? a.code_hash)
       and exists (
         select 1 from app_private.ai_call_receipts c
         where c.help_request_id=q.id and c.phase='GENERATION' and c.state='COMPLETED'
           and c.outcome='RESPONSE' and c.observed_model=c.configuration->>'model'
           and c.provider in ('TEST','UNSPECIFIED')
           and app_private.principal_ai_test_profile(c.phase,c.configuration)
       )
   ) order by q.requested_at desc limit 1;
  if r.id is not null then request:=r.id; end if;
 end if;
 if request is null then
  if exists(select 1 from app.feedback_requests where attempt_id=attempt and (lifecycle_status in('QUEUED','RUNNING') or level_reserved)) then raise exception using errcode='P0001',message='REQUEST_IN_PROGRESS'; end if;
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
reset role;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
