begin;
grant alunza_app,alunza_identity to postgres;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('a0300000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.actor(n int) returns void language sql as $$
  select set_config('app.actor_id',case when n > 0 then pg_temp.i(n)::text else '' end,true),
    set_config('app.session_id',case when n > 0 then pg_temp.i(100 + n)::text else '' end,true),
    set_config('app.organization_id',case when n > 0 then pg_temp.i(10)::text else '' end,true)
$$;
create temporary table fixture(key text primary key, val jsonb not null);
create function pg_temp.f(k text) returns jsonb language sql as $$ select val from fixture where key = k $$;
insert into auth.users(id,email,email_confirmed_at)
  select pg_temp.i(n),'principal-pdf-'||n||'@alunza.test',now() from generate_series(1,3)n;
insert into auth.sessions(id,user_id) select pg_temp.i(100+n),pg_temp.i(n) from generate_series(1,3)n;
insert into app.profiles(id,display_name,email_normalized,account_state)
  select pg_temp.i(n),'Principal '||n,'principal-pdf-'||n||'@alunza.test','ACTIVE' from generate_series(1,3)n;
insert into app.organizations(id,code,name) values(pg_temp.i(10),'AI-030','Principal fixture');
insert into app.organization_memberships(organization_id,user_id,role,state,joined_at)
  select pg_temp.i(10),pg_temp.i(n),role,'ACTIVE',now() from (values(1,'ADMIN'),(2,'TEACHER'),(3,'STUDENT')) v(n,role);
insert into app.courses(id,organization_id,code,name,academic_period) values(pg_temp.i(11),pg_temp.i(10),'P','Programming','2026');
insert into app.classes(id,organization_id,course_id,teacher_id,code,name) values(pg_temp.i(12),pg_temp.i(10),pg_temp.i(11),pg_temp.i(2),'P','Programming');
insert into app.class_memberships(organization_id,class_id,user_id) values(pg_temp.i(10),pg_temp.i(12),pg_temp.i(3));
insert into app.exercises(id,organization_id,owner_id) values(pg_temp.i(13),pg_temp.i(10),pg_temp.i(2));
insert into app.exercise_versions(id,organization_id,exercise_id,version,title,statement,starter_code,difficulty,created_by)
  values(pg_temp.i(14),pg_temp.i(10),pg_temp.i(13),1,'Paridad','Implementar una función para identificar números pares y devolver un valor.','module.exports.solve=(a,b)=>0;','BEGINNER',pg_temp.i(2));
insert into app_private.exercise_tests(organization_id,exercise_version_id,test_id,position,visibility,args,expected)
  values(pg_temp.i(10),pg_temp.i(14),'visible',0,'visible','[1,2]','3'),(pg_temp.i(10),pg_temp.i(14),'hidden',1,'hidden','[2,2]','4');
update app.exercises set current_version_id=pg_temp.i(14) where id=pg_temp.i(13);
insert into app.activities(id,organization_id,class_id,created_by,title,type) values(pg_temp.i(15),pg_temp.i(10),pg_temp.i(12),pg_temp.i(2),'Test','FORMATIVE');
insert into app.activity_exercises(id,organization_id,activity_id,exercise_version_id,position) values(pg_temp.i(16),pg_temp.i(10),pg_temp.i(15),pg_temp.i(14),0);
update app.activities set state='PUBLISHED' where id=pg_temp.i(15);
select pg_temp.actor(3);
insert into fixture values('submission', app_private.admit_practice_submit(pg_temp.i(17),pg_temp.i(15),pg_temp.i(16),pg_temp.i(14),
  'principal-pdf-submit',repeat('a',64),'module.exports.solve=(a,b)=>0;',null,'sql-test',pg_temp.i(18),true,2,4,10));
select pg_temp.actor(0);
select app_private.stage_practice_submit_result(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),
  '{"runnerVersion":"sql-test","diagnosisCode":"FAILED_TEST","terminationReason":"ASSERTION_FAILED","infrastructureStatus":"OK","visibleTestResults":[{"id":"visible","passed":false,"stdout":"","stderr":""}],"visiblePassed":0,"visibleTotal":1,"outputTruncated":false,"outputBytes":0,"runtimeMs":10,"lifecycleMs":20,"hiddenChecksPassed":false,"allRequiredPassed":false}',
  '[{"id":"hidden","passed":false}]');
