// PostgreSQL 17 native isolation test. Run only in a fresh, disposable clone
// of the migrated database named alunza_slot_test. The fixture is committed
// so that five independent PostgreSQL connections can share it.
// node tests/integration/local-vm-slot-race.mjs | isolationtester "dbname=alunza_slot_test user=supabase_admin" | node tests/integration/local-vm-slot-race.mjs verify
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';

if (process.argv[2] === 'verify') {
  const log = await text(process.stdin);
  assert.match(log, /Parsed test spec with 5 sessions/);
  assert.match(log, /step wait_slot:[^\n]*<waiting \.\.\.>/);
  assert.match(log, /step wait_slot: <\.\.\. completed>/);
  assert.deepEqual(
    [...log.matchAll(/^ERROR:\s+(.*)$/gm)].map((m) => m[1].trim()),
    ['REQUEST_IN_PROGRESS', 'RUNNER_BUSY'],
  );
  assert.equal([...log.matchAll(/^reserved\s*$/gm)].length, 4);
  assert.match(log, /\{1,2,3,4\}\s*\|\s*3\s*\|\s*1\s*\|\s*4/);
  console.log(
    'Cinco sesiones PostgreSQL verificaron admisión, replay en curso y saturación.',
  );
} else {
  const source = await readFile(
    new URL(
      '../../supabase/tests/026_practice_local_vm_capacity.test.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const fixture = source
    .split(
      '-- BEGIN shared slot admission fixture (PostgreSQL isolationtester).',
    )[1]
    ?.split('-- END shared slot admission fixture.')[0];
  assert.ok(
    fixture &&
      fixture.includes('create function pg_temp.admit') &&
      !fixture.includes('create function pg_temp.token'),
  );
  const actor = `set role alunza_app;
   set app.actor_id='91000000-0000-4000-8000-000000000003';
   set app.session_id='91100000-0000-4000-8000-000000000003';
   set app.organization_id='92000000-0000-4000-8000-000000000001';`;
  process.stdout.write(`setup {
  do $$ begin if current_database()<>'alunza_slot_test' then raise exception 'Disposable alunza_slot_test database required'; end if; end $$;
  create schema slot_test;
  grant usage on schema slot_test to alunza_app;
  ${fixture.replaceAll('pg_temp.', 'slot_test.')}
  insert into app_private.local_vm_host_capacity values(slot_test.cid(800),4);
}
session s1
setup { ${actor} }
step first { begin; select slot_test.admit(21,'RUN')->>'kind' as admission; }
step publish { commit; }
session s2
setup { ${actor} }
step wait_slot { select slot_test.admit(22,'SUBMIT')->>'kind' as admission; }
session s3
setup { ${actor} }
step duplicate { select slot_test.admit(21,'RUN')->>'kind' as admission; }
step third { select slot_test.admit(23,'RUN')->>'kind' as admission; }
step fifth { select slot_test.admit(25,'SUBMIT')->>'kind' as admission; }
session s4
setup { ${actor} }
step fourth { select slot_test.admit(24,'RUN')->>'kind' as admission; }
session observer
step final {
  select array_agg(host_slot order by host_slot) as occupied,
   count(run_id) as runs, count(submission_id) as submits,
   (select count(*) from app.operation_keys where key in
     ('vm-cap-key-21','vm-cap-key-22','vm-cap-key-23','vm-cap-key-24','vm-cap-key-25')) as keys
  from app_private.local_vm_resources where cleanup_state='PENDING' and context->>'hostId'=slot_test.cid(800)::text;
}
permutation first wait_slot duplicate publish third fourth fifth final
`);
}
