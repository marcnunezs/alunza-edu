"""Correlate a private standby campaign's HTTP/WAL evidence and physical VM inventory."""

import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import re
from uuid import UUID


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_bytes())


def rows(path):
    return [json.loads(line) for line in path.read_bytes().splitlines()]


def unique_index(items, key):
    result = {row[key]: row for row in items}
    check(len(result) == len(items), f'duplicate {key}')
    return result


def epoch_us(value):
    instant = datetime.fromisoformat(value)
    check(instant.utcoffset() is not None, 'missing timestamp timezone')
    delta = instant - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 1_000_000 + delta.microseconds


def epoch_ms(value):
    return epoch_us(value) / 1000


def lsn(value):
    check(re.fullmatch(r'[0-9A-F]{1,8}/[0-9A-F]{1,8}', value), 'invalid WAL position')
    high, low = (int(part, 16) for part in value.split('/'))
    return (high << 32) + low


def clock_observations(run):
    phases = unique_index(rows(run / 'postgres-clock.jsonl'), 'phase')
    check(set(phases) == {'before', 'after'}, 'missing clock observations')
    limits = []
    for capture in phases.values():
        settings = capture['settings']
        check(settings['role'] == 'alunza_app' and settings['synchronous_commit'] == settings['fsync'] == 'on',
              'unverified durable commit settings')
        check(capture['wallClockPrecisionMs'] == 1 and len(capture['samples']) == 9, 'invalid clock series')
        bounds = []
        for sample in capture['samples']:
            start, end, db = (sample[k] for k in ('clientStartMs', 'clientEndMs', 'dbEpochMs'))
            check(start <= end and math.isfinite(db) and sample['monotonicRttMs'] >= 0, 'invalid clock observation')
            lower, upper = db - end - 1, db - start
            check(lower == sample['dbMinusClientMinMs'] and upper == sample['dbMinusClientMaxMs'],
                  'clock interval differs from observations')
            bounds.append((lower, upper))
        low, high = max(x[0] for x in bounds), min(x[1] for x in bounds)
        check(low <= high, 'unstable clock during sampling')
        limits.append((low, high))
    # This envelope describes offsets observed at either end of the campaign.
    # Only the client monotonic ACK is used as an upper bound on durability.
    return min(x[0] for x in limits), max(x[1] for x in limits)


def verify_restart(summary, restored):
    initial, final = summary['server'], restored['server']
    check(UUID(initial['instanceId']) != UUID(final['instanceId']) and initial['runnerEnabled'] is True
          and final['runnerEnabled'] is False, 'post-campaign reader did not restart with admissions disabled')
    check(epoch_ms(summary['finishedAt']) <= epoch_ms(final['startedAt']) <= epoch_ms(restored['observedAt']),
          'reader predates the completed campaign')
    check(summary['apiBundle'] == restored['apiBundle'] and initial['bundleSha256'] == final['bundleSha256']
          == summary['apiBundle']['sha256'], 'readback bundle differs')
    check(initial['releaseId'] == final['releaseId'] == restored['releaseId'] == summary['releaseId']
          and initial['dedicatedProfile'] == final['dedicatedProfile'] == summary['dedicatedProfile']
          == 'dedicated-ssh-standby-v1' and initial['kitDescriptorSha256'] == final['kitDescriptorSha256']
          == summary['kitDescriptorSha256'], 'readback release or kit differs')


