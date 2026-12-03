# Operación de la demo del Lenovo

Esta guía sirve a quien presente o dé soporte a la demo cuando falle el acceso, una entrega o la ayuda. La web de DEMO escucha en `127.0.0.1:3300`, NestJS en `4300`, Supabase HTTP en `18421` y PostgreSQL en `18422`. El operador necesita acceso local al checkout y a Docker. Las cuentas de estudiante, profesor y ADMIN entran por la aplicación. [Configuración, cuotas y responsables propuestos](configuracion-operativa.md).

## Antes de presentar

En PowerShell, desde la raíz del candidato, comprueba el perfil. Si indica `prepared: false`, revisa las migraciones pendientes y ejecuta `npm run local:prepare` con los consumidores detenidos. Una demo ya sembrada conserva su historia. Si el controlador está detenido, ejecuta `npm run local:start` y deja esa terminal abierta hasta el final.

```powershell
. ./scripts/use-node.ps1
npm run local:status
```

Cuando aparezca `LOCAL_READY`, abre otra terminal en la raíz y comprueba qué capacidades responden.

```powershell
. ./scripts/use-node.ps1
npm run local:observe
npm run local:check -- --read-only
```

El primer comando consulta la página de acceso, la vida y la disponibilidad de la API y las claves públicas de Auth. Registra respuesta HTTP, duración de cada sonda y, para la API, identificador de petición y release admitido. Por separado verifica la identidad del contenedor local de PostgreSQL y abre una transacción de solo lectura para obtener colas, reservas, consumo registrado y una traza. Los datos detallados están disponibles en esta consola operativa. El segundo comando autentica los tres roles ficticios, relee sus datos y comprueba denegaciones. Puede refrescar sesiones de Auth. Si el archivo de exportación caducó, comprueba el rechazo de la consulta del export caducado y la auditoría persistida. [Arranque y cuentas de presentación](desarrollo-local.md) · [Guion de los tres roles](demo-canonica-local.md).

## Leer una traza

Para el intento de la DEMO conservado en el ensayo del 30/11, usa el siguiente comando. Para otra entrega, sustituye el UUID por el que devolvió la API.

```powershell
npm run local:observe -- --attempt f1640971-91d9-472f-9738-85a23218b2e2
```

1. En `database.observations.trace`, une el `requestId` de admisión con `executionId`, `attemptId`, diagnóstico y confirmación de limpieza. `admissionToCommitMs` abarca admisión y persistencia. `runtimeMs`, bytes de salida y truncamiento corresponden a la ejecución. Los límites de memoria, tiempo y salida son los de esa reserva. La duración percibida por el navegador requiere su propia medición.
2. En `help`, reúne para el mismo intento el identificador de petición de ayuda, `jobId`, `feedbackId`, resultado RAG y duración. Con ese trabajo, consulta `providerReceipts` por fase, despacho, desenlace y consumo informado. `recordedHelpPhases.hasReceipt` permite detectar fases lógicas sin recibo. `citedMaterialJobs` identifica la ingestión de las generaciones citadas.
3. El detalle muestra hasta cinco trabajos de ayuda, 40 recibos y 25 vínculos de ingestión. Comprueba los indicadores de truncamiento antes de concluir que falta evidencia. Conserva el valor literal del proveedor en el recibo. El perfil usa TEST y sus tokens son simulados.
4. Lee las métricas de 24 horas junto con `observedAt`. Una cola vacía puede tener profundidad cero y edad `null`. `no-evidence` en la traza indica que el intento carece de registro confirmado para ese selector. Si falta la BD, el colector indica `unavailable` y `observations: null`. Un UUID ausente con dependencias sanas produce salida 0. Una sonda o BD indisponible produce salida 2. Un argumento inválido produce salida 1.

## Atender un incidente

