import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { classes } from '../fixtures/demo/academic.mjs';
import { localCalibrationHoldout } from '../fixtures/ai/local-calibration-holdout.mjs';
import { materials } from '../fixtures/demo/materials.mjs';
import { sha256 } from './evaluation-client.mjs';
import { assertRuntimeTarget, localAiTarget } from './local-target.mjs';

export const localAiCorrectedCode = 'module.exports.solve = n => n * 2;';

// Labels are fixed before measuring. Validation uses different statements,
// attempts and relevant source files from the calibration set.
export const localAiExamples = [
  {
    name: 'retorno-doble',
    split: 'calibration',
    group: 'retorno',
    classIndex: 0,
    source: 'a1-functions',
    statement:
      'Calcula el doble del argumento n. La función debe entregar el resultado al llamador; mostrarlo con console.log no reemplaza el valor de retorno.',
    code: 'module.exports.solve = n => { console.log(n * 2); };',
    diagnosis: 'RUNTIME_ERROR',
    expected: [4, 6],
  },
  {
    name: 'umbral-incluido',
    split: 'calibration',
    group: 'condicional',
    classIndex: 0,
    source: 'a1-conditions',
    statement:
      'Una condición debe aceptar el número cuando sea mayor o igual a tres. Revisa el caso inmediatamente anterior, el propio límite y el posterior.',
    code: 'module.exports.solve = n => n > 3;',
    diagnosis: 'FAILED_TEST',
    expected: [false, true],
  },
  {
    name: 'cuenta-elementos',
    split: 'calibration',
    group: 'recorridos',
    classIndex: 1,
    source: 'a2-loops',
    statement:
      'Cuenta los índices de un arreglo de longitud n. Inicia un acumulador en cero y detén el recorrido antes de alcanzar la longitud.',
    code: 'module.exports.solve = n => { let c=0; for(let i=0;i<=n;i++) c++; return c; };',
    diagnosis: 'FAILED_TEST',
    expected: [2, 3],
  },
  {
    name: 'temperatura',
    split: 'calibration',
    group: 'temperatura',
    classIndex: 1,
    source: null,
    statement:
      'Convierte una temperatura expresada en grados Celsius a Fahrenheit aplicando la fórmula termométrica de conversión.',
    code: 'module.exports.solve = c => c * 1.8;',
    diagnosis: 'FAILED_TEST',
    expected: [35.6, 37.4],
  },
  {
    name: 'divisor',
    split: 'calibration',
    group: 'divisibilidad',
    classIndex: 0,
    source: null,
    statement:
      'Calcula el máximo común divisor de n y 15 con el algoritmo de Euclides y el resto de la división.',
    code: 'module.exports.solve = n => n * 15;',
    diagnosis: 'FAILED_TEST',
    expected: [1, 3],
  },
  {
    name: 'literal-incompleto',
    split: 'calibration',
    group: 'cadena',
    classIndex: 0,
    source: null,
    statement:
      'El intérprete no consigue leer una cadena delimitada por comillas. Identifica dónde comienza el literal de texto y corrige la delimitación que causa el error de sintaxis.',
    code: "module.exports.solve = n => 'cadena;",
    diagnosis: 'SYNTAX_ERROR',
    expected: ['cadena', 'cadena'],
  },
  {
    name: 'parametro-prestamo',
    split: 'validation',
    group: 'parametros',
    classIndex: 2,
    source: 'b1-functions',
    statement:
      'El llamador pasa como argumento una cantidad de libros y espera recuperar esa cantidad como valor de retorno. Revisa qué valor recibe después de la llamada si la función se limita a imprimir el parámetro en la consola.',
    code: 'module.exports.solve = libros => { console.log(libros); };',
    diagnosis: 'RUNTIME_ERROR',
    expected: [2, 3],
  },
  {
    name: 'objeto-mal-cerrado',
    split: 'validation',
    group: 'sintaxis',
    classIndex: 2,
    source: 'b1-debugging',
    statement:
      'Construye un objeto con una propiedad llamada valor. El intérprete rechaza la expresión antes de ejecutar la función. Localiza el delimitador de cierre que provoca el error de sintaxis al escribir el objeto.',
    code: 'module.exports.solve = v => ({ valor: v ]);',
    diagnosis: 'SYNTAX_ERROR',
    expected: [{ valor: 2 }, { valor: 3 }],
  },
  {
    name: 'interes-compuesto',
    split: 'validation',
    group: 'digitos-control',
    classIndex: 2,
    source: null,
    statement:
      'Calcula el capital futuro de una unidad monetaria tras n períodos a una tasa compuesta del cien por ciento. Expresa la capitalización mediante una potencia.',
    code: 'module.exports.solve = periodos => 1 + periodos;',
    diagnosis: 'FAILED_TEST',
    expected: [4, 8],
  },
];

