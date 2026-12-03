import { describe, expect, test } from '@jest/globals';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inspectLinuxVmPlan } from '../../scripts/linux-vm-preproduction-plan.mjs';

const examplePath = new URL(
  '../../infra/preproduction/linux-vm-plan.example.json',
  import.meta.url,
);
const bytes = await readFile(examplePath);
const example = () => JSON.parse(bytes);
const ryzenDraft = JSON.parse(
  await readFile(
    new URL(
      '../../infra/preproduction/linux-vm-ryzen.draft.json',
      import.meta.url,
    ),
  ),
);

describe('preparación offline de VM Linux .13 para preproducción', () => {
  test('verifica el broker y el huésped medidos y enumera lo que falta', async () => {
    const report = await inspectLinuxVmPlan(example());
    expect(report).toMatchObject({
      status: 'INCOMPLETE_PLAN',
      missing: ['TARGET_DETAILS', 'TARGET_DOSSIER', 'KIT_MANIFEST'],
      brokerAndGuestVerified: true,
      kitManifestVerified: false,
      admissionsEnabled: false,
      remoteGates: 'UNMEASURED',
    });
  });

  test.each([
    ['guest', 'studentGroupMemoryMiB', 256],
    ['guest', 'totalExecutionMs', 3001],
    ['guest', 'combinedOutputBytes', 0],
    ['guest', 'network', true],
    ['guest', 'freshVmPerAdmission', false],
    ['guest', 'vcpus', 2],
    ['guest', 'memoryMiB', 128],
    ['guest', 'swapBytes', 1],
    ['lifecycle', 'privateAuthenticatedTransport', false],
    ['lifecycle', 'externalTtlMs', 0],
    ['lifecycle', 'releaseSlotOnlyAfterRetirementProof', false],
    ['lifecycle', 'replayWithoutRedispatch', false],
    ['measurement', 'samplesPerModePerProfile', 49],
    ['measurement', 'includeColdAndWarm', false],
    ['measurement', 'concurrency', 1],
  ])('rechaza cambiar %s.%s', async (section, field, value) => {
    const plan = example();
    plan[section][field] = value;
    await expect(inspectLinuxVmPlan(plan)).rejects.toThrow('INVALID_PLAN');
  });

  test('rechaza otro broker aun cuando el digest tenga formato correcto', async () => {
    const plan = example();
    plan.candidate.brokerSha256 = '0'.repeat(64);
    await expect(inspectLinuxVmPlan(plan)).rejects.toThrow(
      'CANDIDATE_MISMATCH',
    );
  });

  test.each([
    { admissionsEnabled: true },
    { environment: 'production' },
    { sshHost: 'unused' },
  ])('rechaza cambios de ámbito %j', async (changes) => {
    await expect(
      inspectLinuxVmPlan({ ...example(), ...changes }),
    ).rejects.toThrow('INVALID_PLAN');
  });

  test('rechaza un manifiesto distinto del kit físico admitido', async () => {
    await expect(
      inspectLinuxVmPlan(example(), { kitManifest: examplePath }),
    ).rejects.toThrow('KIT_MANIFEST_MISMATCH');
  });

  test('vincula los bytes del expediente sin acreditar el destino declarado', async () => {
    const plan = example();
    plan.target = {
      operator: 'Operador de prueba',
      region: 'region-1',
      computeProfile: 'perfil-1',
      privateServiceIdentity: 'api-test',
      privateTransport: 'Servicio privado autenticado de prueba',
      independentGuardianIdentity: 'guardian-test',
      retirementMechanism:
        'El guardián de prueba conserva su TTL al caer el supervisor.',
      inventoryScope: 'ensayo-1',
      capabilityDossierSha256: createHash('sha256').update(bytes).digest('hex'),
      estimate: {
        currency: 'CLP',
        maximumMinorUnits: 1,
        maximumDurationSeconds: 60,
      },
    };
    const report = await inspectLinuxVmPlan(plan, {
      targetDossier: examplePath,
    });
    expect(report).toMatchObject({
      missing: ['KIT_MANIFEST'],
      targetDossierDigestVerified: true,
      remoteGates: 'UNMEASURED',
    });
    plan.target.independentGuardianIdentity =
      plan.target.privateServiceIdentity;
    expect(
      (await inspectLinuxVmPlan(plan, { targetDossier: examplePath })).missing,
    ).toEqual(['KIT_MANIFEST']);
    plan.target.retirementMechanism = null;
    expect(
      (await inspectLinuxVmPlan(plan, { targetDossier: examplePath })).missing,
    ).toContain('target.retirementMechanism');
    plan.target.capabilityDossierSha256 = '0'.repeat(64);
    await expect(
      inspectLinuxVmPlan(plan, { targetDossier: examplePath }),
    ).rejects.toThrow('TARGET_DOSSIER_MISMATCH');
  });

  test('acopla el borrador Ryzen y verifica su expediente real antes de informar pendientes específicos', async () => {
    const report = await inspectLinuxVmPlan(example(), {
      targetDraft: ryzenDraft,
    });
    expect(report).toMatchObject({
      status: 'INCOMPLETE_PLAN',
      admissionsEnabled: false,
      remoteGates: 'UNMEASURED',
      targetDossierDigestVerified: true,
      missing: ['target.estimate.maximumMinorUnits', 'KIT_MANIFEST'],
    });
  });

  test('mantiene el valor cero y diferencia omisión, nulo y dato inválido', async () => {
    const plan = example();
    plan.target = {
      operator: 'LAB',
      region: null,
      estimate: { currency: 'CLP', maximumMinorUnits: 0 },
    };
    const { missing } = await inspectLinuxVmPlan(plan);
    expect(missing).toEqual(
      expect.arrayContaining([
        'target.region',
        'target.computeProfile',
        'target.estimate.maximumDurationSeconds',
      ]),
    );
    expect(missing).not.toContain('target.estimate.maximumMinorUnits');
    expect(missing).not.toContain('target.estimate.currency');
    plan.target.estimate.maximumMinorUnits = -1;
    await expect(inspectLinuxVmPlan(plan)).rejects.toThrow(
      'target.estimate.maximumMinorUnits',
    );
  });

  test('un borrador no sustituye valores del destino ni altera el contrato de recursos', async () => {
    const plan = example();
    plan.target = { region: 'privada' };
    await expect(
      inspectLinuxVmPlan(plan, { targetDraft: ryzenDraft }),
    ).rejects.toThrow('TARGET_ALREADY_DEFINED');
    await expect(
      inspectLinuxVmPlan(example(), {
        targetDraft: { ...ryzenDraft, guest: { memoryMiB: 512 } },
      }),
    ).rejects.toThrow('INVALID_TARGET_DRAFT');
    await expect(
      inspectLinuxVmPlan(example(), {
        targetDraft: { ...ryzenDraft, dossier: '../../archivo.md' },
      }),
    ).rejects.toThrow('INVALID_TARGET_DRAFT');
  });
});