def wal_interval(tx, response, clock, wal):
    check(tx['finishedAt'] == response['finishedAt'] and tx['ackFromGroupStartMs'] == response['sinceWaveMs'],
          'WAL row does not match recorded HTTP acknowledgment')
    check(lsn(wal['start']) <= lsn(tx['walCommitLsn']) < lsn(wal['end']), 'COMMIT LSN outside captured WAL')
    commit = epoch_ms(tx['committedAt'])
    start = epoch_ms(response['startedAt'])
    offset = response['offsetMs']
    check(abs((epoch_us(tx['committedAt']) // 1000 - start + offset) - tx['commitFromGroupStartMs']) < .001,
          'precomputed WAL offset differs from the captured timestamps')
    # The client wall timestamps truncate to milliseconds. Compare both request
    # boundaries with the monotonic timer to expose wall-clock jumps in flight.
    base = commit - start + offset
    base_at_ack = commit - epoch_ms(response['finishedAt']) + response['sinceWaveMs']
    low = min(base, base_at_ack) - clock[1] - 1.001
    high = max(base, base_at_ack) - clock[0] + .001
    check(low <= response['sinceWaveMs'] and high >= offset, 'WAL mark outside the observed request interval')
    return low, high, abs(base_at_ack - base)


def verify_guest(guest, boot):
    check(boot['bootId'] == guest['bootId'] and boot['executionId'] == guest['executionId'],
          'different hosts or executions in guest evidence')
    order = [boot[k] for k in ('bornEpochMs', 'readyEpochMs', 'claimedEpochMs', 'startEpochMs',
                               'handoffEpochMs', 'endedEpochMs')]
    check(all(a <= b for a, b in zip(order, order[1:])), 'invalid host event order')
    check(boot['noAdmission'] is True and 0 < boot['lifetimeMs'] <= 60000, 'invalid single-use lifetime')
    check(boot['qemuReaped'] and boot['overlaysAbsent'] and guest['identityProcessesGone']
          and guest['cleanupVerified'] and guest['failure'] is None,
          'incomplete retirement')
    check(guest['vmVcpus'] == 1 and guest['vmMemoryBytes'] == 2 * 1024**3 and guest['vmNic'] is False,
          'invalid guest envelope')
    check(guest['studentCgroupMaxBytes'] == 128 * 1024**2 and 0 <= guest['studentMs'] < 3000
          and guest['capsulesClean'] and guest['visibleCount'] == 2 and guest['hiddenCount'] == 6,
          'missing exercise or isolation evidence')


def verify_host_identity(summary, closed, host, evidence):
    pins = summary['pins']
    context = closed['finalSnapshot']['context']
    profile = host['standbyProfile']
    manifest_path = evidence / 'guest-manifest.json'
    manifest = read(manifest_path)
    check(closed['initialSnapshot']['context'] == context and host['scope'] == closed['scope']
          and context['brokerGeneration'] == summary['broker']['generation']
          and context['hostId'] == summary['broker']['hostId'] == pins['hostId']
          and context['runnerVersion'] == manifest['runnerVersion'] == 'imp-03-quickjs.13'
          and context['provider'] == 'local-vm', 'physical broker differs from campaign')
    check(context['kitManifestSha256'] == pins['kitManifestSha256'] == profile['manifestSha256']
          == hashlib.sha256(manifest_path.read_bytes()).hexdigest()
          and context['guestSha256'] == pins['guestSha256'] == profile['guestSha256']
          == manifest['guestEntrypointSha256'] == hashlib.sha256((evidence / 'guest.cjs').read_bytes()).hexdigest()
          and context['image'] == pins['image'] == manifest['capsuleImageId'],
          'physical kit differs from campaign')


def verify_replay(http, durable_rows, offers, summary):
    original_rows = {row['key']: row for row in durable_rows if row['phase'].startswith('wave-')}
    replays = [row for row in http if row['phase'] == 'replay']
    durable_replays = [row for row in durable_rows if row['phase'] == 'replay']
    expected = int(any(row['status'] == 201 for row in offers.values()))
    check(len(replays) == len(durable_replays) == expected, 'invalid transport replay count')
    if not expected:
        return
    replay, = replays
    key = replay['key']
    original = offers[key]
    check(replay['status'] == original['status'] == 201 and all(replay[k] == original[k] for k in
          ('actorId', 'assignmentId', 'activityId', 'submittedCodeSha256', 'attemptId', 'executionId', 'publicResultSha256')),
          'transport replay changed the submission')
    check(replay['attemptId'] == summary['replay']['attemptId'] and replay['executionId'] == summary['replay']['executionId']
          and durable_replays[0]['key'] == key and all(durable_replays[0][k] == original_rows[key][k]
          for k in ('facts', 'events', 'studentEvidence', 'readHash')), 'transport replay changed persisted evidence')


def verify_history(history, summary, new_attempts):
    # reread-history appends four HTTP fields to each stored ledger row. Hash
    # the prior SQL rows with the same ordering/serialization as canonicalHash.
    http_fields = {'status', 'requestId', 'readHash', 'sessionIdSha256'}
    ledger = [{k: v for k, v in row.items() if k not in http_fields}
              for attempt, row in history.items() if attempt not in new_attempts]
    check(ledger == sorted(ledger, key=lambda row: row['executionId']), 'retained ledger order differs')
    encoded = json.dumps(ledger, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()
    digest = hashlib.sha256(encoded).hexdigest()
    check(len(ledger) == summary['baseline']['count'] == summary['preexistingPreserved']['count']
          and digest == summary['baseline']['sha256'] == summary['preexistingPreserved']['sha256'],
          'prior SQL ledger differs after restart')


def audit(run, host_path, readback):
    summary = read(run / 'summary.json')
    host = read(host_path)
    closed_file = host_path.parent / 'closed.json'
    closed = read(closed_file)
    check(closed['status'] == 'passed' and hashlib.sha256(closed_file.read_bytes()).hexdigest() == host['closureSha256'],
          'host closure changed')
    memory = closed['memoryAtClosure']
    limit = 8 * 1024**3
    peak = int(memory['memory.peak'])
    events = {k: int(v) for k, v in (line.split() for line in memory['memory.events'].splitlines())}
    check(int(memory['memory.max']) == limit and 0 < peak <= limit
          and int(memory['memory.swap.max']) == int(memory['memory.swap.current']) == 0
          and events['oom'] == events['oom_kill'] == 0,
          'host memory reservation unverified')
    wal = read(run / 'wal-commits.json')
    restored = read(readback)
    check(summary['status'] == 'passed' and summary['profile'] == 'four-simultaneous'
          and summary['preparation'] == 'four-clean-guests-before-each-wave', 'wrong campaign profile or completion state')
    check(summary['campaignId'] == wal['campaignId'] == restored['campaignId'], 'foreign campaign')
    check(wal['wal']['start'] == summary['wal']['start'] and wal['wal']['end'] == summary['wal']['end'],
          'different campaign WAL range')
    verify_restart(summary, restored)
    verify_host_identity(summary, closed, host, host_path.parent)
    clock = clock_observations(run)
    check(host['status'] == 'passed' and host['physicalPeak'] == 4
          and host['keyContentsRestored'] and host['leaseAbsent'] and host['scratchAbsent'] and host['privateSocketAbsent']
          and host['allStandbyRetired'] and host['allScopedOverlaysAbsent']
          and not any(host['processes'].values()), 'host closure or capacity unverified')
    http_file = run / 'http.jsonl'
    check(hashlib.sha256(http_file.read_bytes()).hexdigest() == summary['rawVerified']['sha256'],
          'HTTP evidence changed')
    http = rows(http_file)
    waves = set(range(1, 6))
    prefixes = {f'wave-{n}' for n in waves}
    all_offers = [r for r in http if r['phase'] != 'replay']
    check(len(all_offers) == 20 and {r['phase'] for r in all_offers} == prefixes, 'expected five complete waves')
    offers = unique_index(all_offers, 'key')
    durable_rows = rows(run / 'durable.jsonl')
    durable = unique_index([r for r in durable_rows if r['phase'].startswith('wave-')], 'key')
    verify_replay(http, durable_rows, offers, summary)
    gates = unique_index(rows(run / 'standby-waves.jsonl'), 'wave')
    sql_path = run / 'standby-assignments.jsonl'
    sql_waves = unique_index(rows(sql_path) if sql_path.exists() else [], 'wave')
    check(set(gates) == waves and set(sql_waves) <= waves, 'invalid wave inventory')
    txs = unique_index(wal['results'], 'attemptId')
    unique_index(wal['results'], 'transactionId')
    unique_index(wal['results'], 'walCommitLsn')
    check(set(durable) == {r['key'] for r in all_offers}, 'durable observation keys differ from the offers')
    history = unique_index(restored['rows'], 'attemptId')
    check(restored['scope'] == 'cumulative' and summary['totalIncludingPrevious'] == restored['verified'] == len(history)
          and summary['baseline']['count'] + len(txs) == len(history)
          and all(item['status'] == 200 and item['cleanupState'] == 'VERIFIED' and item['results'] == 1
                  and item['events'] == ['ATTEMPT_SUBMITTED', 'EXECUTION_COMPLETED'] for item in history.values()),
          'incomplete retained history')
    verify_history(history, summary, txs)
    guests = unique_index(host['guests'], 'executionId')
    boots = unique_index(host['standbyGuests'], 'bootId')
    assignments = set()
    used_boots = set()
    markers = set()
    reports = []
    for wave_number, gate in sorted(gates.items()):
        wave_http = [r for r in http if r['phase'] == f'wave-{wave_number}']
        ready = set(gate['bootIds'])
        requested = read(host_path.parent / f'awaiting-wave-{wave_number}.json')
        signal = host_path.parent / f'ready-wave-{wave_number}.json'
        released = read(signal)
        check(hashlib.sha256(signal.read_bytes()).hexdigest() == gate['signalSha256'], 'ready signal bytes changed')
        check(all(requested[k] == gate[k] for k in ('campaignId', 'wave', 'awaitingSince', 'authenticated'))
              and all(released[k] == gate[k] for k in ('campaignId', 'wave', 'generation', 'readyAt', 'bootIds', 'readyEpochMsByBoot')),
              'client readiness barrier differs from operator record')
        check(gate['campaignId'] == summary['campaignId'] and gate['generation'] == summary['broker']['generation'],
              'barrier belongs to another campaign or broker')
        check(len(ready) == len(gate['bootIds']) == 4 and not ready.intersection(used_boots),
              'not four fresh VMs at the wave barrier')
        check(set(gate['readyEpochMsByBoot']) == ready and all(boots[b]['wave'] == wave_number for b in ready),
              'wrong VM wave at readiness barrier')
        check(0 <= gate['awaitingToReadyObservedMs'] <= gate['awaitingToFirstPostMs'],
              'client submitted before observing readiness')
        check(len(wave_http) == len({r['key'] for r in wave_http}) == len({r['actorId'] for r in wave_http}) == 4,
              'missing independent requests')
        check({r['index'] for r in wave_http} == {0, 1, 2, 3}, 'missing or duplicated student positions')
        for r in wave_http:
            check(0 <= r['offsetMs'] < r['sinceWaveMs'] and math.isclose(r['durationMs'] + r['offsetMs'], r['sinceWaveMs'],
                  rel_tol=0, abs_tol=.001), 'inconsistent monotonic request timing')
        http_overlap = min(r['sinceWaveMs'] for r in wave_http) - max(r['offsetMs'] for r in wave_http)
        last_ack = max(r['sinceWaveMs'] for r in wave_http)
        check(math.isclose(gate['lastResponseFromT0Ms'], last_ack, rel_tol=0, abs_tol=.001)
              and math.isclose(gate['awaitingToLastResponseMs'], gate['awaitingToFirstPostMs'] + last_ack,
                               rel_tol=0, abs_tol=.001), 'client wave timer disagrees with HTTP receipts')
        previous_gap = gate['previousLastResponseToFirstPostMs']
        cadence = gate['previousLastResponseToLastResponseMs']
        check((previous_gap is None and cadence is None) if wave_number == 1 else
              previous_gap >= 0 and math.isclose(previous_gap + last_ack, cadence, rel_tol=0, abs_tol=.001),
              'client inter-wave cadence disagrees with HTTP receipts')
        claimed = unique_index(sql_waves.get(wave_number, {}).get('assigned', []), 'executionId')
        bounds = []
        confirmed = []
        intervals = []
        for response in wave_http:
            record = durable[response['key']]
            facts = record['facts']
            check(record['phase'] == response['phase'] and record['index'] == response['index'],
                  'durable observation belongs to a different request')
            if response['status'] == 503:
                check(response['errorCode'] == 'RUNNER_BUSY' and record['operationCount'] == 0
                      and facts['executionId'] is None and not facts['attemptCount'] and not facts['vmCreations'],
                      'unexpected busy side effects')
                continue
            eid = response['executionId']
            attempt = response['attemptId']
            check(response['status'] == 201 and response['diagnosis'] == guests[eid]['diagnosis'] == 'SUCCESS',
                  'unsuccessful submission')
            marker = record['studentEvidence']
            vm, = facts['vmCreations']
            boot_id = vm['bootId']
            pins = summary['pins']
            check(facts['attemptId'] == attempt and facts['executionId'] == vm['executionId'] == eid and facts['completed'],
                  'durable receipt belongs to a different attempt')
            check(vm['kitManifestSha256'] == pins['kitManifestSha256'] and vm['guestSha256'] == pins['guestSha256']
                  and vm['capsuleImageId'] == pins['image'] and vm['runnerVersion'] == 'imp-03-quickjs.13',
                  'durable VM kit differs from the measured profile')
            check(boot_id in ready and boot_id == claimed[eid]['bootId'] and eid not in assignments,
                  'SQL assignment or preboot identity changed')
            boot = boots[boot_id]
            verify_guest(guests[eid], boot)
            check(gate['readyEpochMsByBoot'][boot_id] == boot['readyEpochMs'] <= epoch_ms(gate['readyAt']),
                  'client barrier and guardian readiness differ')
            check(boot['creationId'] == vm['creationId'] and boot['inputSha256'] == marker['inputSha256'],
                  'handoff does not match durable admission')
            check(vm['cleanupVerified'] and response['submittedCodeSha256'] == marker['codeSha256'] == facts['codeSha256']
                  and marker['publicMarkerMatches'] == 2 and facts['resultDurable'] and facts['attemptCount'] == 1,
                  'missing durable per-student code or results')
            check(marker['marker'] not in markers, 'student marker reused')
            markers.add(marker['marker'])
            check(record['events'] == ['ATTEMPT_SUBMITTED', 'EXECUTION_COMPLETED'],
                  'missing completion events')
            check(history[attempt]['status'] == 200 and history[attempt]['executionId'] == eid
                  and history[attempt]['actorId'] == response['actorId'] and history[attempt]['bootId'] == boot_id
                  and history[attempt]['readHash'] == response['publicResultSha256'] == record['readHash'],
                  'post-restart readback mismatch')
            tx = txs[attempt]
            check(tx['executionId'] == eid and tx['wave'] == wave_number and tx['index'] == response['index']
                  and tx['transactionId'] == marker['attemptTransactionId'] and tx['walCommitLsn'],
                  'missing matching commit')
            bounds.append(wal_interval(tx, response, clock, wal['wal']))
            assignments.add(eid)
            confirmed.append(response['sinceWaveMs'])
            intervals.append((boot['handoffEpochMs'], boot['endedEpochMs']))
        check(len(claimed) == len(bounds), 'extra SQL assignments')
        used_boots.update(ready)
        four = len(confirmed) == 4
        wal_low = max(v[0] for v in bounds) if four else None
        wal_high = max(v[1] for v in bounds) if four else None
        physical_overlap = min(b for _, b in intervals) - max(a for a, _ in intervals) if four else None
        concurrent = four and http_overlap > 0 and physical_overlap > 0
        durable_before = concurrent and last_ack < 5000
        verdict = ('verified' if durable_before else 'incomplete' if not four else
                   'not-concurrent' if not concurrent else 'wal-observed-late' if wal_low >= 5000 else 'not-proven')
        reports.append({'wave': wave_number, 'persisted': len(bounds),
                        'readyWaitMs': gate['awaitingToFirstPostMs'],
                        'fourthWalMarkLowerMs': wal_low, 'fourthWalMarkUpperMs': wal_high,
                        'maxClientWallVsMonotonicDifferenceMs': max((v[2] for v in bounds), default=None),
                        'fourthAckMs': last_ack if four else None,
                        'httpOverlapMs': max(0, http_overlap),
                        'assignedVmOverlapMs': max(0, physical_overlap) if four else None,
                        'startSpreadMs': max(r['offsetMs'] for r in wave_http) - min(r['offsetMs'] for r in wave_http),
                        'includingPreparationMs': gate['awaitingToLastResponseMs'],
                        'previousLastResponseToLastResponseMs': gate['previousLastResponseToLastResponseMs'],
                        'walMarksBelow5s': four and wal_high < 5000,
                        'durabilityVerdict': verdict, 'fourSavedBefore5s': durable_before,
                        'fourAcknowledgedBefore5s': four and last_ack < 5000})
    check(len(assignments) == len(txs) == len(guests), 'unmatched physical or durable attempts')
    return {'campaignId': summary['campaignId'], 'verifiedAttempts': len(txs), 'historyCount': len(history),
            'physicalPeak': host['physicalPeak'], 'memoryPeakBytes': peak, 'memoryMaxBytes': limit,
            'dbMinusClientOffsetObservedMs': {'min': clock[0], 'max': clock[1]},
            'verifiedWavesUnder5s': sum(w['fourSavedBefore5s'] for w in reports),
            'firstWavePassed': reports[0]['fourSavedBefore5s'],
            'waves': reports, 'hostAuditSha256': hashlib.sha256(host_path.read_bytes()).hexdigest()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=Path)
    parser.add_argument('host_audit', type=Path)
    parser.add_argument('readback', type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(args.run, args.host_audit, args.readback), indent=2))
