import { fileURLToPath } from 'node:url';

const actions = {
  prepare: ['local-workspace.mjs', 'prepare'],
  start: ['local-workspace.mjs', 'start'],
  status: ['local-workspace.mjs', 'status'],
  stop: ['local-workspace.mjs', 'stop'],
  recover: ['local-workspace.mjs', 'recover'],
  credentials: ['local-workspace.mjs', 'credentials'],
  check: ['local-demo-check.mjs'],
  read: ['local-demo-check.mjs'],
  artifacts: ['verify-artifacts.mjs'],
  'ai-enable': ['local-workspace.mjs', 'ai-enable'],
  'ai-index': ['principal-ai-check.mjs', 'index'],
  'ai-check': ['principal-ai-check.mjs', 'check'],
  'ai-prompts': ['principal-ai.mjs'],
  'demo-paridad': ['demo-paridad.mjs'],
  'demo-tablero': ['demo-classroom-history.mjs'],
};

export function principalCommand(argv, npmEvent, platform = process.platform) {
  const [action, ...options] = argv;
  if (!Object.hasOwn(actions, action))
    throw new Error(
      `Use npm run principal -- <${Object.keys(actions).join('|')}>.`,
    );
  const [script, ...command] = actions[action];

  if (
    action.startsWith('ai-') &&
    process.env.ALUNZA_REPRODUCTION_INSTANCE === 'paquete-paralelo'
  )
    throw new Error(
      'El perfil paralelo sirve la demostración en TEST. Para Azure usa la instancia principal dedicada en el puerto 3360.',
    );

  // Historical npm aliases accept an explicit target for controlled rehearsals.
  if (npmEvent?.startsWith('local:') && options[0] === '--profile')
    return { script, args: [...command, ...options], environment: {} };

  if (
    options.length &&
    action !== 'ai-enable' &&
    !(
      action === 'ai-prompts' &&
      options.length === 1 &&
      options[0] === '--apply'
    ) &&
    !(
      ['check', 'demo-tablero', 'demo-paridad'].includes(action) &&
      options.length === 1 &&
      options[0] === '--read-only'
    )
  )
    throw new Error('Opción no admitida para el perfil principal.');
  const args = ['ai-index', 'ai-check', 'ai-prompts'].includes(action)
    ? [...command]
    : [...command, '--profile', 'reproduction'];
  if (action === 'ai-enable' || action === 'ai-prompts') args.push(...options);
  if (action === 'read' || options[0] === '--read-only')
    args.push('--read-only');
  const environment = {
    ALUNZA_REPRODUCTION_INSTANCE:
      process.env.ALUNZA_REPRODUCTION_INSTANCE === 'paquete-paralelo'
        ? 'paquete-paralelo'
        : 'paquete',
  };
  if (platform === 'win32') environment.ALUNZA_DESKTOP_ENVELOPE = '1';
  return { script, args, environment };
}

if (import.meta.main) {
  try {
    const { script, args, environment } = principalCommand(
      process.argv.slice(2),
      process.env.npm_lifecycle_event,
    );
    // The selected controller reads its target at import time. Reuse its CLI in
    // this process so the terminal, signals and exit status reach the real owner.
    Object.assign(process.env, environment);
    const entry = new URL(script, import.meta.url);
    process.argv = [process.execPath, fileURLToPath(entry), ...args];
    await import(entry.href);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