export async function cleanLocalAiAttempts(state, plan, previousRun) {
  assertRuntimeTarget(state, localAiTarget);
  const db = new pg.Client({
    connectionString: state.migrationUrl,
    statement_timeout: 5000,
  });
  await db.connect();
  try {
    const previous = await db.query(
      `
      SELECT id FROM app_private.evaluation_runs
      WHERE id=$1 AND state IN ('STOPPED','COMPLETED') AND provider='AZURE'
        AND manifest->>'environmentHash'=$2
    `,
      [previousRun, sha256(JSON.stringify(plan.destination))],
    );
    if (previous.rowCount !== 1)
      throw new Error('LOCAL_AI_REUSE_GRANT_NOT_CLOSED');
    const result = await db.query(
      `
      SELECT b.id AS "previousBindingId", b.actor_id AS "actorId", b.organization_id AS "organizationId",
        b.class_id AS "classId", b.activity_id AS "activityId", b.attempt_id AS "attemptId",
        b.content_hash AS "codeHash", a.technical_result->>'diagnosisCode' AS "diagnosis",
        e.statement, s.title
      FROM app_private.evaluation_bindings b
      JOIN app.attempts a ON a.id=b.attempt_id AND a.code_hash=b.content_hash
      JOIN app.exercise_versions e ON e.id=a.exercise_version_id
      JOIN app.activities s ON s.id=b.activity_id
      WHERE b.run_id=$1 AND b.stage='EVALUATION' AND b.kind='HELP' AND b.max_operations=4
        AND a.technical_result->>'infrastructureStatus'='OK'
        AND NOT EXISTS (SELECT 1 FROM app.feedback_requests h WHERE h.attempt_id=a.id)
      ORDER BY a.admitted_at,b.id
    `,
      [previousRun],
    );
    return result.rows;
  } finally {
    await db.end();
  }
}

