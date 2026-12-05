begin;
grant alunza_app to postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('a0290000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.actor(n int) returns void language sql as $$
  select set_config('app.actor_id',case when n > 0 then pg_temp.i(n)::text else '' end,true),
    set_config('app.session_id',case when n > 0 then pg_temp.i(100 + n)::text else '' end,true),
    set_config('app.organization_id',case when n > 0 then pg_temp.i(10)::text else '' end,true)
$$;
create temporary table fixture(key text primary key, val jsonb not null);
create function pg_temp.f(k text) returns jsonb language sql as $$ select val from fixture where key = k $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.i(n),'principal-cache-'||n||'@alunza.test',now() from generate_series(1,3)n;
insert into auth.sessions(id,user_id) select pg_temp.i(100+n),pg_temp.i(n) from generate_series(1,3)n;
insert into app.profiles(id,display_name,email_normalized,account_state)
  select pg_temp.i(n),'Principal '||n,'principal-cache-'||n||'@alunza.test','ACTIVE' from generate_series(1,3)n;
insert into app.organizations(id,code,name) values(pg_temp.i(10),'AI-029','Principal fixture');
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
  'principal-cache-submit',repeat('a',64),'module.exports.solve=(a,b)=>0;',null,'sql-test',pg_temp.i(18),true,2,4,10));
select pg_temp.actor(0);
select app_private.stage_practice_submit_result(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),
  '{"runnerVersion":"sql-test","diagnosisCode":"FAILED_TEST","terminationReason":"ASSERTION_FAILED","infrastructureStatus":"OK","visibleTestResults":[{"id":"visible","passed":false,"stdout":"","stderr":""}],"visiblePassed":0,"visibleTotal":1,"outputTruncated":false,"outputBytes":0,"runtimeMs":10,"lifecycleMs":20,"hiddenChecksPassed":false,"allRequiredPassed":false}',
  '[{"id":"hidden","passed":false}]');
insert into fixture values('attempt',app_private.finish_practice_submit(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),true));
select pg_temp.actor(3);

insert into app.sources(id,organization_id,class_id,owner_id,title)
  values(pg_temp.i(30),pg_temp.i(10),pg_temp.i(12),pg_temp.i(2),'Funciones y retorno');
insert into app.source_versions(id,organization_id,source_id,version,storage_object_key,original_name,format,mime_type,size_bytes,content_hash,created_by)
  values(pg_temp.i(31),pg_temp.i(10),pg_temp.i(30),1,'cache/fixture','fixture.txt','TXT','text/plain',12,repeat('c',64),pg_temp.i(2));
insert into app.source_index_generations(id,organization_id,source_id,source_version_id,generation_number,index_status,configuration_id,embedding_model,embedding_dimension,chunk_count,indexed_at)
  values(pg_temp.i(32),pg_temp.i(10),pg_temp.i(30),pg_temp.i(31),1,'READY','cache-fixture','synthetic',3,1,now());
insert into app.source_chunks(id,organization_id,source_id,source_version_id,generation_id,chunk_index,text,token_count,locator,content_hash,embedding)
  values(pg_temp.i(33),pg_temp.i(10),pg_temp.i(30),pg_temp.i(31),pg_temp.i(32),0,'Return a value.',4,'Lines 1-2',repeat('d',64),'[1,0,0]');
update app.source_versions set current_generation_id=pg_temp.i(32) where id=pg_temp.i(31);
update app.sources set current_version_id=pg_temp.i(31) where id=pg_temp.i(30);

create function pg_temp.reserve_cache(k text) returns jsonb language sql as $$
  select app_private.help_reserve((pg_temp.f('attempt')->>'attemptId')::uuid,'FEEDBACK',null,k,pg_temp.i(19))
$$;
-- The exercise is about cache selection. Supply the persisted results of two
-- already completed providers, including the unlabelled legacy TEST receipt.
create function pg_temp.published(rid uuid, fid uuid, generation_origin text) returns void
language plpgsql as $$
declare response jsonb; conf jsonb; allocation uuid;
begin
  response:=jsonb_build_object('diagnosis_code','FAILED_TEST','explanation',generation_origin,'hint','','status','SUPPORTED',
    'source_refs',jsonb_build_array(jsonb_build_object('source_id',pg_temp.i(30),'source_version_id',pg_temp.i(31),'chunk_id',pg_temp.i(33),'locator','Lines 1-2')));
  if generation_origin='UNSPECIFIED' then
    -- These public profile fields and the fingerprint are emitted by the real TEST factory.
    conf:='{"id":"help-fixture-v1","model":"test-fixture-only","fingerprint":"28dd701dc2218bd002dcb761e9ef27757dcd8d2c38900bfb5aa258616c3a7839"}';
  else
    select allocation_id, manifest#>'{profiles,GENERATION}' into allocation,conf from app_private.principal_ai_grant;
  end if;
  insert into app_private.help_context_refs(organization_id,request_id,source_id,source_version_id,chunk_id,locator,distance,used)
    values(pg_temp.i(10),rid,pg_temp.i(30),pg_temp.i(31),pg_temp.i(33),'Lines 1-2',0,true);
  insert into app.feedbacks(id,organization_id,attempt_id,request_id,diagnosis_code,explanation,hint,rag_status)
    values(fid,pg_temp.i(10),(pg_temp.f('attempt')->>'attemptId')::uuid,rid,'FAILED_TEST',generation_origin,'','SUPPORTED');
  insert into app.feedback_source_refs(organization_id,request_id,feedback_id,source_id,source_version_id,chunk_id,locator,position)
    values(pg_temp.i(10),rid,fid,pg_temp.i(30),pg_temp.i(31),pg_temp.i(33),'Lines 1-2',0);
  insert into app_private.ai_call_receipts(organization_id,class_id,actor_id,owner_kind,owner_id,help_request_id,phase,
    logical_key,attempt,input_hash,configuration,provider,reserved_input_tokens,max_output_tokens,state,settled_at,outcome,observed_model,result,principal_allocation_id)
    values(pg_temp.i(10),pg_temp.i(12),pg_temp.i(3),'HELP',rid,rid,'GENERATION','generate',1,repeat('a',64),
      conf,generation_origin,8000,2048,'COMPLETED',now(),'RESPONSE',conf->>'model',jsonb_build_object('candidate',response),allocation);
  update app.feedback_requests set lifecycle_status='SUCCEEDED',completed_at=clock_timestamp() where id=rid;
