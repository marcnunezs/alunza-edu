import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  Cdp,
  click,
  evaluate,
  chromeExecutable,
  until,
} from './evaluation-browser-driver.mjs';
import { localAiTarget } from './local-target.mjs';
import { privateJson, sha256 } from './evaluation-client.mjs';
import { materials } from '../fixtures/demo/materials.mjs';
import { localAiCorrectedCode } from './local-ai-cases.mjs';

export async function checkDeliveryInChrome({
  directory,
  client,
  prepared,
  restartApi,
}) {
  const entry = prepared.cases.find((c) => c.name === 'functional');
  const { actorId, attemptId, activityId } = entry.binding;
  const original = await client.product(actorId, `/attempts/${attemptId}`);
  const route = `/actividades/${activityId}/ejercicios/${original.assignmentId}`;
  const runtime = join(directory, 'functional-chrome-' + randomUUID());
  await mkdir(runtime, { mode: 0o700 });
  const browser = spawn(
    await chromeExecutable(),
    [
      '--headless=new',
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--disable-background-networking',
      '--disable-component-update',
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1440,900',
      `--user-data-dir=${runtime}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let cdp, applicationSession;
  try {
    const ws = await until(async () => {
      if (browser.exitCode !== null) throw new Error('LOCAL_AI_CHROME_EXITED');
      try {
        const [port, path] = (
          await readFile(join(runtime, 'DevToolsActivePort'), 'utf8')
        )
          .trim()
          .split(/\r?\n/);
        return /^\d+$/.test(port) &&
          /^\/devtools\/browser\/[a-f0-9-]+$/i.test(path)
          ? `ws://127.0.0.1:${port}${path}`
          : null;
      } catch (error) {
        if (!['ENOENT', 'EBUSY'].includes(error.code)) throw error;
        return null;
      }
    }, 'LOCAL_AI_CDP_TIMEOUT');
    cdp = await Cdp.connect(ws);
    const { targetId } = await cdp.send('Target.createTarget', {
      url: 'about:blank',
    });
    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    applicationSession = sessionId;
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: runtime,
    });
    const access = await client.sessions.token(actorId);
    const session = {
      ...client.sessions.value.actors[actorId],
      access_token: access,
      token_type: 'bearer',
      user: { id: actorId },
    };
    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source: `if(location.origin===${JSON.stringify(localAiTarget.webUrl)})localStorage.setItem(${JSON.stringify('alunza.auth.' + new URL(localAiTarget.authUrl).host)},${JSON.stringify(JSON.stringify(session))});`,
      },
      sessionId,
    );
    const read = (expression) => evaluate(cdp, sessionId, expression);
    const button = async (selector) => {
      try {
        return await click(cdp, sessionId, selector);
      } catch (error) {
        if (error.code !== 'BROWSER_CONTROL_NOT_READY') throw error;
        const control = [...selector.matchAll(/data-cy="([a-z-]+)"/g)].at(
          -1,
        )?.[1];
        throw new Error(
          'LOCAL_AI_CONTROL_NOT_READY_' +
            (control ?? 'unknown').replaceAll('-', '_').toUpperCase(),
          { cause: error },
        );
      }
    };
    const by = (name) => `[data-cy="${name}"]`;
    const row = `${by('attempt-history-row')}[data-attempt-id="${attemptId}"]`;
    const waitJS = (expression, code) => until(() => read(expression), code);
    const observable = {
      runId: prepared.runId,
      provider: 'AZURE',
      attemptId,
      createdAt: new Date().toISOString(),
      chrome: (await cdp.send('Browser.getVersion')).product,
      results: [],
    };
    const save = async (check, details) => {
      observable.results.push({ check, ...details });
      await privateJson(join(directory, 'functional-browser.json'), observable);
    };
    let downloaded = null;
    cdp.listen((message) => {
      const response = message.params?.response;
      if (
        message.method === 'Network.responseReceived' &&
        message.sessionId === sessionId &&
        response?.url.startsWith(localAiTarget.apiUrl + '/api/v1/feedback/') &&
        response.url.endsWith('/content')
      )
        downloaded = {
          http: response.status,
          cacheControl:
            response.headers['cache-control'] ??
            response.headers['Cache-Control'],
          contentType: response.mimeType,
        };
    });
    await cdp.send(
      'Page.navigate',
      { url: localAiTarget.webUrl + route },
      sessionId,
    );
    await waitJS(
      `!!document.querySelector('${row}')`,
      'LOCAL_AI_ORIGINAL_ATTEMPT_NOT_VISIBLE',
    );
    await button(row + ' ' + by('show-attempt'));
    // Opening the saved attempt fetches its context and capabilities. The
    // outage begins only after that view has finished loading.
    await waitJS(
      `!!document.querySelector('${by('attempt-help')}[data-attempt-id="${attemptId}"] ${by('request-feedback')}')`,
      'LOCAL_AI_ORIGINAL_HELP_NOT_LOADED',
    );
    // First interrupt the backend integration. The durable attempt already exists.
    const history = () =>
      client.product(actorId, `/attempts/${attemptId}/feedback`);
    const before = await history();
    if (before.capabilities.pendingRequest)
      throw new Error('LOCAL_AI_PENDING_HELP');
    const previousFailure = before.items.find(
      (item) =>
        item.status === 'PROVIDER_UNAVAILABLE' &&
        item.kind === 'HINT' &&
        item.hintLevel === 1,
    );
    const previousSuccess = before.items.find(
      (item) =>
        item.status === 'SUPPORTED' &&
        item.kind === 'HINT' &&
        item.hintLevel === 1,
    );
    if (!previousFailure) {
      await restartApi(false);
      await button(by('request-hint'));
    }
    await waitJS(
      `[...document.querySelectorAll('${by('help-history-row')}')].some(r=>r.textContent.includes('Ayuda temporalmente no disponible'))`,
      'LOCAL_AI_DEGRADED_HINT_NOT_VISIBLE',
    );
    const checked = await client.product(actorId, `/attempts/${attemptId}`);
    if (
      checked.code !== original.code ||
      checked.technicalResult.diagnosisCode !==
        original.technicalResult.diagnosisCode
    )
      throw new Error('LOCAL_AI_ATTEMPT_CHANGED');
    await save('degradation', {
      status: 'PROVIDER_UNAVAILABLE',
      codeHash: sha256(original.code),
      diagnosis: original.technicalResult.diagnosisCode,
    });
    await restartApi(true);
    await client.operations('/stages/FUNCTIONAL/start', {});
    if (!previousSuccess) {
      await button(by('request-hint'));
      await waitJS(
        `!!document.querySelector('${by('open-prepared-help')}')`,
        'LOCAL_AI_SUPPORTED_HINT_NOT_READY',
      );
      await button(by('open-prepared-help'));
    } else {
      await button(
        `${by('help-history-row')}[data-feedback-id="${previousSuccess.id}"] ${by('show-help')}`,
      );
    }
    await waitJS(
      `document.querySelector('${by('help-status')}')?.dataset.status==='SUPPORTED'&&!!document.querySelector('${by('help-hint')}')?.innerText`,
      'LOCAL_AI_SUPPORTED_HINT_NOT_VISIBLE',
    );
    const feedbackId = await read(
      `document.querySelector('${by('help-detail')}').dataset.feedbackId`,
    );
    const feedback = await client.product(actorId, `/feedback/${feedbackId}`);
    const doc = materials.find((row) => row.key === 'a1-functions');
    const citation = feedback.help.source_refs[0];
    if (
      !citation ||
      feedback.hintLevel !== 1 ||
      feedback.attemptId !== attemptId
    )
      throw new Error('LOCAL_AI_CITATION_INVALID');
    await button(by('download-help-source'));
    await until(
      () =>
        downloaded?.http === 200 &&
        downloaded.cacheControl?.includes('no-store')
          ? true
          : null,
      'LOCAL_AI_DOWNLOAD_FAILED',
    );
    const localFile = join(runtime, doc.fileName);
    const bytes = await until(async () => {
      try {
        return await readFile(localFile);
      } catch (error) {
        if (['ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code))
          return null;
        throw error;
      }
    }, 'LOCAL_AI_CITATION_DOWNLOAD_MISSING');
    if (sha256(bytes) !== sha256(await readFile(doc.filePath)))
      throw new Error('LOCAL_AI_CITATION_BYTES_MISMATCH');
    const sourceUrl = pathToFileURL(localFile).href;
    const opened = await cdp.send('Target.createTarget', {
      url: 'about:blank',
    });
    const source = await cdp.send('Target.attachToTarget', {
      targetId: opened.targetId,
      flatten: true,
    });
    await cdp.send('Page.enable', {}, source.sessionId);
    await cdp.send('Page.navigate', { url: sourceUrl }, source.sessionId);
    await until(async () => {
      const { frameTree } = await cdp.send(
        'Page.getResourceTree',
        {},
        source.sessionId,
      );
      return (
        frameTree.frame.url === sourceUrl &&
        (frameTree.frame.mimeType === 'application/pdf' ||
          (await evaluate(
            cdp,
            source.sessionId,
            '!!document.querySelector(\'embed[type="application/pdf"]\')',
          )))
      );
    }, 'LOCAL_AI_PDF_NOT_OPENED');
    await cdp.send('Target.closeTarget', { targetId: opened.targetId });
    await cdp.send('Target.activateTarget', { targetId });
    await cdp.send('Page.bringToFront', {}, sessionId);
    await save('recovered-hint-and-original', {
      status: 'SUPPORTED',
      level: feedback.hintLevel,
      feedbackId,
      sourceVersionId: citation.source_version_id,
      document: doc.fileName,
      openedInChrome: true,
      sha256: sha256(bytes),
      http: downloaded.http,
    });
    // Chrome can suspend the exercise tab while the PDF viewer is active.
    // Reopen the route so the editor checks current enrollment and availability.
    await cdp.send(
      'Page.navigate',
      { url: localAiTarget.webUrl + route },
      sessionId,
    );
    await waitJS(
      `!!document.querySelector('${row}') && document.querySelector('${by('student-code')}')?.readOnly===false`,
      'LOCAL_AI_EDITOR_NOT_EDITABLE',
    );
    const corrected = localAiCorrectedCode;
    const savedCorrection = `[...document.querySelectorAll('${by('attempt-history-row')}')].find(r=>r.dataset.attemptId!==${JSON.stringify(attemptId)}&&r.innerText.includes('SUCCESS'))?.dataset.attemptId`;
    let correctedId = await read(savedCorrection);
    if (!correctedId) {
      await button(by('student-code'));
      await waitJS(
        `(() => { const field=document.querySelector('${by('student-code')}'); if(!field || field.readOnly || field.disabled)return false;field.focus();field.select();return document.activeElement===field && field.selectionStart===0 && field.selectionEnd===field.value.length; })()`,
        'LOCAL_AI_EDITOR_NOT_FOCUSED',
      );
      await cdp.send('Input.insertText', { text: corrected }, sessionId);
      await waitJS(
        `document.querySelector('${by('student-code')}')?.value===${JSON.stringify(corrected)}`,
        'LOCAL_AI_EDITOR_NOT_UPDATED',
      );
      await button(by('submit-code'));
      await button(by('confirm-submit'));
      correctedId = await waitJS(
        savedCorrection,
        'LOCAL_AI_CORRECTION_NOT_VISIBLE',
      );
    }
    const success = await client.product(actorId, `/attempts/${correctedId}`);
    const prior = await client.product(actorId, `/attempts/${attemptId}`);
    if (
      success.code !== corrected ||
      success.technicalResult.diagnosisCode !== 'SUCCESS' ||
      prior.code !== original.code ||
      prior.technicalResult.diagnosisCode !==
        original.technicalResult.diagnosisCode
    )
      throw new Error('LOCAL_AI_CORRECTION_NOT_DURABLE');
    await save('corrected-attempt', {
      correctedId,
      diagnosis: 'SUCCESS',
      originalDiagnosis: prior.technicalResult.diagnosisCode,
    });
    const panel = `${by('attempt-help')}[data-attempt-id="${correctedId}"]`;
    if (!(await read(`!!document.querySelector('${panel}')`)))
      await button(
        `${by('attempt-history-row')}[data-attempt-id="${correctedId}"] ${by('show-attempt')}`,
      );
    const existingHistory = await client.product(
      actorId,
      `/attempts/${correctedId}/feedback`,
    );
    if (
      !existingHistory.items.some((item) => item.kind === 'FEEDBACK') &&
      !existingHistory.capabilities.pendingRequest
    )
      await button(panel + ' ' + by('request-feedback'));
    const detail = await until(async () => {
      const history = await client.product(
        actorId,
        `/attempts/${correctedId}/feedback`,
      );
      const row = history.items.find((item) => item.kind === 'FEEDBACK');
      return row && client.product(actorId, `/feedback/${row.id}`);
    }, 'LOCAL_AI_NEW_FEEDBACK_MISSING');
    if (
      detail.attemptId !== correctedId ||
      detail.help.diagnosis_code !== 'SUCCESS' ||
      !['SUPPORTED', 'NO_EVIDENCE'].includes(detail.help.status)
    )
      throw new Error('LOCAL_AI_NEW_FEEDBACK_FAILED');
    await waitJS(
      `!!document.querySelector('${panel} ${by('help-history-row')}[data-feedback-id="${detail.id}"]')`,
      'LOCAL_AI_NEW_FEEDBACK_NOT_VISIBLE',
    );
    await save('corrected-feedback', {
      correctedId,
      feedbackId: detail.id,
      status: detail.help.status,
    });
    return observable;
  } catch (error) {
    if (cdp && applicationSession) {
      const state = await evaluate(
        cdp,
        applicationSession,
        `(() => {
        const field=document.querySelector('[data-cy="student-code"]');
        return {page:document.title,visible:document.visibilityState,hasFocus:document.hasFocus(),
          editor:field ? {readonly:field.readOnly,disabled:field.disabled,focused:document.activeElement===field,length:field.value.length} : null,
          controls:[...document.querySelectorAll('button[data-cy]')].map(e=>({id:e.dataset.cy,disabled:e.disabled})).slice(0,70)};
      })()`,
      ).catch(() => null);
      await privateJson(
        join(directory, 'functional-browser-interruption.json'),
        {
          at: new Date().toISOString(),
          reason: /^[A-Z0-9_]+$/.test(error.message)
            ? error.message
            : (error.code ?? 'BROWSER_ERROR'),
          state,
        },
      ).catch(() => {});
    }
    throw error;
  } finally {
    try {
      await cdp?.send('Browser.close');
    } finally {
      cdp?.socket.close();
      if (browser.exitCode === null) browser.kill();
    }
  }
}
