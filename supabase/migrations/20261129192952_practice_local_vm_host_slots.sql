-- Only an operator may opt a host into parallelism. All existing hosts and
-- pending/retired resources start with slot 1; capacity is never part of the
-- persisted runner context, and only verified cleanup releases a slot.
grant alunza_identity to postgres;
grant create on schema app_private to alunza_identity;

create table app_private.local_vm_host_capacity (
 host_id uuid primary key,
 max_slots smallint not null default 1 check (max_slots between 1 and 4)
);
alter table app_private.local_vm_host_capacity enable row level security;
revoke all on app_private.local_vm_host_capacity from public,anon,authenticated,service_role,alunza_app,alunza_identity;
grant select on app_private.local_vm_host_capacity to alunza_identity;
create policy local_vm_read_host_capacity on app_private.local_vm_host_capacity
 for select to alunza_identity using (true);

alter table app_private.local_vm_resources add column host_slot smallint not null default 1
 check (host_slot between 1 and 4);
-- Retain the constraint name handled by both admission functions on a race.
drop index app_private.local_vm_one_pending_host;
create unique index local_vm_one_pending_host
 on app_private.local_vm_resources ((context->>'hostId'),host_slot)
 where cleanup_state='PENDING';
comment on index app_private.local_vm_one_pending_host is
 'One pending RUN or SUBMIT per host and slot, across all broker generations.';

create function app_private.available_local_vm_slot(ctx jsonb) returns smallint
language plpgsql volatile set search_path=pg_catalog set lock_timeout='1s' as $$
declare slots smallint; free_slot smallint; host text:=ctx->>'hostId';
 lock_key bigint:=hashtextextended('local-vm.capacity:'||host,0);
begin
 select max_slots into slots from app_private.local_vm_host_capacity where host_id=host::uuid;
 if not pg_try_advisory_xact_lock(lock_key) then
  -- Keep the original one-slot profile fail-fast. Multi-slot replicas may wait
  -- only for a short admission transaction, never for an executing student VM.
  if coalesce(slots,1)=1 then raise exception using errcode='P0001',message='RUNNER_BUSY'; end if;
  begin
   perform pg_advisory_xact_lock(lock_key);
  exception when lock_not_available then
   raise exception using errcode='P0001',message='RUNNER_BUSY';
  end;
 end if;
 -- Re-read after acquiring the shared operator/admission lock. VOLATILE uses
 -- the latest committed reservations at the API's READ COMMITTED isolation.
 select max_slots into slots from app_private.local_vm_host_capacity where host_id=host::uuid;
 if coalesce(slots,1)>1 and exists(
  select 1 from app_private.local_vm_resources r
  left join app.executions e on e.id=r.run_id
  left join app_private.submission_reservations s on s.id=r.submission_id
  where r.context->>'hostId'=host and r.cleanup_state='PENDING' and (
   r.context->>'brokerGeneration' is distinct from ctx->>'brokerGeneration'
   or coalesce(e.lifecycle_status,s.lifecycle_status) is distinct from 'RUNNING'
   or (coalesce(e.lease_until,s.lease_until)>clock_timestamp()) is distinct from true
   or r.cleanup_deadline_at<=clock_timestamp())
 ) then raise exception using errcode='P0001',message='DEPENDENCY_UNAVAILABLE'; end if;
 select candidate into free_slot from generate_series(1,coalesce(slots,1)) candidate
 where not exists(select 1 from app_private.local_vm_resources r
  where r.context->>'hostId'=host and r.host_slot=candidate and r.cleanup_state='PENDING')
 order by candidate limit 1;
 if free_slot is null then raise exception using errcode='P0001',message='RUNNER_BUSY'; end if;
 return free_slot;
end $$;

create or replace function app_private.guard_local_vm_capacity() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$ begin
 if tg_op='UPDATE' then
  if new.host_slot is distinct from old.host_slot then
   raise exception using errcode='23514',message='IMMUTABLE_LOCAL_VM_RESOURCE';
  end if;
  return new;
 end if;
 if not app_private.valid_local_vm_context(new.context) then
  raise exception using errcode='23514',message='INVALID_EXECUTION_CONTEXT';
 end if;
 new.host_slot:=app_private.available_local_vm_slot(new.context);
 return new;
end $$;
create trigger local_vm_slot_immutable before update of host_slot on app_private.local_vm_resources
 for each row execute function app_private.guard_local_vm_capacity();

