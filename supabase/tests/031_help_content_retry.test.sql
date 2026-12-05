begin;
grant alunza_app,alunza_identity to postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('a0310000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.actor(n int) returns void language sql as $$
  select set_config('app.actor_id',case when n > 0 then pg_temp.i(n)::text else '' end,true),
    set_config('app.session_id',case when n > 0 then pg_temp.i(100 + n)::text else '' end,true),
    set_config('app.organization_id',case when n > 0 then pg_temp.i(10)::text else '' end,true)
$$;
create temporary table fixture(key text primary key, val jsonb not null);
create function pg_temp.f(k text) returns jsonb language sql as $$ select val from fixture where key = k $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.i(n),'repair-test-'||n||'@alunza.test',now() from generate_series(1,3)n;
insert into auth.sessions(id,user_id) select pg_temp.i(100+n),pg_temp.i(n) from generate_series(1,3)n;
insert into app.profiles(id,display_name,email_normalized,account_state)
  select pg_temp.i(n),'Principal '||n,'repair-test-'||n||'@alunza.test','ACTIVE' from generate_series(1,3)n;
insert into app.organizations(id,code,name) values(pg_temp.i(10),'AI-031','Principal fixture');
insert into app.organization_memberships(organization_id,user_id,role,state,joined_at)
  select pg_temp.i(10),pg_temp.i(n),role,'ACTIVE',now() from (values(1,'ADMIN'),(2,'TEACHER'),(3,'STUDENT')) v(n,role);
insert into app.courses(id,organization_id,code,name,academic_period) values(pg_temp.i(11),pg_temp.i(10),'P','Programming','2026');
insert into app.classes(id,organization_id,course_id,teacher_id,code,name) values(pg_temp.i(12),pg_temp.i(10),pg_temp.i(11),pg_temp.i(2),'P','Programming');
insert into app.class_memberships(organization_id,class_id,user_id) values(pg_temp.i(10),pg_temp.i(12),pg_temp.i(3));
insert into app.exercises(id,organization_id,owner_id) values(pg_temp.i(13),pg_temp.i(10),pg_temp.i(2));
insert into app.exercise_versions(id,organization_id,exercise_id,version,title,statement,starter_code,difficulty,created_by)
  values(pg_temp.i(14),pg_temp.i(10),pg_temp.i(13),1,'Sum','Add a and b','module.exports.solve=(a,b)=>0;','BEGINNER',pg_temp.i(2));
insert into app_private.exercise_tests(organization_id,exercise_version_id,test_id,position,visibility,args,expected)
  values(pg_temp.i(10),pg_temp.i(14),'visible',0,'visible','[1,2]','3'),(pg_temp.i(10),pg_temp.i(14),'hidden',1,'hidden','[2,2]','4');
update app.exercises set current_version_id=pg_temp.i(14) where id=pg_temp.i(13);
insert into app.activities(id,organization_id,class_id,created_by,title,type) values(pg_temp.i(15),pg_temp.i(10),pg_temp.i(12),pg_temp.i(2),'Test','FORMATIVE');
insert into app.activity_exercises(id,organization_id,activity_id,exercise_version_id,position) values(pg_temp.i(16),pg_temp.i(10),pg_temp.i(15),pg_temp.i(14),0);
update app.activities set state='PUBLISHED' where id=pg_temp.i(15);
select pg_temp.actor(3);
insert into fixture values('submission', app_private.admit_practice_submit(pg_temp.i(17),pg_temp.i(15),pg_temp.i(16),pg_temp.i(14),
  'repair-test-submit',repeat('a',64),'module.exports.solve=(a,b)=>0;',null,'sql-test',pg_temp.i(18),true,2,4,10));
select pg_temp.actor(0);
select app_private.stage_practice_submit_result(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),
  '{"runnerVersion":"sql-test","diagnosisCode":"FAILED_TEST","terminationReason":"ASSERTION_FAILED","infrastructureStatus":"OK","visibleTestResults":[{"id":"visible","passed":false,"stdout":"","stderr":""}],"visiblePassed":0,"visibleTotal":1,"outputTruncated":false,"outputBytes":0,"runtimeMs":10,"lifecycleMs":20,"hiddenChecksPassed":false,"allRequiredPassed":false}',
  '[{"id":"hidden","passed":false}]');
