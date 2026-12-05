import { exercises } from './academic.mjs';

export const historyKey = 'demo.classroom-history.v1';
export const historyActivity = {
  title: 'Seguimiento docente · semana de inactividad grabada',
  instructions:
    'Lee el progreso y los diagnósticos de A1 y la semana de inactividad grabada de A2. Los intentos identificados como grabación muestran un límite de tiempo y una incidencia operativa ficticios.',
  type: 'FORMATIVE',
  opensAt: null,
  closesAt: null,
  exercises: exercises.slice(0, 2).map(({ versionId }, position) => ({
    exerciseVersionId: versionId,
    position,
    required: true,
  })),
};

export const historyCases = [
  {
    key: 'success',
    position: 0,
    diagnosis: 'SUCCESS',
    code: exercises[0].referenceSolution,
  },
  {
    key: 'syntax',
    position: 1,
    diagnosis: 'SYNTAX_ERROR',
    code: 'module.exports.solve = function(n) { return n + ; };',
  },
  {
    key: 'runtime',
    position: 1,
    diagnosis: 'RUNTIME_ERROR',
    code: 'module.exports.solve = function(n) { return duplicado(n); };',
  },
  {
    key: 'timeout',
    position: 1,
    diagnosis: 'TIMEOUT',
    code: '// Grabación ficticia de un límite de tiempo.\nmodule.exports.solve = function(n) { return n; };',
  },
  {
    key: 'unknown',
    position: 1,
    diagnosis: 'UNKNOWN',
    code: '// Grabación ficticia de una incidencia del ejecutor.\nmodule.exports.solve = function(n) { return n; };',
  },
  ...[1, 2, 3].map((n) => ({
    key: `failed-${n}`,
    position: 1,
    diagnosis: 'FAILED_TEST',
    code: exercises[1].incorrectSolution,
  })),
].map((example) => ({
  ...example,
  key: 'grabada.' + example.key,
  code:
    '// Historial ficticio grabado · ' +
    example.diagnosis +
    '\n' +
    example.code,
}));
