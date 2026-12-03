import type { Role } from '@alunza/contracts';

export type RoleTourStep = {
  target:
    | 'organization'
    | 'enroll'
    | 'classes'
    | 'courses'
    | 'concepts'
    | 'exercises'
    | 'governance';
  title: string;
  description: string;
  practice?: {
    question: string;
    answers: readonly { label: string; feedback: string; correct: boolean }[];
  };
};

export const roleTourSteps: Record<Role, readonly RoleTourStep[]> = {
  STUDENT: [
    {
      target: 'organization',
      title: 'Elige tu organización',
      description:
        'El selector muestra tu institución y el rol Estudiante. En «Mis clases» verás los grupos a los que perteneces en esa institución.',
    },
    {
      target: 'enroll',
      title: 'Incorpórate a una clase',
      description:
        'Si aún no ves tu clase, pide el código a tu profesor. Después del recorrido podrás introducirlo aquí y revisar el nombre de la clase antes de confirmar.',
    },
    {
      target: 'classes',
      title: 'Encuentra tu primer ejercicio',
      description:
        'Cuando termines el recorrido, «Abrir clase» te llevará a las actividades publicadas. Dentro de cada actividad, «Abrir ejercicio» muestra el enunciado y las pruebas visibles.',
    },
    {
      target: 'classes',
      title: 'Prueba y guarda tu solución',
      description:
        'Cuando abras un ejercicio, encontrarás el editor de JavaScript y dos acciones para trabajar con tu código.',
      practice: {
        question:
          'Quieres probar un cambio con los ejemplos visibles antes de registrar un intento. ¿Qué opción elegirías?',
        answers: [
          {
            label: 'Ejecutar',
            feedback:
              'Así puedes ver qué pruebas visibles pasan y seguir editando el borrador.',
            correct: true,
          },
          {
            label: 'Enviar intento',
            feedback:
              'Al confirmar el envío, guardas esa versión y se evalúa con todas las pruebas. Para probar el borrador, usa «Ejecutar».',
            correct: false,
          },
        ],
      },
    },
    {
      target: 'classes',
      title: 'Revisa lo que aprendiste',
      description:
        'En cada intento guardado podrás consultar el resultado o pedir una explicación. Dentro de tu clase, «Ver mi progreso por actividad y concepto» muestra los ejercicios requeridos que completaste.',
    },
  ],
  TEACHER: [
    {
      target: 'organization',
      title: 'Elige tu organización',
      description:
        'El selector muestra tu institución y el rol Profesor. Las clases y el banco de ejercicios de esta pantalla pertenecen a esa institución.',
    },
    {
      target: 'classes',
      title: 'Prepara tu clase',
      description:
        'Aquí aparecen tus grupos. Después del recorrido podrás crear una clase en un curso habilitado o abrir una existente y generar un código de incorporación.',
    },
    {
      target: 'exercises',
      title: 'Prepara los ejercicios',
      description:
        'En el banco puedes consultar ejercicios y crear los tuyos. Cada ejercicio reúne un enunciado, una plantilla JavaScript y las pruebas que evaluarán la solución.',
    },
    {
      target: 'classes',
      title: 'Prepara una actividad',
      description:
        'Cuando abras tu clase, «Crear actividad» te permitirá agrupar ejercicios, ordenarlos y marcar al menos uno como requerido.',
      practice: {
        question:
          'La actividad ya tiene instrucciones y ejercicios. ¿Qué acción permite que tus estudiantes la vean?',
        answers: [
          {
            label: 'Guardar borrador',
            feedback:
              'El borrador queda disponible para que lo sigas editando. Para compartirlo con la clase, falta publicar la actividad.',
            correct: false,
          },
          {
            label: 'Publicar actividad',
            feedback:
              'Al confirmar la publicación, la actividad aparece en la clase. Sus fechas determinan cuándo se pueden enviar soluciones.',
            correct: true,
          },
        ],
      },
    },
    {
      target: 'classes',
      title: 'Acompaña a tus estudiantes',
      description:
        'Desde tu clase podrás abrir «Ver tablero de clase». Allí encontrarás el avance por estudiante, los intentos y la evidencia de cada señal.',
    },
  ],
  ADMIN: [
    {
      target: 'organization',
      title: 'Elige tu organización',
      description:
        'El selector muestra tu institución y el rol Administrador. Los cursos, las clases y los conceptos de esta pantalla pertenecen a esa institución.',
    },
    {
      target: 'courses',
      title: 'Habilita un curso',
      description:
        'Cada curso tiene un código, un nombre y un período académico. «Habilitaciones docentes» permite elegir qué profesores pueden crear clases para ese curso.',
    },
    {
      target: 'classes',
      title: 'Asigna un profesor a la clase',
      description:
        'Al crear una clase se eligen el curso y el profesor responsable. Si luego cambia la persona a cargo, encontrarás «Reasignar profesor» dentro de la clase.',
    },
    {
      target: 'concepts',
      title: 'Organiza los conceptos',
      description:
        'Los profesores asocian estos temas a sus ejercicios. Al crear un concepto puedes elegir otro como padre para agrupar temas relacionados.',
    },
    {
      target: 'governance',
      title: 'Gestiona usuarios y consulta la auditoría',
      description:
        'Después del recorrido, «Gestionar organización» te llevará a las fichas institucionales. Cada ficha reúne accesos, banco de ejercicios, reglas de señales y auditoría.',
      practice: {
        question:
          'Necesitas comprobar quién cambió un permiso ayer. ¿Dónde buscarías ese cambio?',
        answers: [
          {
            label: 'Usuarios y roles',
            feedback:
              'Aquí se gestionan las invitaciones y los permisos vigentes. El historial de cambios está en «Auditoría».',
            correct: false,
          },
          {
            label: 'Auditoría',
            feedback:
              'En «Auditoría» puedes filtrar por fecha y acción para localizar el cambio y ver quién lo realizó.',
            correct: true,
          },
        ],
      },
    },
  ],
};
