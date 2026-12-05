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
        'En «Abrir clase» encontrarás las actividades publicadas. «Abrir ejercicio» muestra el enunciado y las pruebas visibles. Si la actividad ya cerró, puedes consultar tus intentos anteriores.',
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
      title: 'Pide una pista y abre su fuente',
      description:
        'En un intento guardado, pulsa «Pedir pista 1 de 3». La primera te invita a predecir, la segunda examina tu código y la tercera propone una prueba. Abre la pista preparada y consulta la fuente citada. «Modo de prueba» identifica las respuestas de ejemplo.',
      practice: {
        question:
          'El tutor está revisando tu primera pista. Si rechaza la respuesta que preparó, ¿qué debes hacer?',
        answers: [
          {
            label: 'Esperar en el mismo intento',
            feedback:
              'El tutor vuelve a intentarlo una vez. Conservas el nivel y puedes abrir la pista cuando esté lista.',
            correct: true,
          },
          {
            label: 'Volver a pedir la pista',
            feedback:
              'Basta con la solicitud que ya hiciste. El siguiente nivel se habilita al abrir una pista aceptada.',
            correct: false,
          },
        ],
      },
    },
    {
      target: 'classes',
      title: 'Revisa lo que aprendiste',
      description:
        'Puedes pedir una explicación del diagnóstico y releer las pistas en «Historial de ayudas». En «Ver mi progreso por actividad y concepto», 1 de 2 significa que completaste uno de los dos ejercicios requeridos.',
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
      title: 'Vincula un PDF a la actividad',
      description:
        'En Materiales, elige la actividad y un PDF con texto. En la demo con Azure, confirma que contiene datos ficticios y autoriza su uso por el tutor. Espera a que figure «Disponible» para que el tutor pueda recuperar y citar el material.',
      practice: {
        question:
          'Quieres que solo quienes trabajan en esta actividad usen la ficha. ¿Qué destino elegirías al subirla?',
        answers: [
          {
            label: 'Esta actividad',
            feedback:
              'Así el tutor puede recuperar la ficha para los intentos de esa actividad.',
            correct: true,
          },
          {
            label: 'Toda la clase',
            feedback:
              'Ese destino comparte el material con la clase. Selecciona la actividad concreta para limitar su alcance.',
            correct: false,
          },
        ],
      },
    },
    {
      target: 'classes',
      title: 'Acompaña a tus estudiantes',
      description:
        'En «Ver tablero de clase», abre el avance de un estudiante y consulta sus intentos. En las señales de inactividad, estancamiento o error repetido, revisa qué ocurrió y durante qué período antes de decidir cómo acompañarlo.',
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
        'En «Habilitaciones docentes» puedes elegir quién puede crear clases para el curso. Para retirar una habilitación anterior, recorre la lista hasta encontrar al profesor.',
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
        'Los profesores asocian estos temas a sus ejercicios. Al crear o editar un concepto, puedes elegir como padre otro concepto activo de la organización, incluso si aparece en otra página del listado.',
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
