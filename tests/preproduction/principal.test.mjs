import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { principalCommand } from '../../scripts/principal.mjs';

const { scripts } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);

test.each([
  ['prepare', 'local:prepare'],
  ['start', 'local:start'],
  ['status', 'local:status'],
  ['stop', 'local:stop'],
  ['recover', 'local:recover'],
  ['credentials', 'local:demo:credentials'],
  ['check', 'local:check'],
])(
  '%s defaults to the copy-owned workspace through either npm entry',
  (action, alias) => {
    expect(scripts.principal).toBe('node scripts/principal.mjs');
    expect(scripts[alias]).toBe(`${scripts.principal} ${action}`);
    const plan = principalCommand([action], alias, 'win32');
    expect(plan).toEqual(principalCommand([action], 'principal', 'win32'));
    expect(plan.environment).toEqual({
      ALUNZA_REPRODUCTION_INSTANCE: 'paquete',
      ALUNZA_DESKTOP_ENVELOPE: '1',
    });
    expect(plan.args).toEqual(
      action === 'check'
        ? ['--profile', 'reproduction']
        : [action, '--profile', 'reproduction'],
    );
    expect(plan.script).toBe(
      action === 'check' ? 'local-demo-check.mjs' : 'local-workspace.mjs',
    );
  },
);

test('read and artifacts remain scoped to the copy on every platform', () => {
  expect(principalCommand(['read'], 'principal', 'linux')).toEqual({
    script: 'local-demo-check.mjs',
    args: ['--profile', 'reproduction', '--read-only'],
    environment: { ALUNZA_REPRODUCTION_INSTANCE: 'paquete' },
  });
  expect(
    principalCommand(['check', '--read-only'], 'local:check', 'linux'),
  ).toEqual(principalCommand(['read'], 'principal', 'linux'));
  expect(principalCommand(['artifacts'], 'principal').args).toEqual([
    '--profile',
    'reproduction',
  ]);
  expect(principalCommand(['artifacts'], 'principal').script).toBe(
    'verify-artifacts.mjs',
  );
});

test('explicit local profiles keep the controller contract and its existing instance', () => {
  expect(
    principalCommand(['start', '--profile', 'verification'], 'local:start'),
  ).toEqual({
    script: 'local-workspace.mjs',
    args: ['start', '--profile', 'verification'],
    environment: {},
  });
  expect(
    principalCommand(
      ['check', '--profile', 'reproduction', '--read-only'],
      'local:check',
    ),
  ).toEqual({
    script: 'local-demo-check.mjs',
    args: ['--profile', 'reproduction', '--read-only'],
    environment: {},
  });
  expect(() =>
    principalCommand(['stop', '--profile', 'demo'], 'principal'),
  ).toThrow();
  expect(() => principalCommand(['read', '--unused'], 'principal')).toThrow();
  expect(() => principalCommand(['toString'], 'principal')).toThrow();
});