insert into fixture values('attempt',app_private.finish_practice_submit(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),true));
select pg_temp.actor(3);
insert into fixture values('request',app_private.help_reserve((pg_temp.f('attempt')->>'attemptId')::uuid,'HINT',1,'repair-test-feedback',pg_temp.i(19)));
select pg_temp.actor(0);

insert into app.sources(id,organization_id,class_id,owner_id,title) values(pg_temp.i(30),pg_temp.i(10),pg_temp.i(12),pg_temp.i(2),'Fixture material');
insert into app.source_versions(id,organization_id,source_id,version,storage_object_key,original_name,format,mime_type,size_bytes,content_hash,created_by)
  values(pg_temp.i(31),pg_temp.i(10),pg_temp.i(30),1,'test/repair/fixture','fixture.txt','TXT','text/plain',10,repeat('c',64),pg_temp.i(2));
update app.sources set current_version_id=pg_temp.i(31) where id=pg_temp.i(30);
insert into app.source_index_generations(id,organization_id,source_id,source_version_id,generation_number)
  values(pg_temp.i(32),pg_temp.i(10),pg_temp.i(30),pg_temp.i(31),2);
insert into app.operation_keys(id,organization_id,actor_id,operation,key,payload_hash,state,resource_type,resource_id,response_status,response_body)
  values(pg_temp.i(33),pg_temp.i(10),pg_temp.i(1),'material.reindex','principal-fixture-job',repeat('c',64),'COMPLETED','source',pg_temp.i(30),202,'{}');
insert into app.material_jobs(id,organization_id,class_id,source_id,source_version_id,generation_id,requested_by,kind,operation_id,lifecycle_status,correlation_id)
  values(pg_temp.i(34),pg_temp.i(10),pg_temp.i(12),pg_temp.i(30),pg_temp.i(31),pg_temp.i(32),pg_temp.i(1),'REINDEX',pg_temp.i(33),'QUEUED',pg_temp.i(35));
insert into fixture values('reindex',jsonb_build_object('jobId',pg_temp.i(34)));
insert into fixture values
 ('embedding','{"id":"principal-fixture","model":"synthetic","dimensions":3,"fingerprint":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}'),
 ('generation','{"id":"principal-generate","model":"synthetic","fingerprint":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'),
 ('artifact','{"version":"help-evidence-2","origin":"AZURE","measurement":{"binding":{"configurationId":"principal-fixture","embeddingModel":"synthetic","dimensions":3}}}');
create function pg_temp.call(kind text, phase text, logical text, profile jsonb, inputs int, outputs int, actor int default null) returns uuid
language plpgsql as $$
declare target uuid; receipt uuid;
begin
  target := case when kind='HELP' then (pg_temp.f('request')->>'id')::uuid else (pg_temp.f('reindex')->>'jobId')::uuid end;
  insert into app_private.ai_call_receipts(organization_id,class_id,actor_id,owner_kind,owner_id,material_job_id,help_request_id,
    phase,logical_key,attempt,input_hash,configuration,provider,reserved_input_tokens,max_output_tokens)
  values(pg_temp.i(10),pg_temp.i(12),pg_temp.i(coalesce(actor,case when kind='HELP' then 3 else 1 end)),kind,target,
    case when kind='MATERIAL' then target end,case when kind='HELP' then target end,phase,logical,1,repeat('b',64),profile,'UNSPECIFIED',inputs,outputs)
  returning id into receipt;
  return receipt;
end $$;