insert into fixture values('attempt',app_private.finish_practice_submit(pg_temp.i(17),(select lease_token from app_private.submission_reservations where id=pg_temp.i(17)),true));
select pg_temp.actor(3);
insert into app.sources(id,organization_id,class_id,owner_id,title) values(pg_temp.i(30),pg_temp.i(10),pg_temp.i(12),pg_temp.i(2),'Fixture material');
insert into app.source_versions(id,organization_id,source_id,version,storage_object_key,original_name,format,mime_type,size_bytes,content_hash,created_by)
  values(pg_temp.i(31),pg_temp.i(10),pg_temp.i(30),1,'test/principal-pdf/fixture','fixture.txt','TXT','text/plain',10,repeat('c',64),pg_temp.i(2));
update app.sources set current_version_id=pg_temp.i(31) where id=pg_temp.i(30);
insert into fixture values
 ('embedding','{"id":"principal-fixture","model":"synthetic","dimensions":3,"fingerprint":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}'),
 ('generation','{"id":"principal-generate","model":"synthetic","fingerprint":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'),
 ('artifact','{"version":"help-evidence-2","origin":"AZURE","measurement":{"binding":{"configurationId":"principal-fixture","embeddingModel":"synthetic","dimensions":3}}}');
insert into app_private.principal_ai_grant(allocation_id,cap_micro_usd,manifest,calibration_artifact,calibration_hash,embedding_fingerprint)
  values(pg_temp.i(40),500000,jsonb_build_object(
    'profiles',jsonb_build_object('EMBEDDING',pg_temp.f('embedding')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"0"}'::jsonb,
      'GENERATION',pg_temp.f('generation')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"1000000"}'::jsonb,
      'REVIEW',pg_temp.f('generation')||'{"inputMicroUsdPerMillion":"1000000","outputMicroUsdPerMillion":"1000000"}'::jsonb),
    'materials',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'actorId',pg_temp.i(1),
      'sourceId',pg_temp.i(30),'sourceVersionId',pg_temp.i(31),'sha256',repeat('c',64))),
    'help',jsonb_build_array(jsonb_build_object('organizationId',pg_temp.i(10),'classId',pg_temp.i(12),'activityId',pg_temp.i(28),
      'actorId',pg_temp.i(3),'exerciseVersionId',pg_temp.i(14),'codeHashes','[]'::jsonb))
    ),pg_temp.f('artifact'),repeat('e',64),repeat('f',64))
  on conflict(singleton) do update set manifest=excluded.manifest,calibration_artifact=excluded.calibration_artifact,
    calibration_hash=excluded.calibration_hash,embedding_fingerprint=excluded.embedding_fingerprint,
    cap_micro_usd=excluded.cap_micro_usd,reserved_micro_usd=0;
update app_private.principal_ai_grant set activated_at=(select admitted_at from app.attempts where id=(pg_temp.f('attempt')->>'attemptId')::uuid);
select set_config('alunza.principal_ai_allocation',(select allocation_id::text from app_private.principal_ai_grant),true);

create function pg_temp.ref(k text, field text) returns uuid language sql as $$
 select (pg_temp.f(k)->>field)::uuid
$$;
create function pg_temp.reserve_material(key_value text, opt boolean, act uuid, fmt text default 'PDF', source uuid default null) returns jsonb
language sql as $$
 select app_private.material_reserve_upload(pg_temp.i(12),act,source,(select revision from app.sources where id=source),
   'Notas de paridad',case when fmt='PDF' then 'paridad.pdf' else 'paridad.txt' end,fmt,
   case when fmt='PDF' then 'application/pdf' else 'text/plain' end,80,repeat('b',64),key_value,pg_temp.i(44),opt)
$$;
create function pg_temp.reserve_help(key_value text) returns jsonb language sql as $$
 select app_private.help_reserve(pg_temp.ref('attempt','attemptId'),'FEEDBACK',null,key_value,pg_temp.i(44))
$$;
create function pg_temp.cap() returns jsonb language sql as $$
 select app_private.help_capabilities(pg_temp.ref('attempt','attemptId'))
$$;
create function pg_temp.dispatch(k text, phase_value text, logical text) returns uuid language plpgsql as $$
declare target uuid; receipt uuid; is_material boolean:=k<>'request';
begin
 target:=pg_temp.ref(k,case when is_material then 'jobId' else 'id' end);
 insert into app_private.ai_call_receipts(organization_id,class_id,actor_id,owner_kind,owner_id,material_job_id,help_request_id,
   phase,logical_key,attempt,input_hash,configuration,provider,reserved_input_tokens,max_output_tokens)
 values(pg_temp.i(10),pg_temp.i(12),pg_temp.i(case when is_material then 2 else 3 end),
   case when is_material then 'MATERIAL' else 'HELP' end,target,case when is_material then target end,case when not is_material then target end,
   phase_value,logical,1,repeat('b',64),pg_temp.f(case when phase_value='EMBEDDING' then 'embedding' else 'generation' end),
   'UNSPECIFIED',case when is_material then 32 when phase_value='EMBEDDING' then 500 else 8000 end,
   case phase_value when 'EMBEDDING' then 0 when 'REVIEW' then 512 else 2048 end) returning id into receipt;
 return receipt;
