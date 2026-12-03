import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { root, portAvailable, run } from './local.mjs';
import { assertRuntimeTarget, localDemoTarget } from './local-target.mjs';
import { buildApi, nodeService } from './test-environment.mjs';
import {
  engineRequest,
  localSocketPath,
  resolveDockerEndpoint,
} from '../infra/runner/docker-engine.mjs';

const source = localDemoTarget.projectId;
const roles = ['db', 'auth', 'rest', 'storage', 'kong'];
const projectLabel = 'com.alunza.recovery.project';
const ownerLabel = 'com.alunza.recovery.owner';
const containerName = (role, projectId) => `supabase_${role}_${projectId}`;
const docker = (args) => run('docker', args);

export function recoveryTarget(projectId) {
  assert.match(
    projectId,
    /^alunza-recovery-[0-9a-f]{12}$/,
    'RECOVERY_PROJECT_INVALID',
  );
  return Object.freeze({
    projectId,
    networkName: projectId,
    apiPort: 4330,
    webPort: 3330,
    authPort: 20421,
    dbPort: 20422,
    apiUrl: 'http://127.0.0.1:4330',
    webUrl: 'http://127.0.0.1:3330',
    authUrl: 'http://127.0.0.1:20421',
  });
}

// The five local service configurations contain private signing material.
// Only the private backup writer receives this return value. HostConfig, host
// mounts, restart policies, labels, and network membership are not replayed.
export async function captureRecoveryServices() {
  const socket = localSocketPath(await resolveDockerEndpoint(docker));
  const services = {};
  for (const role of roles) {
    const name = containerName(role, source);
    const reply = await engineRequest(
      socket,
      'GET',
      `/v1.45/containers/${name}/json`,
    );
    const item = reply.data;
    assert.ok(
      reply.status === 200 &&
        item.Name === '/' + name &&
        item.Config.Labels?.['com.supabase.cli.project'] === source &&
        item.State.Running,
      'RECOVERY_SOURCE_SERVICE_MISMATCH_' + role,
    );
    assert.match(item.Image, /^sha256:[a-f0-9]{64}$/);
    const { Entrypoint, Cmd, Env, Healthcheck } = item.Config;
    services[role] = { image: item.Image, Entrypoint, Cmd, Env, Healthcheck };
  }
  return { version: 1, sourceProjectId: source, services };
}

function retargetEndpoints(value, target) {
  return value
    .replace(/\bsupabase_([a-z_]+)_alunza-edu-laboratorio-demo\b/g, (_, role) =>
      containerName(role, target.projectId),
    )
    .replace(/\b(127\.0\.0\.1|localhost):18421\b/g, '$1:' + target.authPort)
    .replace(/\b(127\.0\.0\.1|localhost):3300\b/g, '$1:' + target.webPort);
}

function retargetServiceVariable(entry, target) {
  const key = entry.slice(0, entry.indexOf('='));
  if (key === 'KONG_PORT_MAPS')
    return entry.replace(/\b18421(?=:8000\b)/g, String(target.authPort));
  // Keep credentials and storage names byte-identical, even if a fixture's
  // tenant, bucket, key or prefix happens to contain a source endpoint.
  if (
    [
      'API_EXTERNAL_URL',
      'DATABASE_URL',
      'PGRST_DB_URI',
      'IMGPROXY_URL',
      'GOTRUE_DB_DATABASE_URL',
      'GOTRUE_SITE_URL',
      'GOTRUE_URI_ALLOW_LIST',
      'GOTRUE_JWT_ISSUER',
      'GOTRUE_SMTP_HOST',
      'GOTRUE_EXTERNAL_APPLE_REDIRECT_URI',
    ].includes(key) ||
    key.startsWith('GOTRUE_MAILER_URLPATHS_') ||
    key.startsWith('GOTRUE_MAILER_TEMPLATES_')
  )
    return retargetEndpoints(entry, target);
  return entry;
}