end $$;

select set_config('alunza.principal_ai_allocation','',true);
insert into fixture values('old',pg_temp.reserve_cache('cache-original-key'));
alter table app_private.ai_call_receipts disable trigger principal_ai_guard_dispatch;
select pg_temp.published((pg_temp.f('old')->>'id')::uuid,pg_temp.i(40),'UNSPECIFIED');
alter table app_private.ai_call_receipts enable trigger principal_ai_guard_dispatch;
select is(pg_temp.reserve_cache('cache-without-azure')->>'feedbackId',pg_temp.i(40)::text,
  'Without principal Azure a new key still reuses the supported explanation');

-- Preserve the physical allocation ID when a local installation is enrolled.
-- All fixture membership, data and grant changes are rolled back together.
insert into app_private.principal_ai_grant(allocation_id,cap_micro_usd,manifest,calibration_artifact,calibration_hash,embedding_fingerprint)
  values(pg_temp.i(45),1000000,jsonb_build_object('materials',jsonb_build_array('{}'::jsonb),
    'profiles',jsonb_build_object('EMBEDDING',jsonb_build_object('id','emb','model','synthetic','dimensions',3,'fingerprint',repeat('b',64)),
      'GENERATION',jsonb_build_object('id','gen','model','synthetic','fingerprint',repeat('a',64)),'REVIEW','{}'::jsonb),
    'help',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'activityId',pg_temp.i(15),
      'actorId',pg_temp.i(3),'exerciseVersionId',pg_temp.i(14),'codeHashes','[]'::jsonb))),
    '{"version":"help-evidence-2","origin":"AZURE","measurement":{"binding":{"configurationId":"emb","embeddingModel":"synthetic","dimensions":3}}}',
    repeat('e',64),repeat('b',64))
  on conflict (singleton) do update set manifest=excluded.manifest,activated_at=clock_timestamp(),
    calibration_artifact=excluded.calibration_artifact,calibration_hash=excluded.calibration_hash,embedding_fingerprint=excluded.embedding_fingerprint;
select set_config('alunza.principal_ai_allocation',(select allocation_id::text from app_private.principal_ai_grant),true);
select is(pg_temp.reserve_cache('cache-outside-grant')->>'feedbackId',pg_temp.i(40)::text,
  'A historical attempt outside the approved code scope keeps the original cache');
update app_private.principal_ai_grant set manifest=jsonb_set(manifest,'{help,0,codeHashes}',
  jsonb_build_array((select code_hash from app.attempts where id=(pg_temp.f('attempt')->>'attemptId')::uuid)));
select is(pg_temp.reserve_cache('cache-original-key')->>'feedbackId',pg_temp.i(40)::text,
  'The original idempotency key replays its TEST answer after activation');
insert into fixture values('new',pg_temp.reserve_cache('cache-new-azure-key'));
select is(pg_temp.f('new')->>'state','QUEUED','A new key creates work for an approved attempt with only a TEST answer');
select isnt(pg_temp.f('new')->>'id',pg_temp.f('old')->>'id','The Azure request has its own identity');
select is(pg_temp.reserve_cache('cache-new-azure-key')->>'id',pg_temp.f('new')->>'id','Replaying the new key while queued keeps it idempotent');
alter table app_private.ai_call_receipts disable trigger principal_ai_guard_dispatch;
select pg_temp.published((pg_temp.f('new')->>'id')::uuid,pg_temp.i(41),'AZURE');
alter table app_private.ai_call_receipts enable trigger principal_ai_guard_dispatch;
select is(pg_temp.reserve_cache('cache-after-generation')->>'feedbackId',pg_temp.i(41)::text,
  'A completed Azure explanation is reused with a third key');
select is(pg_temp.reserve_cache('cache-original-key')->>'feedbackId',pg_temp.i(40)::text,
  'Even after real generation the original key continues to replay TEST');
select is((select count(*) from app.feedback_requests where attempt_id=(pg_temp.f('attempt')->>'attemptId')::uuid),2::bigint,
  'Replays do not create redundant requests');
select is((select count(*) from jsonb_array_elements(app_private.help_history((pg_temp.f('attempt')->>'attemptId')::uuid,null,20)->'items') item
  where (item->>'id')::uuid in (pg_temp.i(40),pg_temp.i(41)) and (item->>'available')::boolean),2::bigint,
  'The authorized student still sees both original and generated explanations');
select * from finish();
rollback;
