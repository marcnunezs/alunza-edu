import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  Cdp,
  chromeExecutable,
  click,
  evaluate,
  until,
} from './evaluation-browser-driver.mjs';
import {
  assertDemoCheckState,
  validateDemoSnapshot,
} from './local-demo-check.mjs';
import {
  localReproductionTarget as target,
  localReproductionWorkspaceDirectory,
} from './local-target.mjs';

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const runtime = await readJson(
  join(localReproductionWorkspaceDirectory, '.local/runtime.json'),
);
assertDemoCheckState(runtime, target);
const directory = '.local/evidence/local-reproduction';
const story = validateDemoSnapshot(
  await readJson(join(directory, 'three-role-snapshot.json')),
  target,
);
if (!story.completed)
  throw new Error('Se requiere la historia completa de los tres roles.');
const { users } = await readJson('fixtures/foundation/identity.json');
const screens = {
  STUDENT: {
    path: `/actividades/${story.activityId}/ejercicios/${story.assignmentId}`,
    ready: '#student-code:not([readonly])',
    endpoint: `/api/v1/activities/${story.activityId}/exercises/${story.assignmentId}`,
  },
  TEACHER: {
    path: `/clases/${story.classId}/tablero`,
    ready: '[data-cy="dashboard-summary"]',
    endpoint: `/api/v1/classes/${story.classId}/dashboard`,
  },
  ADMIN: {
    path: `/administracion/organizaciones/${users[0].organizationId}/auditoria`,
    ready: '[data-testid="audit-list-ready"]',
    endpoint: `/api/v1/organizations/${users[0].organizationId}/audit-events`,
  },
};
const homeReady = 'main a[href^="/academia?org="]';
const results = [];
const batches = 8;
const navigations = 20;
const round = (value) => Math.round(value * 10) / 10;
const receipt = join(directory, `screen-performance-${randomUUID()}.json`);

function summarize(samples) {
  const durations = samples.map((row) => row.ms).sort((a, b) => a - b);
  return {
    samples: samples.length,
    failures: samples.filter((row) => !row.ok).length,
    p95Ms: durations.length
      ? durations[Math.ceil(durations.length * 0.95) - 1]
      : null,
  };
}

function collectRequests(cdp, session, role) {
  const active = new Map();
  const rows = [];
  const remove = cdp.listen(({ method, params, sessionId }) => {
    if (sessionId !== session || !params.requestId) return;
    if (method === 'Network.requestWillBeSent') {
      const { origin, pathname } = new URL(params.request.url);
      let endpoint;
      if (
        origin === target.authUrl &&
        pathname === '/auth/v1/token' &&
        params.request.method === 'POST'
      )
        endpoint = 'auth';
      if (origin === target.apiUrl && params.request.method === 'GET') {
        if (pathname === '/api/v1/me') endpoint = 'me';
        if (pathname === screens[role].endpoint) endpoint = 'detail';
      }
      if (endpoint)
        active.set(params.requestId, { endpoint, start: params.timestamp });
    }
    const req = active.get(params.requestId);
    if (!req) return;
    if (method === 'Network.responseReceived')
      req.status = params.response.status;
    if (
      method === 'Network.loadingFinished' ||
      method === 'Network.loadingFailed'
    ) {
      rows.push({
        endpoint: req.endpoint,
        ms: round((params.timestamp - req.start) * 1000),
        status: req.status ?? null,
        ok:
          method === 'Network.loadingFinished' &&
          req.status >= 200 &&
          req.status < 300,
        cancelled: params.canceled === true,
      });
      active.delete(params.requestId);
    }
  });
  return { rows, remove };
}

async function awaitContent(cdp, session, path, selector) {
  const expression = `location.pathname===${JSON.stringify(path)} && !!document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`;
  await until(
    () => evaluate(cdp, session, expression).catch(() => false),
    'CONTENT_TIMEOUT',
    15000,
  );
  await evaluate(
    cdp,
    session,
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
  );
}

async function measure(
  cdp,
  session,
  role,
  action,
  index,
  trigger,
  path,
  selector,
) {
  const requests = collectRequests(cdp, session, role);
  let ok = false;
  const start = performance.now();
  try {
    await trigger();
    await awaitContent(cdp, session, path, selector);
    ok = true;
  } catch {
    // Keep the elapsed timeout/error in the distribution, then start a fresh case.
  } finally {
    requests.remove();
    results.push({
      role,
      action,
      index,
      ms: round(performance.now() - start),
      ok,
      network: requests.rows,
    });
  }
  return ok;
}