export function recoveryContainerSpec(role, recipe, target, owner) {
  assert.deepEqual(target, recoveryTarget(target.projectId));
  assert.ok(roles.includes(role), 'RECOVERY_ROLE_INVALID');
  assert.match(recipe.image, /^sha256:[a-f0-9]{64}$/);
  assert.ok(Array.isArray(recipe.Env), 'RECOVERY_SERVICE_ENV_MISSING');
  const db = role === 'db';
  const gateway = role === 'kong';
  const published = db || gateway;
  const portKey = db ? '5432/tcp' : '8000/tcp';
  const portBindings = published
    ? {
        [portKey]: [
          {
            HostIp: '127.0.0.1',
            HostPort: String(db ? target.dbPort : target.authPort),
          },
        ],
      }
    : {};
  const mounts =
    db || role === 'storage'
      ? [
          {
            Type: 'volume',
            Source: containerName(role, target.projectId),
            Target: db ? '/var/lib/postgresql/data' : '/mnt',
            VolumeOptions: { NoCopy: true },
          },
        ]
      : [];
  const aliases = [role];
  if (db) aliases.push('db.supabase.internal');
  if (gateway) aliases.push('api.supabase.internal');
  return {
    Image: recipe.image,
    Env: recipe.Env.map((entry) => retargetServiceVariable(entry, target)),
    Entrypoint:
      recipe.Entrypoint?.map((value) => retargetEndpoints(value, target)) ??
      null,
    Cmd: recipe.Cmd?.map((value) => retargetEndpoints(value, target)) ?? null,
    Healthcheck: recipe.Healthcheck,
    Labels: { [projectLabel]: target.projectId, [ownerLabel]: owner },
    ExposedPorts: published ? { [portKey]: {} } : {},
    HostConfig: {
      NetworkMode: target.networkName,
      PortBindings: portBindings,
      Mounts: mounts,
      RestartPolicy: { Name: 'no' },
    },
    NetworkingConfig: {
      EndpointsConfig: { [target.networkName]: { Aliases: aliases } },
    },
  };
}

export function restoredRuntimeState(origin, target) {
  assertRuntimeTarget(origin, localDemoTarget);
  assert.deepEqual(target, recoveryTarget(target.projectId));
  const url = new URL(origin.migrationUrl);
  url.hostname = '127.0.0.1';
  url.port = String(target.dbPort);
  return {
    ...origin,
    projectId: target.projectId,
    authUrl: target.authUrl,
    migrationUrl: url.href,
  };
}

export async function assertRecoveryDatabaseOwner(projectId, owner) {
  const target = recoveryTarget(projectId);
  assert.match(owner, /^[a-f0-9]{32}$/, 'RECOVERY_VOLUME_OWNER_REQUIRED');
  const name = containerName('db', projectId);
  const socket = localSocketPath(await resolveDockerEndpoint(docker));
  const { status, data } = await engineRequest(
    socket,
    'GET',
    `/v1.45/containers/${name}/json`,
  );
  assert.ok(
    status === 200 &&
      data.Name === '/' + name &&
      data.State.Running &&
      data.Config.Labels?.[projectLabel] === projectId &&
      data.Config.Labels?.[ownerLabel] === owner,
    'RECOVERY_DB_OWNER_MISMATCH',
  );
  assert.deepEqual(
    data.NetworkSettings.Ports['5432/tcp'],
    [{ HostIp: '127.0.0.1', HostPort: String(target.dbPort) }],
    'RECOVERY_DB_BINDING_MISMATCH',
  );
}

function apiEnvironment(target, state) {
  const url = new URL(state.migrationUrl);
  url.username = 'alunza_app';
  url.password = state.applicationPassword;
  return {
    HOST: '127.0.0.1',
    PORT: String(target.apiPort),
    ENVIRONMENT: 'local',
    APP_ORIGIN: target.webUrl,
    ALLOWED_ORIGINS: target.webUrl,
    DATABASE_URL: url.href,
    SUPABASE_JWKS_URL: target.authUrl + '/auth/v1/.well-known/jwks.json',
    SUPABASE_JWT_ISSUER: target.authUrl + '/auth/v1',
    SUPABASE_JWT_AUDIENCE: 'authenticated',
    SUPABASE_URL: target.authUrl,
    SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
    SUPABASE_SECRET_KEY: state.authAdminKey,
    // Restored execution IDs belong to DEMO. The periodic reconciler in this
    // readback API must never be able to reach the host's Docker daemon.
    DOCKER_HOST: 'disabled://restored-demo',
    PRACTICE_RUNNER_ENABLED: 'false',
    HELP_WORKER_ENABLED: 'false',
    MATERIALS_WORKER_ENABLED: 'false',
    SIGNALS_WORKER_ENABLED: 'false',
    INVITATION_WORKER_ENABLED: 'false',
    EVALUATION_ENABLED: 'false',
  };
}