create function app_private.guard_local_vm_host_capacity() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare host uuid; slots smallint;
begin
 if tg_op='UPDATE' and new.host_id is distinct from old.host_id then
  raise exception using errcode='23514',message='IMMUTABLE_LOCAL_VM_HOST';
 end if;
 if tg_op='DELETE' then host:=old.host_id; slots:=1;
 else host:=new.host_id; slots:=new.max_slots; end if;
 perform pg_advisory_xact_lock(hashtextextended('local-vm.capacity:'||host::text,0));
 if exists(select 1 from app_private.local_vm_resources where context->>'hostId'=host::text
  and cleanup_state='PENDING' and host_slot>slots) then
  raise exception using errcode='23514',message='LOCAL_VM_SLOTS_OCCUPIED';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger local_vm_host_capacity_before_change before insert or update or delete on app_private.local_vm_host_capacity
 for each row execute function app_private.guard_local_vm_host_capacity();

create or replace function app_private.local_vm_admission_preflight(
 activity uuid,assignment uuid,version_id uuid,operation_name text,operation_key text,ctx jsonb,capacity text
) returns boolean language plpgsql security definer set search_path=pg_catalog as $$
declare org uuid:=app_private.organization_id(); actor uuid:=app_private.actor_id(); a record;
begin
 if org is null or actor is null or not app_private.academic_role(org,array['STUDENT']) then
  raise exception using errcode='42501',message='FORBIDDEN';
 end if;
 if operation_name not in ('practice.run','practice.submit') or operation_key is null
  or operation_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
  raise exception using errcode='22023',message='INVALID_RUN_CONFIGURATION';
 end if;
 select act.*,c.archived_at as class_archived_at,ae.exercise_version_id into a
  from app.activities act join app.classes c on c.id=act.class_id and c.organization_id=act.organization_id
  join app.activity_exercises ae on ae.activity_id=act.id and ae.organization_id=act.organization_id
  where act.id=activity and ae.id=assignment and act.organization_id=org
   and act.state in ('PUBLISHED','CLOSED') and app_private.academic_student(act.class_id);
 if not found then raise exception using errcode='P0001',message='RESOURCE_NOT_FOUND'; end if;
 if a.exercise_version_id<>version_id then raise exception using errcode='P0001',message='VERSION_CONFLICT'; end if;
 -- An uncommitted duplicate has no visible operation_keys row yet. Fence the
 -- transport key before host capacity so it can never be reported unadmitted
 -- while another replica may commit that exact request. Payload is deliberately
 -- absent from this lock: a changed payload resolves to conflict after commit.
 if pg_try_advisory_xact_lock(hashtextextended('local-vm.idempotency:'||org::text||':'||actor::text||':'||operation_name||':'||operation_key,0)) is distinct from true then
  raise exception using errcode='P0001',message='REQUEST_IN_PROGRESS'; end if;
 if exists(select 1 from app.operation_keys where organization_id=org and actor_id=actor
  and operation=operation_name and key=operation_key) then return true; end if;
 if a.state<>'PUBLISHED' then raise exception using errcode='P0001',message='ACTIVITY_CLOSED'; end if;
 if a.class_archived_at is not null then raise exception using errcode='P0001',message='RESOURCE_ARCHIVED'; end if;
 if (a.opens_at is not null and clock_timestamp()<a.opens_at) or (a.closes_at is not null and clock_timestamp()>=a.closes_at) then
  raise exception using errcode='P0001',message='ACTIVITY_NOT_AVAILABLE'; end if;
 if not app_private.valid_local_vm_context(ctx) then raise exception using errcode='23514',message='INVALID_EXECUTION_CONTEXT'; end if;
 if capacity='BUSY' then raise exception using errcode='P0001',message='RUNNER_BUSY'; end if;
 if capacity is distinct from 'READY' then raise exception using errcode='P0001',message='DEPENDENCY_UNAVAILABLE'; end if;
 perform app_private.available_local_vm_slot(ctx);
 return false;
end $$;

alter function app_private.available_local_vm_slot(jsonb) owner to alunza_identity;
alter function app_private.guard_local_vm_host_capacity() owner to alunza_identity;
revoke all on function app_private.available_local_vm_slot(jsonb),app_private.guard_local_vm_host_capacity()
 from public,anon,authenticated,service_role,alunza_app;
revoke create on schema app_private from alunza_identity;
revoke alunza_identity from postgres;