async function trial(cdp, role, index) {
  const user = users.find((entry) => entry.role === role);
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  try {
    const { targetId } = await cdp.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    });
    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send(
      'Network.setBlockedURLs',
      { urls: ['https://*', 'file://*'] },
      sessionId,
    );
    const navigate = (path) =>
      cdp.send('Page.navigate', { url: target.webUrl + path }, sessionId);
    await navigate('/acceso');
    await awaitContent(cdp, sessionId, '/acceso', '#email');
    // Use the page's inputs, sign-in button and role membership; no tokens in the receipt.
    await evaluate(
      cdp,
      sessionId,
      `((values)=>{
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      ['#email','#password'].forEach((selector,i)=>{
        const input=document.querySelector(selector); setter.call(input,values[i]);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      });
    })(${JSON.stringify([user.email, runtime.fixturePassword])})`,
    );
    const logged = await measure(
      cdp,
      sessionId,
      role,
      'login',
      index,
      () => click(cdp, sessionId, 'form button[type="submit"]'),
      '/inicio',
      homeReady,
    );
    if (logged && index === 0) {
      const screen = screens[role];
      for (let i = 0; i < navigations; i++) {
        await navigate('/inicio');
        await awaitContent(cdp, sessionId, '/inicio', homeReady);
        await measure(
          cdp,
          sessionId,
          role,
          'screen',
          i,
          () => navigate(screen.path),
          screen.path,
          screen.ready,
        );
      }
    }
  } finally {
    await cdp.send('Target.disposeBrowserContext', { browserContextId });
  }
}

const profile = await mkdtemp(join(tmpdir(), 'alunza-screen-times-'));
const child = spawn(
  await chromeExecutable(),
  [
    '--headless=new',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,800',
    'about:blank',
  ],
  { windowsHide: true, stdio: 'ignore' },
);
let cdp, version;
try {
  const socket = await until(async () => {
    const content = await readFile(
      join(profile, 'DevToolsActivePort'),
      'utf8',
    ).catch(() => null);
    if (!content) return null;
    const [port, suffix] = content.trim().split(/\r?\n/);
    return /^\d+$/.test(port) &&
      /^\/devtools\/browser\/[a-z0-9-]+$/i.test(suffix)
      ? `ws://127.0.0.1:${port}${suffix}`
      : null;
  }, 'CHROME_TIMEOUT');
  cdp = await Cdp.connect(socket);
  version = (await cdp.send('Browser.getVersion')).product;
  for (let index = 0; index < batches; index++) {
    for (const role of Object.keys(screens)) await trial(cdp, role, index);
  }
} finally {
  await cdp?.send('Browser.close').catch(() => {});
  cdp?.socket.close();
  if (child.exitCode === null) child.kill();
  const summary = Object.keys(screens).map((role) => {
    const subset = results.filter((row) => row.role === role);
    const groups = {};
    for (const action of ['login', 'screen']) {
      const rows = subset.filter((row) => row.action === action);
      const network = rows.flatMap((row) => row.network);
      groups[action] = {
        ...summarize(rows),
        firstMs: rows[0]?.ms ?? null,
        network: Object.fromEntries(
          [...new Set(network.map((r) => r.endpoint))].map((key) => [
            key,
            summarize(network.filter((r) => r.endpoint === key)),
          ]),
        ),
      };
    }
    return { role, ...groups };
  });
  const complete =
    results.length === 3 * (batches + navigations) &&
    results.every(
      (row) =>
        row.ok &&
        row.network.some(
          (net) =>
            net.ok &&
            net.endpoint === (row.action === 'login' ? 'auth' : 'detail'),
        ) &&
        (row.action !== 'login' ||
          row.network.some((net) => net.ok && net.endpoint === 'me')),
    );
  await mkdir(directory, { recursive: true });
  await writeFile(
    receipt,
    JSON.stringify(
      {
        observedAt: new Date().toISOString(),
        projectId: target.projectId,
        story: story.runId,
        browser: version,
        concurrency: 1,
        viewport: [1280, 800],
        complete,
        summary,
        results,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify({ receipt, complete, summary }));
  if (!complete) process.exitCode = 1;
}
