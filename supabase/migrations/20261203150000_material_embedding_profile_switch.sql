-- Operator-controlled transition. Existing vectors keep their original model
-- and active source pointers. A normal upload or reindex publishes new vectors.
create table app_private.material_embedding_profile_changes (
 id bigint generated always as identity primary key,
 changed_at timestamptz not null default clock_timestamp(),
 changed_by name not null default session_user,
 previous_profile jsonb,
 next_profile jsonb not null
);
alter table app_private.material_embedding_profile_changes enable row level security;
revoke all on app_private.material_embedding_profile_changes
 from public, anon, authenticated, service_role, alunza_app, alunza_identity;

create function app_private.material_switch_embedding_profile(
 expected_config text, expected_model text, expected_dimensions integer,
 next_config text, next_model text, next_dimensions integer
) returns boolean language plpgsql security invoker set search_path = pg_catalog as $$
declare
 previous app_private.material_embedding_profile;
begin
 if next_config is null or next_config !~ '^[A-Za-z0-9_.-]{1,128}$'
 or next_model is null or next_model !~ '^[A-Za-z0-9_.:-]{1,128}$'
 or next_dimensions is null or next_dimensions not between 1 and 16000 then
  raise exception using errcode='22023', message='INVALID_EMBEDDING_PROFILE';
 end if;
 -- Drain the old workers before switching. NOWAIT also detects an uncommitted
 -- admission, authorization or dispatch that would be invisible to the checks.
 lock table app_private.material_embedding_profile in exclusive mode nowait;
 select * into previous from app_private.material_embedding_profile where singleton;
 if (previous.configuration_id,previous.model,previous.dimensions)
    is not distinct from (next_config,next_model,next_dimensions) then return false; end if;
 if (previous.configuration_id,previous.model,previous.dimensions)
    is distinct from (expected_config,expected_model,expected_dimensions) then
  raise exception using errcode='P0001', message='EMBEDDING_PROFILE_CHANGED';
 end if;
 lock table app.material_jobs, app.feedback_requests, app_private.evaluation_runs,
  app_private.ai_call_receipts in share row exclusive mode nowait;
 if exists (select 1 from app.material_jobs where lifecycle_status in ('UPLOADING','QUEUED','RUNNING'))
 or exists (select 1 from app.feedback_requests where lifecycle_status in ('QUEUED','RUNNING'))
 or exists (select 1 from app_private.evaluation_runs where state in ('AUTHORIZED','RUNNING') and expires_at>clock_timestamp())
 or exists (select 1 from app_private.ai_call_receipts where state='DISPATCHED') then
  raise exception using errcode='55000', message='EMBEDDING_PROFILE_IN_USE';
 end if;
 insert into app_private.material_embedding_profile(configuration_id,model,dimensions)
 values(next_config,next_model,next_dimensions)
 on conflict(singleton) do update set configuration_id=excluded.configuration_id, model=excluded.model, dimensions=excluded.dimensions;
 insert into app_private.material_embedding_profile_changes(previous_profile,next_profile)
 values(case when previous.singleton then jsonb_build_array(previous.configuration_id,previous.model,previous.dimensions) end,
        jsonb_build_array(next_config,next_model,next_dimensions));
 return true;
end $$;
revoke all on function app_private.material_switch_embedding_profile(text,text,integer,text,text,integer)
 from public, anon, authenticated, service_role, alunza_app, alunza_identity;
grant execute on function app_private.material_switch_embedding_profile(text,text,integer,text,text,integer) to postgres;

-- The older retrieval entry point accepts a configuration ID and dimension,
-- so resolve the exact model against the selected profile before ranking.
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;
set local role alunza_identity;
create or replace function app_private.material_retrieve(cls uuid, act uuid, configuration_value text, dimension_value integer, vector_value extensions.vector)
returns table(source_id uuid,source_version_id uuid,chunk_id uuid,locator text,text text,distance double precision)
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not app_private.session_is_active(app_private.actor_id(),nullif(current_setting('app.session_id',true),'')::uuid)
 or not (app_private.academic_student(cls) or app_private.academic_teacher(cls))
 or not exists(select 1 from app.activities a where a.id=act and a.class_id=cls and app_private.academic_activity_read(act)) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if extensions.vector_dims(vector_value)<>dimension_value then raise exception using errcode='23514',message='INVALID_VECTOR'; end if;
 return query with scoped as materialized (
 select c.source_id,c.source_version_id,c.id,c.locator,c.text,c.embedding from app.source_chunks c
 join app.sources s on s.id=c.source_id join app.source_versions v on v.id=s.current_version_id
 join app.source_index_generations g on g.id=v.current_generation_id and g.id=c.generation_id
 join app_private.material_embedding_profile p on p.configuration_id=g.configuration_id and p.model=g.embedding_model and p.dimensions=g.embedding_dimension
 where s.class_id=cls and (s.activity_id is null or s.activity_id=act) and app_private.material_can_read(s.id,false)
 and g.index_status='READY' and g.configuration_id=configuration_value and g.embedding_dimension=dimension_value
 ) select q.source_id,q.source_version_id,q.id,q.locator,q.text,q.embedding operator(extensions.<=>) vector_value
 from scoped q order by q.embedding operator(extensions.<=>) vector_value,q.id limit 5;
end $$;
reset role;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