insert into app_private.principal_ai_grant(allocation_id,cap_micro_usd,manifest,calibration_artifact,calibration_hash,embedding_fingerprint)
  values(pg_temp.i(40),500000,jsonb_build_object(
    'profiles',jsonb_build_object('EMBEDDING',pg_temp.f('embedding')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"0"}'::jsonb,
      'GENERATION',pg_temp.f('generation')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"1000000"}'::jsonb,
      'REVIEW',pg_temp.f('generation')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"1000000"}'::jsonb),
    'materials',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'actorId',pg_temp.i(1),
      'sourceId',pg_temp.i(30),'sourceVersionId',pg_temp.i(31),'sha256',repeat('c',64))),
    'help',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'activityId',pg_temp.i(15),
      'actorId',pg_temp.i(3),'exerciseVersionId',pg_temp.i(14),'codeHashes','[]'::jsonb))
    ),pg_temp.f('artifact'),repeat('e',64),repeat('f',64))
  on conflict(singleton) do update set cap_micro_usd=excluded.cap_micro_usd,reserved_micro_usd=0,
    manifest=excluded.manifest,embedding_fingerprint=excluded.embedding_fingerprint,calibration_artifact=excluded.calibration_artifact,
    calibration_hash=excluded.calibration_hash;
update app_private.principal_ai_grant set activated_at=(select admitted_at from app.attempts where id=(pg_temp.f('attempt')->>'attemptId')::uuid);
select set_config('alunza.principal_ai_allocation',(select allocation_id::text from app_private.principal_ai_grant),true);

insert into fixture values('materialReceipt',to_jsonb(pg_temp.call('MATERIAL','EMBEDDING','batch:0',pg_temp.f('embedding'),4,0)));
select ok((select app_private.evaluation_observe(id,dispatch_token,'{"phase":"EMBEDDING","outcome":"RESPONSE","model":"synthetic","usage":{"inputTokens":4,"outputTokens":0}}')
  from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),'settlement records actual response usage');
select is((select observed_cost from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),
  4::numeric,'normal Azure receipts retain observed cost separately from conservative reserves');
select ok((select app_private.evaluation_complete(id,dispatch_token,'{"vectors":[[1,0,0]]}')
  from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),'completed embedding retains its batch receipt');
update app.material_jobs set lifecycle_status='SUCCEEDED' where id=pg_temp.i(34);
update app.source_index_generations set configuration_id='principal-fixture',embedding_model='synthetic',
  embedding_dimension=3,chunk_count=1,indexed_at=now(),index_status='READY' where id=pg_temp.i(32);
insert into app.source_chunks(id,organization_id,source_id,source_version_id,generation_id,chunk_index,text,token_count,locator,content_hash,embedding)
  values(pg_temp.i(36),pg_temp.i(10),pg_temp.i(30),pg_temp.i(31),pg_temp.i(32),0,'Fixture material',4,'Lines 1-2',repeat('c',64),'[1,0,0]');
update app.source_versions set current_generation_id=pg_temp.i(32) where id=pg_temp.i(31);
create function pg_temp.rid() returns uuid language sql as $$select (pg_temp.f('request')->>'id')::uuid$$;
create function pg_temp.token() returns uuid language sql as $$select lease_token from app.feedback_requests where id=pg_temp.rid()$$;
create function pg_temp.start_work() returns void language plpgsql as $$
begin
  update app.feedback_requests set lifecycle_status='RUNNING',lease_token=gen_random_uuid(),
    lease_until=clock_timestamp()+interval '10 seconds',context_fixed=true where id=pg_temp.rid();
  insert into app_private.help_context_refs(organization_id,request_id,source_id,source_version_id,chunk_id,locator,distance,used)
    values(pg_temp.i(10),pg_temp.rid(),pg_temp.i(30),pg_temp.i(31),pg_temp.i(36),'Lines 1-2',0,true);
  insert into app_private.help_inputs(organization_id,request_id,input,metadata,context_hash)
    values(pg_temp.i(10),pg_temp.rid(),jsonb_build_object('chunks',jsonb_build_array(jsonb_build_object(
      'chunk_id',pg_temp.i(36),'source_version_id',pg_temp.i(31),'source_id',pg_temp.i(30),'locator','Lines 1-2','text','Fixture material'))),'{}',repeat('7',64));
end $$;
create function pg_temp.begin_phase(phase text, round_value int default 1) returns text language sql as $$
 select app_private.help_begin_call(pg_temp.rid(),pg_temp.token(),phase,round_value)->>'state'
