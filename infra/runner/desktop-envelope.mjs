import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const controller = new URL('./desktop-envelope.sh', import.meta.url);
let script;
let swept;
let channel;

function openChannel(source) {
  // Starting wsl.exe for every case adds Windows process startup to the
  // student's deadline. Only these bounded control messages use this pipe.
  const child = spawn(
    'wsl.exe',
    [
      '--distribution',
      'docker-desktop',
      '--exec',
      'sh',
      '-c',
      source,
      'alunza-desktop-envelope',
      'serve',
    ],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
  );
  const pending = new Map();
  let sequence = 0;
  let idle;
  let closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(idle);
    if (channel === transport) channel = undefined;
    for (const operation of pending.values()) {
      clearTimeout(operation.timer);
      operation.reject(
        new Error('Desktop executor envelope controller closed'),
      );
    }
    pending.clear();
    child.stdin.destroy();
    child.kill();
  }
  const transport = {
    send(action, id, container) {
      clearTimeout(idle);
      const ticket = String(++sequence);
      return new Promise((resolve, reject) => {
        pending.set(ticket, {
          resolve,
          reject,
          action,
          timer: setTimeout(stop, 8000),
        });
        child.stdin.write(`${ticket} ${action} ${id} ${container || '-'}\n`);
      });
    },
  };
  child.once('error', stop);
  child.once('close', stop);
  child.stdin.on('error', stop);
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const match = /^(\d+) (\d{1,3})$/.exec(line);
    const operation = match && pending.get(match[1]);
    if (!operation) return stop();
    pending.delete(match[1]);
    clearTimeout(operation.timer);
    if (match[2] === '0') operation.resolve();
    else
      operation.reject(
        new Error('Desktop executor envelope ' + operation.action + ' failed'),
      );
    if (!pending.size) {
      idle = setTimeout(() => {
        if (channel === transport) channel = undefined;
        child.stdin.end();
      }, 3000);
      idle.unref();
    }
  });
  return transport;
}

async function control(action, id, container) {
  script ??= (await readFile(controller, 'utf8')).replaceAll('\r\n', '\n');
  channel ??= openChannel(script);
  await channel.send(action, id, container);
}

export async function openDesktopEnvelope() {
  if (process.platform !== 'win32')
    throw new Error('Windows Docker Desktop required');
  const id = randomUUID();
  // A process crash may leave an empty parent until the next service startup.
  swept ??= control('reap', id).catch((error) => {
    swept = undefined;
    throw error;
  });
  await swept;
  await control('create', id);
  return {
    parent: '/alunza-edu-local/' + id,
    async verify(container) {
      if (!/^[0-9a-f]{64}$/.test(container))
        throw new Error('Invalid capsule identity');
      await control('verify', id, container);
    },
    close: () => control('close', id),
  };
}
