begin;
grant alunza_app to postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('a0280000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.actor(n int) returns void language sql as $$
  select set_config('app.actor_id',case when n > 0 then pg_temp.i(n)::text else '' end,true),
    set_config('app.session_id',case when n > 0 then pg_temp.i(100 + n)::text else '' end,true),
    set_config('app.organization_id',case when n > 0 then pg_temp.i(10)::text else '' end,true)
$$;
create temporary table fixture(key text primary key, val jsonb not null);
create function pg_temp.f(k text) returns jsonb language sql as $$ select val from fixture where key = k $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.i(n),'principal-test-'||n||'@alunza.test',now() from generate_series(1,3)n;
insert into auth.sessions(id,user_id) select pg_temp.i(100+n),pg_temp.i(n) from generate_series(1,3)n;
insert into app.profiles(id,display_name,email_normalized,account_state)
  select pg_temp.i(n),'Principal '||n,'principal-test-'||n||'@alunza.test','ACTIVE' from generate_series(1,3)n;
insert into app.organizations(id,code,name) values(pg_temp.i(10),'AI-028','Principal fixture');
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
  'principal-test-submit',repeat('a',64),'module.exports.solve=(a,b)=>0;',null,'sql-test',pg_temp.i(18),true,2,4,10));
select pg_temp.actor(0);
select app_private.stage_practice_submit_result(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),
  '{"runnerVersion":"sql-test","diagnosisCode":"FAILED_TEST","terminationReason":"ASSERTION_FAILED","infrastructureStatus":"OK","visibleTestResults":[{"id":"visible","passed":false,"stdout":"","stderr":""}],"visiblePassed":0,"visibleTotal":1,"outputTruncated":false,"outputBytes":0,"runtimeMs":10,"lifecycleMs":20,"hiddenChecksPassed":false,"allRequiredPassed":false}',
  '[{"id":"hidden","passed":false}]');
insert into fixture values('attempt',app_private.finish_practice_submit(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),true));
select pg_temp.actor(3);
insert into fixture values('request',app_private.help_reserve((pg_temp.f('attempt')->>'attemptId')::uuid,'FEEDBACK',null,'principal-test-feedback',pg_temp.i(19)));
select pg_temp.actor(0);

insert into app.sources(id,organization_id,class_id,owner_id,title) values(pg_temp.i(30),pg_temp.i(10),pg_temp.i(12),pg_temp.i(2),'Fixture material');
insert into app.source_versions(id,organization_id,source_id,version,storage_object_key,original_name,format,mime_type,size_bytes,content_hash,created_by)
  values(pg_temp.i(31),pg_temp.i(10),pg_temp.i(30),1,'test/principal/fixture','fixture.txt','TXT','text/plain',10,repeat('c',64),pg_temp.i(2));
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

select ok(not has_table_privilege('alunza_app','app_private.principal_ai_grant','insert,update,delete,select'), 'runtime cannot read, issue or reset its allocation');
select ok(not has_function_privilege('authenticated','app_private.principal_ai_calibration_hash(jsonb,text)','execute'),'browser cannot access the calibration binding');
insert into fixture values('legacyReceipt',to_jsonb(pg_temp.call('HELP','EMBEDDING','legacy',pg_temp.f('embedding'),500,0)));
select is((select provider from app_private.ai_call_receipts where id=(pg_temp.f('legacyReceipt')#>>'{}')::uuid),
  'UNSPECIFIED','an unrelated environment without an allocation retains the original accounting');
select set_config('alunza.principal_ai_allocation',pg_temp.i(40)::text,true);
select throws_ok($$select pg_temp.call('HELP','EMBEDDING','missing',pg_temp.f('embedding'),500,0)$$,
  '42501','PRINCIPAL_AI_ALLOCATION_REQUIRED','principal refuses dispatch if the database lost its grant');
insert into app_private.principal_ai_grant(allocation_id,cap_micro_usd,manifest,calibration_artifact,calibration_hash,embedding_fingerprint)
  values(pg_temp.i(40),36000,jsonb_build_object(
    'profiles',jsonb_build_object('EMBEDDING',pg_temp.f('embedding')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"0"}'::jsonb,
      'GENERATION',pg_temp.f('generation')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"1000000"}'::jsonb,
      'REVIEW',pg_temp.f('generation')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"1000000"}'::jsonb),
    'materials',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'actorId',pg_temp.i(1),
      'sourceId',pg_temp.i(30),'sourceVersionId',pg_temp.i(31),'sha256',repeat('c',64))),
    'help',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'activityId',pg_temp.i(15),
      'actorId',pg_temp.i(3),'exerciseVersionId',pg_temp.i(14),'codeHashes','[]'::jsonb))
    ),pg_temp.f('artifact'),repeat('e',64),repeat('f',64));