export async function buildRecoveryWeb(scratch, target, state) {
  const origin = join(root, 'apps/web');
  const dir = join(scratch, 'web');
  await mkdir(dir);
  for (const name of [
    'src',
    'tsconfig.json',
    'postcss.config.mjs',
    'package.json',
  ]) {
    await cp(join(origin, name), join(dir, name), { recursive: true });
  }
  // Build the canonical application with target-specific public URLs.
  // Next writes generated declarations and may edit tsconfig in this private build directory.
  const configUrl = pathToFileURL(join(origin, 'next.config.mjs')).href;
  await writeFile(
    join(dir, 'next.config.mjs'),
    `export {default} from ${JSON.stringify(configUrl)};\n`,
  );
  const env = {
    NEXT_PUBLIC_API_BASE_URL: target.apiUrl,
    NEXT_PUBLIC_SUPABASE_URL: target.authUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
    NEXT_TELEMETRY_DISABLED: '1',
  };
  const binary = join(root, 'node_modules/next/dist/bin/next');
  const localVariables = [
    'PATH',
    'SystemRoot',
    'USERPROFILE',
    'HOME',
    'TEMP',
    'TMP',
    'COMSPEC',
    'PATHEXT',
    'LOCALAPPDATA',
    'APPDATA',
    'NUMBER_OF_PROCESSORS',
  ];
  const buildEnvironment = Object.fromEntries(
    localVariables
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );
  await promisify(execFile)(process.execPath, [binary, 'build'], {
    env: { ...buildEnvironment, ...env },
    cwd: dir,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    timeout: 300_000,
  });
  return nodeService(
    [
      binary,
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(target.webPort),
    ],
    env,
    dir,
  );
}

async function waitForService(socket, id, role) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const { data: item } = await engineRequest(
      socket,
      'GET',
      `/v1.45/containers/${id}/json`,
    );
    assert.ok(item.State.Running, 'RECOVERY_SERVICE_EXITED_' + role);
    if (!item.State.Health || item.State.Health.Status === 'healthy')
      return item;
    await delay(300);
  }
  throw new Error('RECOVERY_SERVICE_UNREADY_' + role);
}