end $$;
create function pg_temp.retrieve() returns jsonb language sql as $$
 select app_private.help_retrieve(pg_temp.ref('request','id'),pg_temp.i(46),'principal-fixture','synthetic',3,'[1,0,0]')
$$;
select ok(not has_table_privilege('alunza_app','app_private.principal_ai_pdf_consent','insert,update,delete,select'),
 'the serving role cannot issue or move consent rows');
select ok(not has_function_privilege('alunza_app','app_private.material_reserve_upload_core(uuid,uuid,uuid,integer,text,text,text,text,integer,text,text,uuid)','execute'),
 'the original reservation cannot bypass the opt-in idempotency check');
select ok(not has_function_privilege('authenticated','app_private.principal_ai_can_attach_pdf(uuid,uuid)','execute'),
 'the preparation API is private');
select is(pg_temp.cap()->>'reason','TUTOR_NOT_ENABLED_FOR_ATTEMPT','an unlisted activity without material explains why the tutor is unavailable');
select throws_ok($$select pg_temp.reserve_help('pdf-no-eligible-material')$$,'23514','TUTOR_NOT_ENABLED_FOR_ATTEMPT',
 'a fresh out-of-scope request is refused before it enters the queue');
select ok(not app_private.principal_ai_can_attach_pdf(pg_temp.i(12),pg_temp.i(15)),'the enrolled student cannot consent');
select pg_temp.actor(1);
select throws_ok($$select pg_temp.reserve_material('admin-consent',true,pg_temp.i(15))$$,
 '42501','PRINCIPAL_AI_SCOPE_DENIED','governance does not authorize a PDF for the tutor');
select pg_temp.actor(2);
select ok(app_private.principal_ai_can_attach_pdf(pg_temp.i(12),pg_temp.i(15)),'the active fixture teacher may consent for this activity');
select ok(not app_private.principal_ai_can_attach_pdf(pg_temp.i(12),pg_temp.i(99)),'an activity outside the class is not eligible');
select throws_ok($$select pg_temp.reserve_material('class-wide-pdf',true,null)$$,
 '42501','PRINCIPAL_AI_SCOPE_DENIED','a class-wide PDF cannot use activity consent');
select throws_ok($$select pg_temp.reserve_material('plain-text-file',true,pg_temp.i(15),'TXT')$$,
 '42501','PRINCIPAL_AI_SCOPE_DENIED','a non-PDF cannot opt in');
insert into fixture values('ordinary',pg_temp.reserve_material('ordinary-upload',false,pg_temp.i(15)));
select throws_ok($$select pg_temp.reserve_material('ordinary-upload',true,pg_temp.i(15))$$,
 'P0001','IDEMPOTENCY_CONFLICT','an unmarked upload cannot be opted in by reusing its key');
insert into fixture values('upload',pg_temp.reserve_material('pdf-upload-opt-in',true,pg_temp.i(15)));
select throws_ok($$select pg_temp.reserve_material('pdf-upload-opt-in',false,pg_temp.i(15))$$,
 'P0001','IDEMPOTENCY_CONFLICT','an opted-in retry cannot change its intention');
select pg_temp.actor(0);
select throws_ok($$select pg_temp.dispatch('upload','EMBEDDING','before-storage')$$,
 '42501','PRINCIPAL_AI_SCOPE_DENIED','the upload token alone cannot authorize an embedding');
select ok(app_private.material_confirm_upload(pg_temp.ref('upload','jobId'),pg_temp.ref('upload','uploadToken')),'Storage confirmed this exact upload');
select ok(app_private.material_confirm_upload(pg_temp.ref('ordinary','jobId'),pg_temp.ref('ordinary','uploadToken')),'the ordinary upload also follows the usual Storage protocol');
update app.material_jobs set lifecycle_status='RUNNING',lease_token=pg_temp.i(45),lease_until=now()+interval '2 minutes'
 where id in(pg_temp.ref('ordinary','jobId'),pg_temp.ref('upload','jobId'));
select throws_ok($$select pg_temp.dispatch('ordinary','EMBEDDING','batch:0')$$,
 '42501','PRINCIPAL_AI_SCOPE_DENIED','the same teacher and activity cannot send a confirmed unmarked PDF');