select set_config('alunza.principal_ai_allocation','',true);
select throws_ok($$select pg_temp.call('HELP','EMBEDDING','denied',pg_temp.f('embedding'),500,0)$$,
  '42501','PRINCIPAL_AI_ALLOCATION_REQUIRED','an installed principal grant rejects Azure without its connection binding');
insert into fixture values('testReceipt',to_jsonb(pg_temp.call('HELP','EMBEDDING','test-only',jsonb_build_object('id','test','model','local','dimensions',3,'fingerprint',
  encode(sha256(convert_to('{"origin":"TEST","phase":"EMBEDDING","id":"test","model":"local","dimensions":3}','UTF8')),'hex')),500,0)));
select is((select provider from app_private.ai_call_receipts where id=(pg_temp.f('testReceipt')#>>'{}')::uuid),'TEST','genuine TEST fingerprints identify a local receipt without a charge');
select set_config('alunza.principal_ai_allocation',pg_temp.i(40)::text,true);
select is(app_private.principal_ai_calibration_hash(pg_temp.f('artifact'),repeat('f',64)),repeat('e',64),'exact artifact and embedding fingerprint resolve the trusted hash');
select is(app_private.principal_ai_calibration_hash(pg_temp.f('artifact')||'{"origin":"TEST"}',repeat('f',64)),null,'changing the artifact invalidates trust');
select is(app_private.principal_ai_calibration_hash(pg_temp.f('artifact'),repeat('0',64)),null,'changing the deployment invalidates trust');
select throws_ok($$select pg_temp.call('MATERIAL','EMBEDDING','denied',pg_temp.f('embedding'),4,0,2)$$,
  '42501','PRINCIPAL_AI_SCOPE_DENIED','different material actor is refused before embedding');
select throws_ok($$select pg_temp.call('HELP','EMBEDDING','denied',pg_temp.f('embedding'),500,0)$$,
  '42501','PRINCIPAL_AI_SCOPE_DENIED','old attempts are not authorized by student identity alone');
update app_private.principal_ai_grant set manifest=jsonb_set(manifest,'{help,0,codeHashes}',
  jsonb_build_array((select code_hash from app.attempts where id=(pg_temp.f('attempt')->>'attemptId')::uuid)));
select throws_ok($$select pg_temp.call('HELP','EMBEDDING','denied',pg_temp.f('embedding')||'{"fingerprint":"wrong"}',500,0)$$,
  '23514','INVALID_PRINCIPAL_AI_PROFILE','changing the profile prevents a first paid call');
insert into fixture values('queryReceipt',to_jsonb(pg_temp.call('HELP','EMBEDDING','query',pg_temp.f('embedding'),500,0)));
select is((select reserved_micro_usd from app_private.principal_ai_grant),500::bigint,'first help embedding reserves its worst case');
select throws_ok($$select pg_temp.call('HELP','GENERATION','missing',pg_temp.f('generation'),8000,2048)$$,
  '42501','PRINCIPAL_AI_SOURCE_DENIED','missing prepared sources cannot be sent to the model');
insert into fixture values('materialReceipt',to_jsonb(pg_temp.call('MATERIAL','EMBEDDING','batch:0',pg_temp.f('embedding'),4,0)));
select is((select reserved_micro_usd from app_private.principal_ai_grant),16500::bigint,'material and help share the same allocation');
select ok((select provider='AZURE' and principal_allocation_id=pg_temp.i(40) and reserved_cost=16000
  from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),'receipt binds the charge, provider and allocation');
select ok((select app_private.evaluation_observe(id,dispatch_token,'{"phase":"EMBEDDING","outcome":"RESPONSE","model":"synthetic","usage":{"inputTokens":4,"outputTokens":0}}')
  from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),'settlement records actual response usage');
select is((select observed_cost from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),
  4::numeric,'normal Azure receipts retain observed cost separately from conservative reserves');
select ok((select app_private.evaluation_complete(id,dispatch_token,'{"vectors":[[1,0,0]]}')
  from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),'completed embedding retains its batch receipt');
select throws_ok($$select pg_temp.call('MATERIAL','EMBEDDING','batch:0',pg_temp.f('embedding'),4,0)$$,
  '23505',null,'duplicate dispatch insertion rolls back its entire reservation');
select is((select reserved_micro_usd from app_private.principal_ai_grant),16500::bigint,'a duplicate leaves the shared counter unchanged');
update app_private.principal_ai_grant set activated_at=(select admitted_at from app.attempts where id=(pg_temp.f('attempt')->>'attemptId')::uuid),
  manifest=jsonb_set(manifest,'{help,0,codeHashes}','[]');
select lives_ok($$select pg_temp.call('HELP','EMBEDDING','new-attempt',pg_temp.f('embedding'),500,0)$$,
  'admission from activation onward includes new code in the authorized exercise');

update app.material_jobs set lifecycle_status='SUCCEEDED' where id=pg_temp.i(34);
update app.source_index_generations set configuration_id='principal-fixture',embedding_model='synthetic',
  embedding_dimension=3,chunk_count=1,indexed_at=now(),index_status='READY' where id=pg_temp.i(32);
insert into app.source_chunks(id,organization_id,source_id,source_version_id,generation_id,chunk_index,text,token_count,locator,content_hash,embedding)
  values(pg_temp.i(36),pg_temp.i(10),pg_temp.i(30),pg_temp.i(31),pg_temp.i(32),0,'Fixture material',4,'Lines 1-2',repeat('c',64),'[1,0,0]');
insert into app_private.help_context_refs(organization_id,request_id,source_id,source_version_id,chunk_id,locator,distance,used)
  values(pg_temp.i(10),(pg_temp.f('request')->>'id')::uuid,pg_temp.i(30),pg_temp.i(31),pg_temp.i(36),'Lines 1-2',0,true);
insert into app_private.help_inputs(organization_id,request_id,input,metadata,context_hash)
  values(pg_temp.i(10),(pg_temp.f('request')->>'id')::uuid,jsonb_build_object('chunks',jsonb_build_array(jsonb_build_object(
    'chunk_id',pg_temp.i(36),'source_version_id',pg_temp.i(31),'source_id',pg_temp.i(30),'locator','Lines 1-2','text','Other text'))),'{}',repeat('7',64));
select throws_ok($$select pg_temp.call('HELP','GENERATION','generate',pg_temp.f('generation'),8000,2048)$$,
  '42501','PRINCIPAL_AI_SOURCE_DENIED','a citation cannot substitute unrelated text before a paid generation');
update app_private.help_inputs set input=jsonb_set(input,'{chunks,0,text}','"Fixture material"') where request_id=(pg_temp.f('request')->>'id')::uuid;
update app_private.principal_ai_grant set manifest=jsonb_set(manifest,'{materials,0,sha256}',to_jsonb(repeat('8',64)));
select throws_ok($$select pg_temp.call('HELP','GENERATION','generate',pg_temp.f('generation'),8000,2048)$$,
  '42501','PRINCIPAL_AI_SOURCE_DENIED','another binary revision is refused even if a fragment has the same text');
update app_private.principal_ai_grant set manifest=jsonb_set(manifest,'{materials,0,sha256}',to_jsonb(repeat('c',64)));
select lives_ok($$select pg_temp.call('HELP','GENERATION','generate',pg_temp.f('generation'),8000,2048)$$,
  'confirmed reindex receipt, authorized source version and exact text admit generation');
select lives_ok($$select pg_temp.call('HELP','REVIEW','review',pg_temp.f('generation'),8000,512)$$,
  'review consumes the same allocation and validates the sources again');
select throws_ok($$select pg_temp.call('MATERIAL','EMBEDDING','another',pg_temp.f('embedding'),4,0)$$,
  'P0001','RATE_LIMITED','a second material batch would exceed the shared cap');
select is((select reserved_micro_usd from app_private.principal_ai_grant),35560::bigint,'denied or uncertain calls cannot release capacity');
select * from finish();
rollback;
