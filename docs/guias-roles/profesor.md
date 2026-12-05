# Guía del profesor

Para la defensa, abre [Alunza en el Lenovo](http://127.0.0.1:3300/acceso) en el perfil de navegador del profesor y entra en **Programación I · A1**. Publica una actividad con un título que la estudiante pueda reconocer. Su propia sesión le permitirá abrirla mientras conservas el tablero docente.

## Preparar la clase

Después de iniciar sesión, pulsa **Iniciar tutorial** en **Inicio** o en **Clases y contenido**. En seis pasos practicarás cuándo publicar una actividad y cómo vincularle un PDF. El último paso te lleva del avance por estudiante a la evidencia de inactividad, estancamiento o error repetido. Puedes salir y repetirlo en cualquier momento.

1. Inicia sesión, entra en **Clases y contenido** y comprueba la **Organización de trabajo**.
2. En **Clases**, selecciona **Abrir clase**. Para crear una, usa **Crear clase**, elige un curso habilitado por tu administrador e indica el código y el nombre de la clase.
3. Para incorporar estudiantes, abre la clase y busca **Código de incorporación**. Elige su vigencia (de 1 a 168 horas), pulsa **Generar código** y copia el valor que se muestra una sola vez. Comparte ese valor con tus estudiantes.

## Preparar ejercicios y publicar una actividad

1. Vuelve a **Clases y contenido** y abre el **Banco de ejercicios**. Usa **Consultar ejercicio** para revisar uno existente o **Crear ejercicio** para definirlo. Indica el enunciado, la plantilla JavaScript, la dificultad y al menos un concepto activo.
2. En **Pruebas deterministas**, configura entre una y ocho pruebas, con al menos una visible. Escribe los argumentos como lista JSON y el resultado esperado como valor JSON. Por ejemplo, en **Sumar dos números** los argumentos visibles `[2, 3]` deben producir `5`. Termina con **Guardar ejercicio**. Si necesitas corregir uno propio, abre **Crear nueva versión**. Las actividades ya publicadas conservan la versión que fijaste.
3. En tu clase, usa **Crear actividad**. Indica el título, las instrucciones y, si corresponde, las fechas de disponibilidad. En **Ejercicios y orden**, selecciona **Agregar ejercicio**, ajusta la posición y marca al menos uno como **Requerido**. Pulsa **Guardar borrador**.
4. Para que la clase vea el trabajo, entra en **Abrir actividad**, revisa los ejercicios y confirma **Publicar actividad**. Al finalizar el período de trabajo puedes usar **Cerrar actividad**. El cierre es irreversible. Los estudiantes conservan el historial y el borrador en lectura. Un envío admitido antes del cierre aún puede aparecer como intento confirmado.

## Incorporar un apunte a la ayuda

En **Materiales**, selecciona **Cargar material**. Desde la clase, elige **Toda la clase** o una actividad en **Disponible para**. Si cargas el archivo desde una actividad, solo estará disponible para ella. Usa PDF con texto, TXT o Markdown de hasta 10 MB y un título que los estudiantes puedan reconocer al abrir una cita.

En la demo local con Azure, abre **Cargar material** desde la actividad o selecciónala en **Disponible para** desde la clase. Para usar un apunte en el tutor, selecciona un PDF con texto y marca la casilla que confirma que el contenido es ficticio y autoriza enviarlo a Azure OpenAI. Si cambias la actividad o reemplazas el PDF, vuelve a marcar la casilla para el nuevo destino o versión.

Pulsa **Actualizar materiales** para consultar el estado. **En espera** y **Procesando** indican que la indexación sigue en curso. **Disponible** indica que el material ya puede sustentar una ayuda. Ante un trabajo **Fallido**, usa **Reintentar procesamiento** si la acción está disponible. **Subir nueva versión** permite reemplazar el archivo y conserva la versión en uso hasta que se procese la nueva.

## Revisar el trabajo de un estudiante

Pide a la estudiante que te indique el número del intento y el título de la actividad. Tras su corrección, abre el intento fallido y el correcto. Si la actividad tiene un único ejercicio requerido y ya lo resolvió, el progreso debe mostrar 1/1. Para valorar una pista, abre el fragmento citado, comprueba si explica el error y anota qué cambio haría la indicación más comprensible. El [guion de defensa](../guides/demo-canonica-local.md) identifica las ayudas de prueba y los ejemplos históricos.

Desde tu clase, abre **Ver tablero de clase**. En **Filtros del tablero**, el inicio del período acota los intentos y las pistas observados. El progreso acumula los logros hasta la fecha de corte. En **Avance por estudiante**, selecciona **Ver detalle del estudiante** y luego **Ver intento**. Si recibió ayuda, **Ver ayuda entregada** permite consultar la explicación y sus fuentes disponibles.

En **Señales de la clase**, abre **Ver evidencia de la señal** para conocer la regla aplicada, su fecha y los hechos que la sustentan. **Inactividad** indica un período observable sin actividad registrada. **Error repetido** identifica el mismo diagnóstico técnico en envíos consecutivos comparables. **Estancamiento** indica que en esos intentos no aumentó el número de pruebas visibles superadas. Usa el detalle para decidir si conviene conversar con el estudiante.

Tras revisar la evidencia, pulsa **Marcar revisada** y **Confirmar revisión**. Quedan registrados el responsable y la fecha. La evidencia permanece disponible y la marca registra tu revisión. Si aparece un resultado incierto, usa **Comprobar revisión** antes de repetirla.

Para practicar con cuentas ficticias, consulta la [guía de la demo local](../guides/desarrollo-local.md). Para preparar materiales y evaluar su pertinencia, consulta la [guía de revisión docente del corpus](../guides/revision-docente-corpus.md).
