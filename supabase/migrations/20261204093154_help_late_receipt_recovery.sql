-- A lost worker has a fenced, expired lease. Do not replace it with a live
-- lease up to the deadline: its original in-flight receipt may settle later.
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
set local role alunza_identity;

create function app_private.help_settled_call(request uuid, phase_value text, round_value integer)
returns table(result jsonb,usage jsonb)
language sql stable set search_path=pg_catalog as $$
 select coalesce(cr.result,jsonb_build_object('failure','INVALID_OUTPUT','rejectionReason',cr.failure->>'rejectionReason')),
   coalesce(cr.result->'usage',jsonb_strip_nulls(jsonb_build_object('inputTokens',cr.input_tokens,
     'outputTokens',cr.output_tokens,'model',cr.observed_model,'requestId',cr.provider_request_id)))
 from app_private.ai_call_receipts cr
 where cr.help_request_id=request and cr.phase=phase_value and cr.attempt=1 and cr.state='COMPLETED'
   and cr.logical_key=case when round_value=1 then phase_value else phase_value||':content-retry' end
   and (cr.result is not null or (cr.phase='GENERATION' and cr.outcome='RESPONSE' and cr.aborted is not true
     and cr.failure->>'code'='INVALID_OUTPUT' and app_private.help_retryable_rejection(cr.phase,cr.failure->>'rejectionReason')));
$$;
revoke all on function app_private.help_settled_call(uuid,text,integer) from public,anon,authenticated,service_role,alunza_app;


create or replace function app_private.help_claim() returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare r app.feedback_requests; token uuid:=gen_random_uuid(); diagnosis text;
begin
 perform app_private.help_worker_only();
 select q.* into r from app.feedback_requests q where q.lifecycle_status='QUEUED'
 or (q.lifecycle_status='RUNNING' and (q.deadline_at<=clock_timestamp() or
   (q.lease_until<=clock_timestamp() and (
     not exists (
       select 1 from app_private.help_calls hc where hc.request_id=q.id and hc.state='DISPATCHED'
         and not exists(select 1 from app_private.help_settled_call(q.id,hc.phase,hc.content_round)))
     or not app_private.help_scope_valid(q.id)
     or exists(select 1 from app_private.evaluation_owners o join app_private.evaluation_runs er on er.id=o.run_id
       where o.owner_kind='HELP' and o.owner_id=q.id and (er.state<>'RUNNING' or er.expires_at<=clock_timestamp()))))))
 order by q.requested_at,q.id for update of q skip locked limit 1;
 if r.id is null then return null; end if;
 select technical_result->>'diagnosisCode' into diagnosis from app.attempts where id=r.attempt_id;
 if not app_private.help_scope_valid(r.id) then perform app_private.help_store_result(r.id,app_private.help_fallback(diagnosis,'NO_EVIDENCE'),'{}','EVIDENCE_REVOKED'); return null; end if;
 if r.deadline_at<=clock_timestamp() or exists(select 1 from app_private.evaluation_owners o join app_private.evaluation_runs er on er.id=o.run_id
  where o.owner_kind='HELP' and o.owner_id=r.id and(er.state<>'RUNNING' or er.expires_at<=clock_timestamp())) then
  perform app_private.help_store_result(r.id,app_private.help_fallback(diagnosis,'PROVIDER_UNAVAILABLE'),'{}','DEADLINE_EXCEEDED'); return null;
 end if;
 -- Every dispatched slot has its own immutable completed receipt. A later
 -- response becomes eligible on the next claim; an unresolved slot is never
 -- handed to a new worker. Other requests can progress while it is pending.
 with settled as (
   select hc.phase,hc.content_round,cr.result,cr.usage from app_private.help_calls hc
   cross join lateral app_private.help_settled_call(r.id,hc.phase,hc.content_round) cr
   where hc.request_id=r.id and hc.state='DISPATCHED'
 )
 update app_private.help_calls hc set state='COMPLETED',completed_at=clock_timestamp(),result=s.result,usage=s.usage
 from settled s where hc.request_id=r.id and hc.phase=s.phase and hc.content_round=s.content_round and hc.state='DISPATCHED';
 update app.feedback_requests set lifecycle_status='RUNNING',lease_token=token,lease_until=least(deadline_at,clock_timestamp()+interval '10 seconds') where id=r.id;
 return jsonb_build_object('id',r.id,'token',token,'attemptId',r.attempt_id,'kind',r.kind,'hintLevel',r.hint_level,'deadlineAt',r.deadline_at);
end $$;

reset role;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