$$;
create function pg_temp.spec(phase text, round_value int) returns jsonb language sql as $$
 select jsonb_build_object('owner',jsonb_build_object('kind','HELP','id',pg_temp.rid(),'token',pg_temp.token()),
   'phase',phase,'logicalKey',case when round_value=1 then phase else phase||':content-retry' end,'inputHash',repeat('6',64),
   'configuration',pg_temp.f('generation'),'reservedInputTokens',8000,'maxOutputTokens',case phase when 'GENERATION' then 2048 else 512 end)
$$;
create function pg_temp.receipt(phase text, round_value int) returns jsonb language sql as $$
 select app_private.evaluation_reserve(pg_temp.spec(phase,round_value),false)
$$;
create function pg_temp.settle(call_value jsonb, phase text, result_value jsonb, failure_value jsonb default null) returns boolean language plpgsql as $$
declare cid uuid:=(call_value->>'callId')::uuid; tok uuid:=(call_value->>'dispatchToken')::uuid;
begin
 return app_private.evaluation_observe(cid,tok,jsonb_build_object('phase',phase,'outcome','RESPONSE','model','synthetic',
   'usage',jsonb_build_object('inputTokens',5,'outputTokens',3))) and app_private.evaluation_complete(cid,tok,result_value,failure_value);
end $$;
create function pg_temp.checkpoint(phase text,n int,payload jsonb) returns boolean language sql as $$
 select app_private.help_complete_call(pg_temp.rid(),pg_temp.token(),phase,payload,null,n)
$$;
create function pg_temp.authorize(phase text, reason text) returns boolean language sql as $$
 select app_private.help_authorize_content_retry(pg_temp.rid(),pg_temp.token(),phase,reason)
$$;
insert into fixture values('candidate',jsonb_build_object('diagnosis_code','FAILED_TEST','explanation','Observe this attempt.','hint','What changes?','status','SUPPORTED',
  'source_refs',jsonb_build_array(jsonb_build_object('source_id',pg_temp.i(30),'source_version_id',pg_temp.i(31),'chunk_id',pg_temp.i(36),'locator','Lines 1-2'))));
insert into fixture values('revised',jsonb_set(pg_temp.f('candidate'),'{hint}','"Which value is returned?"'));
insert into fixture values('rejected','{"verification":{"verdict":"REJECT","reason":"INVALID_HINT_LEVEL","source_refs":[]}}');
select pg_temp.start_work();
insert into fixture values('deadline',to_jsonb((select deadline_at from app.feedback_requests where id=pg_temp.rid())));
select ok(not has_function_privilege('alunza_app','app_private.evaluation_reserve_core(jsonb,boolean)','execute'),'runtime cannot bypass the dispatch key guard');
select ok(not has_function_privilege('authenticated','app_private.help_authorize_content_retry(uuid,uuid,text,text)','execute'),'browser roles cannot authorize a correction');
select is(pg_temp.begin_phase('GENERATION',2),'STOP','a second generation requires durable evidence');
select throws_ok($$select pg_temp.receipt('GENERATION',2)$$,'42501','HELP_CONTENT_RETRY_DENIED','a caller cannot purchase a correction without its checkpoint');
select throws_ok($$select app_private.evaluation_reserve(pg_temp.spec('GENERATION',1)||'{"logicalKey":"GENERATION:other"}'::jsonb,false)$$,
 '23514','INVALID_HELP_CALL_KEY','changing the logical key cannot buy an extra call');
select throws_ok($$select app_private.evaluation_reserve(pg_temp.spec('GENERATION',1)||'{"attempt":2}'::jsonb,false)$$,
 '23514','INVALID_HELP_CALL_KEY','help does not allow automatic transport retries');
