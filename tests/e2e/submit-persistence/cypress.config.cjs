/* eslint @typescript-eslint/no-require-imports: "off" */
const { defineConfig } = require('cypress');
const { appendFile, readFile, realpath } = require('node:fs/promises');
const { basename, dirname, join, resolve } = require('node:path');

module.exports = defineConfig({
  video: false,
  screenshotOnRunFailure: false,
  trashAssetsBeforeRuns: false,
  defaultCommandTimeout: 20000,
  taskTimeout: 65000,
  retries: 0,
  e2e: {
    baseUrl: 'http://127.0.0.1:3350',
    specPattern:
      process.env.ALUNZA_SUBMIT_SUITE === 'admission'
        ? [
            'tests/e2e/submit-persistence/closure.cy.ts',
            'tests/e2e/submit-persistence/invalid-input.cy.ts',
          ]
        : 'tests/e2e/submit-persistence/flow.cy.ts',
    supportFile: false,
    async setupNodeEvents(on, config) {
      const { context, readState, root } =
        await import('../../../scripts/local.mjs');
      const { submitVerificationWorkspaceDirectory } =
        await import('../../../scripts/local-target.mjs');
      const { createSubmitPersistenceHarness, publicSubmitFacts } =
        await import('../submit-persistence-fixture.mjs');
      const { classes, activities, additionalStudents } =
        await import('../../../fixtures/demo/academic.mjs');
      const ctx = context(
        join(root, submitVerificationWorkspaceDirectory),
        'submit-verification',
      );
      const counterPath = process.env.ALUNZA_SUBMIT_COUNTER_PATH;
      const scratch = dirname(counterPath);
      if (
        config.baseUrl !== ctx.webUrl ||
        basename(counterPath) !== 'provider-calls' ||
        dirname(await realpath(scratch)) !== resolve(ctx.projectDir) ||
        !/^run-[\w-]+$/.test(basename(scratch))
      )
        throw new Error('Destino Cypress SUBMIT inválido.');
      const state = await readState(ctx);
      const record = (observation) =>
        appendFile(
          join(scratch, 'observations.jsonl'),
          JSON.stringify(observation) + '\n',
          { mode: 0o600 },
        );
      config.env.fixturePassword = state.fixturePassword;
      config.env.apiBaseUrl = ctx.apiUrl;
      config.env.authUrl = ctx.authUrl;
      if (process.env.ALUNZA_SUBMIT_SUITE === 'admission') {
        const { createSubmitAdmissionHarness } =
          await import('../submit-admission-fixture.mjs');
        const admission = await createSubmitAdmissionHarness(
          state,
          counterPath,
        );
        config.env.publishableKey = state.publishableKey;
        on('task', {
          ...admission.tasks,
          'admission:facts': async (stage) => {
            if (
              !['confirmed', 'replayed', 'rejected', 'before-close'].includes(
                stage,
              )
            )
              throw new Error('Etapa de admisión desconocida.');
            const facts = await admission.tasks['admission:facts']();
            await record({ stage, ...facts });
            return facts;
          },
        });
        on('after:run', () => admission.close());
        return config;
      }
      const { users } = JSON.parse(
        await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
      );
      const harness = await createSubmitPersistenceHarness(state, counterPath);
      const student = additionalStudents[0];
      const classroom = classes[0];
      const activity = activities[0];
      const assignment = activity.exercises[0];
      on('task', {
        ...harness.tasks,
        'submit:activity': () => ({
          organizationId: classroom.organizationId,
          classId: classroom.id,
          activityId: activity.id,
          assignmentId: assignment.id,
          exerciseVersionId: assignment.exerciseVersionId,
          studentId: student.id,
          studentEmail: student.email,
          teacherEmail: users.find((user) => user.id === classroom.teacherId)
            .email,
        }),
        'submit:facts': async ({
          stage,
          progressAttempts,
          progressCompletions,
        }) => {
          if (
            ![
              'commit-failed',
              'help-denied',
              'submit-recovered',
              'confirmed-help',
            ].includes(stage) ||
            ![progressAttempts, progressCompletions].every(
              (value) => Number.isSafeInteger(value) && value >= 0,
            )
          )
            throw new Error('Etapa de observación desconocida.');
          const facts = await harness.tasks['submit:facts']();
          await record({
            stage,
            ...publicSubmitFacts(facts),
            progressAttempts,
            progressCompletions,
          });
          return { ...facts, progressAttempts, progressCompletions };
        },
      });
      on('after:run', () => harness.close());
      return config;
    },
  },
});