insert into fixture values('materialReceipt',to_jsonb(pg_temp.dispatch('upload','EMBEDDING','batch:0')));
select pg_temp.actor(2);
select is(pg_temp.reserve_material('pdf-upload-opt-in',true,pg_temp.i(15))->>'kind','replay','an exact teacher retry returns the original receipt');
select pg_temp.actor(0);
update app.source_index_generations set configuration_id='principal-fixture',embedding_model='synthetic',
 embedding_dimension=3,expected_chunk_count=2 where id=pg_temp.ref('upload','generationId');
insert into app.source_chunks(id,organization_id,source_id,source_version_id,generation_id,chunk_index,text,token_count,locator,content_hash,embedding)
 select pg_temp.i(50+n),pg_temp.i(10),pg_temp.ref('upload','sourceId'),pg_temp.ref('upload','versionId'),pg_temp.ref('upload','generationId'),
   n,body,10,'Page '||(n+1),encode(sha256(convert_to(body,'UTF8')),'hex'),'[1,0,0]'
 from (values(0,'Los números pares forman parejas.'),(1,'Implementar una función y devolver un valor.')) v(n,body);
select ok(app_private.material_publish_job(pg_temp.ref('upload','jobId'),pg_temp.i(45)),'the normal material job activates the confirmed version');
select pg_temp.actor(3);
select is(pg_temp.cap()->>'reason','TUTOR_NOT_ENABLED_FOR_ATTEMPT','READY without a complete receipt on this allocation cannot send student code');
select pg_temp.actor(0);
select ok((select app_private.evaluation_observe(id,dispatch_token,'{"phase":"EMBEDDING","outcome":"RESPONSE","model":"synthetic","usage":{"inputTokens":12,"outputTokens":0}}') from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),
 'recorded provider usage can be settled by the local fixture');
