# Manual de administración institucional

Abre [Alunza en el Lenovo](http://127.0.0.1:3300/acceso) desde el perfil de navegador destinado a administración. Para la demo, usa la cuenta ficticia de la organización A. Comprueba la **Organización de trabajo** antes de gestionar usuarios o exportar auditoría.

En **Inicio**, selecciona la **Organización** si perteneces a varias y comprueba **Tu rol**. **Gestionar organización** abre la ficha institucional, los usuarios, el banco, las reglas y la auditoría. **Abrir clases y contenido** lleva a los cursos, clases, conceptos y materiales de la organización seleccionada.

## Organizaciones, usuarios y roles

Después de iniciar sesión, pulsa **Iniciar tutorial** en **Inicio** o en **Clases y contenido**. En cinco pasos verás dónde revisar habilitaciones docentes, asignar la clase y elegir un concepto padre aunque aparezca en otra página. Al final practicarás cómo localizar un cambio de permisos en la auditoría. Puedes salir y repetirlo en cualquier momento.

- En **Gestionar organización**, elige la institución y pulsa **Editar** para cambiar su nombre o código. **Crear organización** aparece cuando tienes una autorización de creación. Al usarla, pasas a ser la primera persona administradora de la nueva institución.
- Para incorporar a alguien, abre **Usuarios y roles → Invitar usuario**, indica su correo, elige el rol y pulsa **Enviar invitación**. El destinatario activa el acceso al aceptar el enlace. Desde la lista de invitaciones puedes **Reenviar** o **Revocar** una invitación pendiente.
- Para cambiar un acceso existente, busca por nombre o correo, elige **Cambiar acceso**, revisa el rol y el estado y pulsa **Guardar cambios**. El cambio se aplica a esa organización. Antes de deshabilitar a quien administra o cambiar su rol, comprueba que quede al menos otra persona administradora activa.
- Para archivar la institución, elige **Archivar**, introduce el motivo y pulsa **Confirmar archivo**. Resuelve primero los accesos activos de otras personas, invitaciones pendientes y demás dependencias que indique Alunza. Tras el archivo se conservan las referencias y la consulta institucional en modo de lectura.

## Cursos, clases y conceptos

1. Desde **Inicio → Abrir clases y contenido**, ve a **Cursos → Crear curso**. Completa código, nombre, período académico y fechas aplicables. **Habilitaciones docentes** permite habilitar a un profesor activo para que cree sus propias clases dentro de ese curso.
2. En **Clases → Crear clase**, selecciona el curso y el profesor de la organización, y completa los datos de la clase. Para cambiar a la persona responsable de una clase existente, usa **Abrir clase → Reasignar profesor**.
3. En **Conceptos → Crear concepto**, escribe el nombre y la descripción. Elige **Sin concepto padre** o un concepto existente para integrarlo en la jerarquía. Al editar un concepto se conserva su historial. Al archivarlo, las actividades ya publicadas conservan sus referencias.

## Banco de ejercicios y materiales

En **Gestionar organización → Banco de ejercicios**, elige un ejercicio y consulta su propietario, versiones y usos. **Cambiar propiedad y visibilidad** permite elegir una persona administradora o docente activa de la misma organización y la visibilidad **Privado** u **Organización**. Revisa los cambios antes de confirmarlos. Usa **Crear nueva versión** para modificar la definición conservando la versión que ya usan las actividades. **Archivar ejercicio** conserva el historial.

En **Abrir clases y contenido → Clases → Abrir clase → Materiales**, pulsa **Cargar material**. Elige un PDF con texto, TXT o Markdown de hasta 10.000.000 bytes, completa el título y revisa para quién estará disponible. Tras **Cargar y procesar**, usa **Actualizar materiales** para consultar el estado. Si falla, lee el motivo y usa **Reintentar procesamiento** cuando el archivo sea válido. En una fuente existente puedes **Consultar versiones**, **Reindexar material**, cambiar su visibilidad o archivarla. Mientras se procesa una nueva generación se conserva la anterior disponible según su visibilidad.

La publicación de actividades, el tablero de estudiantes y la revisión pedagógica corresponden al profesor asignado a la clase. El banco y los materiales permiten administrar contenidos sin abrir los intentos individuales de los estudiantes.

## Reglas de señales y auditoría

En la defensa, espera a que el profesor revise la señal del ejemplo. Filtra en auditoría por la acción `SIGNAL_REVIEWED`, genera el CSV y confirma que la fila corresponde al evento del ensayo. La cuenta administradora puede consultar ese evento y recibe un rechazo al intentar abrir el detalle pedagógico individual. El [guion por rol](../guides/demo-canonica-local.md) identifica ambos pasos.

- En **Gestionar organización → Reglas de señales → Crear versión**, elige **Inactividad**, **Error repetido** o **Estancamiento**, ajusta los parámetros y pulsa **Guardar borrador**. Para ponerla en uso, revisa la versión, pulsa **Activar versión** y **Confirmar activación**. El historial conserva la vigencia de la regla anterior.
- En **Gestionar organización → Auditoría**, indica el intervalo en la zona horaria que muestra el formulario. Puedes acotar por actor, acción o entidad. Pulsa **Aplicar filtros → Generar CSV**. El archivo corresponde a la consulta filtrada completa. Si supera el límite de 10.000 filas o 10 MiB, reduce el intervalo o añade un filtro.
- Comprueba **Disponible hasta** y pulsa **Descargar CSV**. Si se interrumpe la generación, usa **Recuperar exportación** en la misma pestaña. Para abrir el archivo en Excel, usa **Datos → Desde texto/CSV** con codificación UTF-8 y separador de coma.
