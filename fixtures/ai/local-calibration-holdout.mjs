// The whole visible B1 corpus is held out, including for the negative case.
export const localCalibrationHoldout = [
  {
    name: 'cupos-por-llamada',
    split: 'validation',
    group: 'argumento-variable',
    classIndex: 2,
    source: 'b1-functions',
    statement:
      'Una función recibe el número de cupos de una sala como argumento y debe devolver esa cantidad al llamador. La implementación entrega tres en cada llamada, incluso cuando se piden dos cupos. Identifica el papel del parámetro y el resultado que debe recibir el llamador.',
    code: 'module.exports.solve = cupos => 3;',
    diagnosis: 'FAILED_TEST',
    expected: [2, 3],
  },
  {
    name: 'lista-interrumpida',
    split: 'validation',
    group: 'analisis-del-delimitador',
    classIndex: 2,
    source: 'b1-debugging',
    statement:
      'Construye una lista con dos copias del argumento. El intérprete anuncia un error de sintaxis antes de evaluar la entrada. Localiza el corchete de cierre que falta en el literal de arreglo.',
    code: 'module.exports.solve = n => [n, n;',
    diagnosis: 'SYNTAX_ERROR',
    expected: [
      [2, 2],
      [3, 3],
    ],
  },
  {
    name: 'permutaciones-de-asientos',
    split: 'validation',
    group: 'analisis-combinatorio',
    classIndex: 2,
    source: null,
    statement:
      'Calcula cuántas maneras hay de sentar a un grupo de personas en una fila de asientos numerados, usando el factorial del número de personas.',
    code: 'module.exports.solve = personas => 2 ** personas;',
    diagnosis: 'FAILED_TEST',
    expected: [2, 6],
  },
];