select is(pg_temp.begin_phase('GENERATION'),'DISPATCH','the original generation starts normally');
insert into fixture values('gen1',pg_temp.receipt('GENERATION',1));
select ok(not pg_temp.authorize('GENERATION','PRESCRIBED_EDIT'),'an uncertain dispatch does not authorize regeneration');
select ok(pg_temp.settle(pg_temp.f('gen1'),'GENERATION',jsonb_build_object('candidate',pg_temp.f('candidate'))),'the first generation receipt is complete');
select ok(pg_temp.checkpoint('GENERATION',1,jsonb_build_object('candidate',pg_temp.f('candidate'))),'the original candidate is durable');
select ok(not pg_temp.authorize('GENERATION','PRESCRIBED_EDIT'),'a caller cannot assert a rejection over a successful generation');
select is(pg_temp.begin_phase('REVIEW'),'DISPATCH','first review uses the original phase key');
insert into fixture values('review1',pg_temp.receipt('REVIEW',1));
select ok(pg_temp.settle(pg_temp.f('review1'),'REVIEW',pg_temp.f('rejected')),'the reviewer returned a settled content rejection');
select ok(pg_temp.checkpoint('REVIEW',1,pg_temp.f('rejected')),'the app checkpoint preserves that verdict');
select ok(not pg_temp.authorize('REVIEW','UNADAPTED_RESPONSE'),'the durable rejection has to match the actual reason');
select ok(not pg_temp.authorize('REVIEW','INSTRUCTION_INJECTION'),'a safety rejection cannot trigger another generation');
update app_private.principal_ai_grant set cap_micro_usd=reserved_micro_usd+1;
select ok(not pg_temp.authorize('REVIEW','INVALID_HINT_LEVEL'),'remaining capacity must cover both new phases');
update app_private.principal_ai_grant set cap_micro_usd=500000;
select ok(pg_temp.authorize('REVIEW','INVALID_HINT_LEVEL'),'the approved reviewer verdict authorizes one correction');
select ok(pg_temp.authorize('REVIEW','INVALID_HINT_LEVEL'),'the same authorization is idempotent');
select throws_ok($$select pg_temp.begin_phase('EMBEDDING',2)$$,'23514','INVALID_HELP_PHASE','the query embedding cannot be repeated');
select throws_ok($$select pg_temp.begin_phase('GENERATION',3)$$,'23514','INVALID_HELP_PHASE','a third candidate is impossible');
select throws_ok($$select pg_temp.begin_phase('REVIEW',2)$$,'23514','MISSING_HELP_CANDIDATE','the original candidate cannot unlock review of a corrected answer');
select is(pg_temp.begin_phase('GENERATION',2),'DISPATCH','the second generation uses its own durable slot');
insert into fixture values('gen2',pg_temp.receipt('GENERATION',2));
select is(pg_temp.receipt('GENERATION',2)->>'state','STOP','concurrent or repeated dispatch is fenced');
select is(pg_temp.begin_phase('GENERATION',2),'STOP','an uncertain second slot is never reissued');
update app.feedback_requests set lease_until=clock_timestamp()-interval '1 millisecond' where id=pg_temp.rid();
select ok(app_private.help_claim() is null,'lost lease cannot recover round two using the already completed first receipt');
select is(pg_temp.begin_phase('GENERATION',2),'STOP','the original worker remains fenced after an uncertain claim');
select is((select state from app_private.help_calls where request_id=pg_temp.rid() and phase='GENERATION' and content_round=2),
 'DISPATCHED','the uncertain slot remains fenced');