| Síntoma                                           | Acción del operador                                                                                                                                                                                                                                                   | Verificación para retomar                                                                                                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| La web o la API no responden                      | Consulta `local:status`. Revisa propietario, puertos y etapa del fallo. Si el dueño anterior terminó, usa `npm run local:recover` para retirar su bloqueo obsoleto. Vuelve a arrancar DEMO.                                                                           | Web, live, ready y Auth responden 200. La comprobación de tres roles recupera los datos esperados.                                                                                             |
| Auth responde, pero una sesión no accede          | Usa las cuentas ficticias del perfil. Comprueba por la API el rol, estado ACTIVE, organización y clase vigentes. Repite la lectura permitida y la denegación con la sesión afectada.                                                                                  | El estudiante consulta su entrega y el profesor la de su clase. Las lecturas cruzadas siguen denegadas.                                                                                        |
| Live 200 y ready 503                              | Suspende la presentación de entregas. Identifica el servicio PostgreSQL y el perfil desde la consola local. Recupera el servicio que pertenece al perfil. Mantén el identificador de idempotencia si la misma entrega sigue pendiente.                                | Ready vuelve a 200. Relee la historia antes de reenviar. La misma clave y el mismo contenido recuperan una única entrega confirmada.                                                           |
| Ayuda con `PROVIDER_UNAVAILABLE` y API disponible | Relee la entrega y su diagnóstico. Identifica el trabajo y el recibo fallido. Revisa el trabajador y el adaptador del perfil. Cuando se recupere, solicita una nueva ayuda para el mismo intento dentro de la cuota.                                                  | El diagnóstico y el intento persisten. La nueva ayuda tiene su propio trabajo y devuelve el resultado correspondiente a las fuentes autorizadas.                                               |
| Falta una fuente o aparece `NO_EVIDENCE`          | Verifica la pertenencia de la fuente a la clase, el trabajo de ingestión y su generación. Abre el original por la ruta autorizada de la aplicación. Revisa edad de cola, reintentos y leases de materiales.                                                           | El rol autorizado recupera la fuente vigente o recibe la degradación prevista. La sesión de otra clase conserva sus restricciones.                                                             |
| Colas, invitaciones o señales atrasadas           | Toma dos observaciones fechadas. Compara espera, edad, trabajos en ejecución, leases vencidos y fallos. En señales compara los conteos de leases activos, leases vencidos y carriles fallidos. Si persiste, escala al responsable del trabajador antes de intervenir. | El trabajo identificado concluye o queda acotado con su identificador y estado. Comprueba el efecto en el dominio y los duplicados. Para el correo usa la bandeja de pruebas local del perfil. |
| Reserva vencida o contenedor residual             | Consulta `runner.expiredWithoutCleanup` y examina la ejecución seleccionada. Ante un retiro pendiente, pausa las nuevas ejecuciones y contrasta el recurso con el dueño y la etiqueta de esa ejecución.                                                               | `cleanupVerified` y `selectedExecutionContainers` documentan el retiro del recurso concreto. El contador solo cubre esa ejecución.                                                             |

Para registrar el incidente basta conservar en el directorio privado la hora, perfil, versión, componente, identificadores, medición con unidad, resultado y acción. Los diagnósticos persistidos del controlador recogen etapa y tiempos de arranque. Evita copiar el estado privado del runtime, credenciales, cuerpos, código de alumnos, pruebas ocultas o prompts. Para revisar los archivos públicos de un build DEMO usa el control existente.

```powershell
$env:ALUNZA_LOCAL_DEMO_BUILD = '1'
npm run test:artifacts
```

## Reproducir la degradación y cerrar

```powershell
npm run local:verify:operations
```

Este ensayo prepara la base desechable `alunza-edu-laboratorio-submit` del Lenovo (API 4350, BD 21422), carga el conjunto ficticio y comprueba por HTTP un fallo de generación TEST y la caída del contenedor PostgreSQL de ese proyecto. Comprueba la recuperación de ambos y el reenvío idempotente. El informe queda en `.local/evidence/imp-08-03/<runId>/health-recovery.json`. Este perfil de prueba utiliza la API sin servidor web. Reserva la interrupción de dependencias para esta base. [Ensayo y versión](../work/IMP-08-03-operacion-local.md).

Al terminar la presentación, `Ctrl+C` en la terminal del controlador cierra web y API. Si también corresponde apagar Supabase DEMO, ejecuta `npm run local:stop`. Conserva sus volúmenes y comprueba el estado final con `local:status`. El inventario identifica qué controles funcionan en local, el presupuesto y los umbrales propuestos. El equipo debe asignar titular, suplente y destinatario antes de activar avisos. [Inventario y decisión pendiente](configuracion-operativa.md).