export async function withRecoveryRuntime(
  { projectId, backupDir, owner, checkData },
  action,
) {
  const target = recoveryTarget(projectId);
  assert.ok(
    typeof owner === 'string' && /^[a-f0-9]{32}$/.test(owner),
    'RECOVERY_VOLUME_OWNER_REQUIRED',
  );
  const privateRoot = join(root, '.local');
  assert.equal(
    resolve(await realpath(privateRoot)),
    resolve(privateRoot),
    'RECOVERY_PATH_LINK',
  );
  assert.equal(
    dirname(resolve(backupDir)),
    join(privateRoot, 'recovery-backups'),
    'RECOVERY_BACKUP_DIRECTORY',
  );
  assert.match(basename(backupDir), /^[a-f0-9]{12}$/);
  assert.equal(
    resolve(await realpath(backupDir)),
    resolve(backupDir),
    'RECOVERY_PATH_LINK',
  );
  const readPrivate = async (name) => {
    const path = join(backupDir, name);
    assert.equal(resolve(await realpath(path)), path, 'RECOVERY_PATH_LINK');
    return JSON.parse(await readFile(path, 'utf8'));
  };
  const recipes = await readPrivate('services.json');
  assert.equal(recipes.version, 1);
  assert.equal(recipes.sourceProjectId, source);
  const state = restoredRuntimeState(await readPrivate('runtime.json'), target);
  const socket = localSocketPath(await resolveDockerEndpoint(docker));
  for (const port of [
    target.dbPort,
    target.authPort,
    target.apiPort,
    target.webPort,
  ])
    assert.ok(await portAvailable(port), 'RECOVERY_PORT_OCCUPIED_' + port);
  for (const role of ['db', 'storage']) {
    const { status, data } = await engineRequest(
      socket,
      'GET',
      `/v1.45/volumes/${containerName(role, projectId)}`,
    );
    assert.ok(
      status === 200 &&
        data.Labels?.[projectLabel] === projectId &&
        data.Labels?.[ownerLabel] === owner,
      'RECOVERY_VOLUME_OWNERSHIP_' + role,
    );
  }
  const scratch = join(privateRoot, projectId);
  await mkdir(scratch, { mode: 0o700 });
  let network, api, web;
  const ids = [];
  let failure, value;
  try {
    const createdNetwork = await engineRequest(
      socket,
      'POST',
      '/v1.45/networks/create',
      {
        body: {
          Name: target.networkName,
          Driver: 'bridge',
          CheckDuplicate: true,
          Options: {
            'com.docker.network.bridge.host_binding_ipv4': '127.0.0.1',
            'com.docker.network.bridge.enable_ip_masquerade': 'false',
          },
          Labels: { [projectLabel]: projectId, [ownerLabel]: owner },
        },
      },
    );
    assert.equal(createdNetwork.status, 201, 'RECOVERY_NETWORK_CREATE');
    network = createdNetwork.data.Id;
    for (const role of roles) {
      const name = containerName(role, projectId);
      const body = recoveryContainerSpec(
        role,
        recipes.services[role],
        target,
        owner,
      );
      const created = await engineRequest(
        socket,
        'POST',
        `/v1.45/containers/create?name=${name}`,
        { body },
      );
      assert.equal(
        created.status,
        201,
        'RECOVERY_CREATE_' + role + '_' + created.status,
      );
      const id = created.data.Id;
      ids.push(id);
      const started = await engineRequest(
        socket,
        'POST',
        `/v1.45/containers/${id}/start`,
      );
      assert.equal(
        started.status,
        204,
        'RECOVERY_START_' + role + '_' + started.status,
      );
      const item = await waitForService(socket, id, role);
      for (const [key, list] of Object.entries(body.HostConfig.PortBindings))
        assert.deepEqual(
          item.NetworkSettings.Ports[key],
          list,
          'RECOVERY_BINDING_' + role,
        );
    }
    if (checkData) await checkData();
    await buildApi().catch((cause) => {
      throw new Error('RECOVERY_API_BUILD_FAILED', { cause });
    });
    api = nodeService(
      [join(root, 'apps/api/dist/main.js')],
      apiEnvironment(target, state),
    );
    await api.start(target.apiUrl + '/health/ready').catch((cause) => {
      throw new Error('RECOVERY_API_UNREADY', { cause });
    });
    web = await buildRecoveryWeb(scratch, target, state).catch((cause) => {
      throw new Error('RECOVERY_WEB_BUILD_FAILED', { cause });
    });
    await web.start(target.webUrl + '/acceso').catch((cause) => {
      throw new Error('RECOVERY_WEB_UNREADY', { cause });
    });
    value = await action({ target, state });
  } catch (error) {
    failure = error;
  } finally {
    const cleanup = [];
    for (const item of [web, api]) {
      try {
        await item?.stop();
      } catch (error) {
        cleanup.push(error);
      }
    }
    for (const id of ids.reverse()) {
      try {
        const path = `/v1.45/containers/${id}`;
        const { data } = await engineRequest(socket, 'GET', path + '/json');
        assert.equal(
          data.Config.Labels[ownerLabel],
          owner,
          'RECOVERY_CONTAINER_OWNER',
        );
        const removed = await engineRequest(
          socket,
          'DELETE',
          path + '?force=1&v=1',
        );
        assert.equal(removed.status, 204, 'RECOVERY_REMOVE_CONTAINER');
      } catch (error) {
        cleanup.push(error);
      }
    }
    if (network) {
      try {
        const path = `/v1.45/networks/${network}`;
        const { data } = await engineRequest(socket, 'GET', path);
        assert.equal(data.Labels[ownerLabel], owner, 'RECOVERY_NETWORK_OWNER');
        const removed = await engineRequest(socket, 'DELETE', path);
        assert.equal(removed.status, 204, 'RECOVERY_REMOVE_NETWORK');
      } catch (error) {
        cleanup.push(error);
      }
    }
    try {
      assert.equal(
        resolve(await realpath(scratch)),
        scratch,
        'RECOVERY_PATH_LINK',
      );
      await rm(scratch, { recursive: true });
    } catch (error) {
      cleanup.push(error);
    }
    if (cleanup.length)
      failure = new AggregateError(
        [...(failure ? [failure] : []), ...cleanup],
        'RECOVERY_RUNTIME_CLEANUP_FAILED',
      );
  }
  if (failure) throw failure;
  return value;
}