select ok(pg_temp.settle(pg_temp.f('gen2'),'GENERATION',jsonb_build_object('candidate',pg_temp.f('revised'))),'a late observer can settle its own receipt');
select is(app_private.help_claim()->>'id',pg_temp.rid()::text,'the late exact generation wakes recovery immediately without a second lease expiry');
select is(app_private.help_begin_call(pg_temp.rid(),pg_temp.token(),'GENERATION',2)#>'{result,candidate}',pg_temp.f('revised'),'recovery restored the corrected candidate only');
select is(pg_temp.receipt('GENERATION',2)->>'state','COMPLETED','reading a settled reservation does not charge again');
select is(pg_temp.begin_phase('REVIEW',2),'DISPATCH','the corrected candidate must obtain an independent review');
insert into fixture values('review2',pg_temp.receipt('REVIEW',2));
insert into fixture values('accepted',jsonb_build_object('verification',jsonb_build_object('verdict','ACCEPT','reason','SUPPORTED','source_refs',pg_temp.f('revised')->'source_refs')));
update app.feedback_requests set lease_until=clock_timestamp()-interval '1 millisecond' where id=pg_temp.rid();
select ok(app_private.help_claim() is null,'a pending corrected review cannot reuse the settled original rejection');
select ok(pg_temp.settle(pg_temp.f('review2'),'REVIEW',pg_temp.f('accepted')),'second review settled under its own logical key');
select is(app_private.help_claim()->>'id',pg_temp.rid()::text,'the late ACCEPT wakes its own review slot before the deadline');
select is(app_private.help_begin_call(pg_temp.rid(),pg_temp.token(),'REVIEW',2)->'result',pg_temp.f('accepted'),
 'the worker reads the recovered second review without another provider call');
select throws_ok($$select app_private.help_finish(pg_temp.rid(),pg_temp.token(),pg_temp.f('candidate'),'{}')$$,
 '23514','HELP_REVIEW_MISMATCH','the accepted corrected review cannot publish the rejected original candidate');
select ok(app_private.help_finish(pg_temp.rid(),pg_temp.token(),pg_temp.f('revised'),'{}'),'only the corrected, reviewed result is published');
select is((select count(*) from app.feedbacks where request_id=pg_temp.rid()),1::bigint,'the hint level has just one published response');
select is((select hint_level from app.feedback_requests where id=pg_temp.rid()),1,'correction did not consume another hint level');
select is((select to_jsonb(deadline_at) from app.feedback_requests where id=pg_temp.rid()),pg_temp.f('deadline'),'correction never extended the original deadline');
select is((select count(*) from app_private.ai_call_receipts where help_request_id=pg_temp.rid()),4::bigint,'only four distinct generation and review charges exist');
select is((select reserved_micro_usd from app_private.principal_ai_grant),53120::bigint,'every actual dispatch reserved its usual bound exactly once');

-- Recover a rejected response in the gap between ledger settlement and app
-- checkpoint. Delivery of the preceding hint is an ordinary student ACK.
select pg_temp.actor(3);
select app_private.help_feedback((select id from app.feedbacks where request_id=pg_temp.rid())) is not null;
select app_private.help_viewed(f.id,f.presentation_token) is not null from app.feedbacks f where request_id=pg_temp.rid();
update fixture set val=app_private.help_reserve((pg_temp.f('attempt')->>'attemptId')::uuid,'HINT',2,'second-hint-request',pg_temp.i(91)) where key='request';
select pg_temp.actor(0);
select pg_temp.start_work();
select is(pg_temp.begin_phase('GENERATION'),'DISPATCH','a new request starts with round one');
insert into fixture values('bad-generation',pg_temp.receipt('GENERATION',1));
select ok(pg_temp.settle(pg_temp.f('bad-generation'),'GENERATION',null,
 '{"code":"INVALID_OUTPUT","retryable":false,"rejectionReason":"PRESCRIBED_EDIT"}'),'the ledger records only the typed reason after observing the response');
update app.feedback_requests set lease_until=clock_timestamp()-interval '1 millisecond' where id=pg_temp.rid();
select is(app_private.help_claim()->>'id',pg_temp.rid()::text,'claim reconciles a settled content rejection after a crash');
select is(app_private.help_begin_call(pg_temp.rid(),pg_temp.token(),'GENERATION',1)#>>'{result,rejectionReason}','PRESCRIBED_EDIT','the worker can recover the exact reason');
select ok(not pg_temp.authorize('GENERATION','REFUSAL'),'a refusal cannot authorize regeneration');
select ok(not pg_temp.authorize('GENERATION','MODEL_MISMATCH'),'model mismatch is not a content correction');
select ok(pg_temp.authorize('GENERATION','PRESCRIBED_EDIT'),'the matching recorded response allows one correction');
update app.sources set visibility='HIDDEN' where id=pg_temp.i(30);
select is(pg_temp.begin_phase('GENERATION',2),'STOP','source revocation cancels an already authorized retry');
update app.sources set visibility='VISIBLE' where id=pg_temp.i(30);
update app.feedback_requests set requested_at=clock_timestamp()-interval '16 seconds',deadline_at=clock_timestamp()-interval '1 second' where id=pg_temp.rid();
select is(pg_temp.begin_phase('GENERATION',2),'STOP','expired deadlines fence the retry');
select ok(not pg_temp.authorize('GENERATION','PRESCRIBED_EDIT'),'even an idempotent authorization requires a live job');
select * from finish();
rollback;