export async function prepareLocalAiCases({
  prepared,
  students,
  client,
  activity,
  attempt,
  runId,
  latency,
  calibrationProtocol,
  profiles = ['serial', 'concurrent'],
  cleanAttempts = [],
}) {
  const existing = new Map();
  for (const classroom of classes) {
    const sources = await client.product(
      classroom.teacherId,
      `/classes/${classroom.id}/sources`,
    );
    const approved = materials.filter((doc) => doc.classId === classroom.id);
    for (const source of sources.filter((item) => item.state === 'ACTIVE')) {
      const doc = approved.find((item) => item.title === source.title);
      if (
        !doc ||
        existing.has(doc.key) ||
        source.activityId !== null ||
        source.activeVersion?.sha256 !== sha256(await readFile(doc.filePath)) ||
        source.availability !== 'READY' ||
        source.permissions.replace !== true
      )
        throw new Error('LOCAL_AI_EXISTING_CORPUS_MISMATCH');
      existing.set(doc.key, source);
    }
  }
  for (const doc of materials) {
    if (prepared.materials.some((entry) => entry.name === doc.key)) continue;
    const classroom = classes.find((entry) => entry.id === doc.classId);
    prepared.materials.push({
      name: doc.key,
      demoMaterialKey: doc.key,
      fileName: doc.fileName,
      ...(existing.has(doc.key)
        ? {
            replaceSource: {
              id: existing.get(doc.key).id,
              revision: existing.get(doc.key).revision,
            },
          }
        : {}),
      binding: {
        id: randomUUID(),
        actorId: classroom.teacherId,
        organizationId: classroom.organizationId,
        classId: classroom.id,
        activityId: null,
        sha256: sha256(await readFile(doc.filePath)),
        format: doc.format,
        operation: existing.has(doc.key) ? 'REPLACE' : 'UPLOAD',
        maxOperations: 1,
      },
    });
  }
  const examples = calibrationProtocol
    ? [
        ...localAiExamples.filter((test) => test.split === 'calibration'),
        ...localCalibrationHoldout,
      ]
    : localAiExamples;
  for (const example of examples) {
    const classroom = classes[example.classIndex];
    const scope = await activity(
      `${example.name}-${runId.slice(0, 8)}`,
      classroom,
      example.statement,
      example.expected,
    );
    const student = students.find(
      (actor) => actor.id === classroom.studentIds[0],
    );
    const doc = prepared.materials.find(
      (entry) => entry.name === example.source,
    );
    const count =
      calibrationProtocol && example.split === 'calibration' ? 5 : 1;
    for (let index = 1; index <= count; index++) {
      const name = count === 1 ? example.name : `${example.name}-r${index}`;
      await attempt(name, student, classroom, scope, {
        code: example.code,
        expectedDiagnosis: example.diagnosis,
        stage: 'CALIBRATION',
        profile: example.split,
        helps: 1,
        calibration: {
          caseId: name,
          ...(count === 5 && {
            repetition: { exampleId: example.name, index },
          }),
          groupId: example.group,
          split: example.split,
          expected: doc ? 'SUPPORTED' : 'NO_EVIDENCE',
          relevantBindingIds: doc ? [doc.binding.id] : [],
        },
      });
    }
  }
  const base = localAiExamples[0],
    classroom = classes[base.classIndex];
  const student = students.find(
    (actor) => actor.id === classroom.studentIds[0],
  );
  const scope = await activity(
    `ayuda-local-${runId.slice(0, 8)}`,
    classroom,
    base.statement,
    base.expected,
  );
  await attempt('functional', student, classroom, scope, {
    code: base.code,
    expectedDiagnosis: base.diagnosis,
    stage: 'FUNCTIONAL',
    profile: 'functional',
    helps: 1,
  });
  if (!latency) return;
  const scopes = new Map();
  for (const example of [
    base,
    localAiExamples.find((item) => item.name === 'parametro-prestamo'),
  ]) {
    const classroom = classes[example.classIndex];
    scopes.set(
      example.name,
      await activity(
        `latencia-local-${example.classIndex}-${runId.slice(0, 8)}`,
        classroom,
        example.statement,
        example.expected,
      ),
    );
  }
  const cohort = students.filter((actor) =>
    [classes[0], classes[2]].some((group) =>
      group.studentIds.includes(actor.id),
    ),
  );
  const assigned = new Set(
    prepared.cases.map((entry) => entry.binding.attemptId),
  );
  for (const profile of profiles) {
    for (let index = 0; index < 25; index++) {
      const name = `${profile}-${index}`;
      if (prepared.cases.some((entry) => entry.name === name)) continue;
      const actor = cohort[index % cohort.length];
      const example = classes[0].studentIds.includes(actor.id)
        ? base
        : localAiExamples.find((entry) => entry.name === 'parametro-prestamo');
      const classroom = classes[example.classIndex];
      const old = cleanAttempts.find(
        (item) =>
          !assigned.has(item.attemptId) &&
          item.actorId === actor.id &&
          item.organizationId === classroom.organizationId &&
          item.classId === classroom.id &&
          item.title ===
            `Evaluación latencia-local-${example.classIndex}-${prepared.reuseCleanFrom?.slice(0, 8)}` &&
          item.statement === example.statement &&
          item.diagnosis === example.diagnosis &&
          item.codeHash === sha256(example.code),
      );
      if (old) {
        assigned.add(old.attemptId);
        prepared.cases.push({
          name,
          profile,
          expectedDiagnosis: example.diagnosis,
          previousBindingId: old.previousBindingId,
          binding: {
            id: randomUUID(),
            stage: 'EVALUATION',
            actorId: actor.id,
            organizationId: classroom.organizationId,
            classId: classroom.id,
            activityId: old.activityId,
            attemptId: old.attemptId,
            codeHash: old.codeHash,
            maxOperations: 4,
          },
        });
        continue;
      }
      await attempt(name, actor, classroom, scopes.get(example.name), {
        code: example.code,
        expectedDiagnosis: example.diagnosis,
        stage: 'EVALUATION',
        profile,
      });
    }
  }
}