select ok((select app_private.evaluation_complete(id,dispatch_token,'{"vectors":[[1,0,0],[1,0,0]]}') from app_private.ai_call_receipts where id=(pg_temp.f('materialReceipt')#>>'{}')::uuid),
 'only the completed batch is evidence of provenance');
select pg_temp.actor(3);
select is(pg_temp.cap()->>'canHint','true','this attempt and student now have access through the new PDF');
insert into fixture values('request',pg_temp.reserve_help('pdf-supported-request'));
select is(pg_temp.cap()->>'reason','REQUEST_IN_PROGRESS','the pending-request capability takes priority');
select pg_temp.actor(0);
update app.feedback_requests set lifecycle_status='RUNNING',lease_token=pg_temp.i(46),lease_until=now()+interval '2 minutes',
 deadline_at=clock_timestamp()+interval '2 minutes' where id=pg_temp.ref('request','id');
delete from app_private.material_embedding_profile;
insert into app_private.material_embedding_profile(configuration_id,model,dimensions) values('principal-fixture','synthetic',3);
select lives_ok($$select pg_temp.dispatch('request','EMBEDDING','query')$$,'a new student attempt outside the original list is eligible only with its active PDF');
insert into fixture values('retrieved',pg_temp.retrieve());
select is(jsonb_array_length(pg_temp.f('retrieved')),2,'only the two verified chunks are returned');
select is(pg_temp.f('retrieved')#>>'{0,activity_pdf}','true','the trusted scope is marked in the internal result');
select is(pg_temp.f('retrieved')#>>'{0,topic_overlap}','true','two distinct topical Spanish lexemes survive stemming');
select is(pg_temp.f('retrieved')#>>'{1,topic_overlap}','false','generic programming terms do not count');
select set_config('alunza.principal_ai_allocation','',true);
select ok(not ((pg_temp.retrieve()->0) ?| array['activity_pdf','topic_overlap']),
 'the retrieval contract in other environments is unchanged');
select set_config('alunza.principal_ai_allocation',(select allocation_id::text from app_private.principal_ai_grant),true);
select ok(app_private.help_set_context_refs(pg_temp.ref('request','id'),pg_temp.i(46),jsonb_build_array(pg_temp.f('retrieved')->0)),
 'context fixes the actual selected source');
insert into app_private.help_inputs(organization_id,request_id,input,metadata,context_hash)
 values(pg_temp.i(10),pg_temp.ref('request','id'),jsonb_build_object('chunks',jsonb_build_array(pg_temp.f('retrieved')->0)),'{}',repeat('a',64));
select lives_ok($$select pg_temp.dispatch('request','GENERATION','generate')$$,'a verified PDF can support generation on the same allocation');
select lives_ok($$select pg_temp.dispatch('request','REVIEW','review')$$,'review revalidates the current scope');
select is((select reserved_micro_usd from app_private.principal_ai_grant),35060::bigint,'the new scope still uses the original token bounds and shared budget');
update app_private.principal_ai_grant set cap_micro_usd=reserved_micro_usd;
select throws_ok($$select pg_temp.dispatch('request','REVIEW','over-budget')$$,'P0001','RATE_LIMITED','even an eligible review is refused when the allocation is exhausted');
select is((select reserved_micro_usd from app_private.principal_ai_grant),35060::bigint,'failed reservations do not charge twice');
update app_private.principal_ai_grant set cap_micro_usd=500000;
update app_private.principal_ai_grant set manifest=jsonb_set(manifest,'{help,0,actorId}',to_jsonb(pg_temp.i(99)));
select throws_ok($$select pg_temp.dispatch('request','EMBEDDING','other-student')$$,'42501','PRINCIPAL_AI_SCOPE_DENIED','enrollment alone does not admit other student identities');
update app_private.principal_ai_grant set manifest=jsonb_set(manifest,'{help,0,actorId}',to_jsonb(pg_temp.i(3)));
update app_private.principal_ai_grant set activated_at=clock_timestamp()+interval '1 day';
select throws_ok($$select pg_temp.dispatch('request','EMBEDDING','old-code')$$,'42501','PRINCIPAL_AI_SCOPE_DENIED','the extension excludes attempts predating the allocation');
update app_private.principal_ai_grant set activated_at=(select admitted_at from app.attempts where id=pg_temp.ref('attempt','attemptId'));
select ok(not exists(select 1 from app_private.principal_ai_grant g cross join lateral app_private.principal_ai_activity_pdfs(g,pg_temp.i(12),pg_temp.i(28))),
 'an opted-in version belongs only to its exact activity');
insert into app.feedbacks(id,organization_id,attempt_id,request_id,diagnosis_code,explanation,hint,rag_status)
 values(pg_temp.i(55),pg_temp.i(10),pg_temp.ref('attempt','attemptId'),pg_temp.ref('request','id'),'FAILED_TEST','Use the pairs in the PDF.','','SUPPORTED');
insert into app.feedback_source_refs(organization_id,request_id,feedback_id,source_id,source_version_id,chunk_id,locator,position)
 values(pg_temp.i(10),pg_temp.ref('request','id'),pg_temp.i(55),pg_temp.ref('upload','sourceId'),pg_temp.ref('upload','versionId'),pg_temp.i(50),'Page 1',0);
update app.feedback_requests set lifecycle_status='SUCCEEDED',completed_at=clock_timestamp() where id=pg_temp.ref('request','id');
select pg_temp.actor(3);
select is(pg_temp.reserve_help('pdf-before-replace')->>'feedbackId',pg_temp.i(55)::text,'fresh requests reuse the answer while all its PDF citations remain current');
select pg_temp.actor(2);
insert into fixture values('replacement',pg_temp.reserve_material('replace-unmarked',false,null,'PDF',pg_temp.ref('upload','sourceId')));
select pg_temp.actor(0);
update app.activities set state='CLOSED' where id=pg_temp.i(15);
select pg_temp.actor(3);
select is(pg_temp.cap()->>'canExplain','true','a closed activity still allows help with an existing attempt and valid PDF');
select pg_temp.actor(0);
select ok(app_private.material_confirm_upload(pg_temp.ref('replacement','jobId'),pg_temp.ref('replacement','uploadToken')),'a confirmed newer upload withdraws the previous version');
select throws_ok($$select pg_temp.dispatch('request','REVIEW','stale-version')$$,'42501','PRINCIPAL_AI_SCOPE_DENIED',
 'a replacement without new consent prohibits sending the old version');
select pg_temp.actor(3);
select is(pg_temp.cap()->>'reason','TUTOR_NOT_ENABLED_FOR_ATTEMPT','capabilities no longer offer provider calls after withdrawal');
select is(pg_temp.reserve_help('pdf-supported-request')->>'feedbackId',pg_temp.i(55)::text,'an original idempotency key still replays its historical explanation');
select throws_ok($$select pg_temp.reserve_help('pdf-after-replace')$$,'23514','TUTOR_NOT_ENABLED_FOR_ATTEMPT',
 'a fresh key cannot recycle the superseded PDF');
select is(jsonb_array_length(app_private.help_history(pg_temp.ref('attempt','attemptId'),null,20)->'items'),1,
 'the student still reads the stored history after consent withdrawal');
select * from finish();
rollback;

