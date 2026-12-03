# Rollback y restauración en el Lenovo

Durante la defensa pueden presentarse dos incidentes distintos. Si la nueva versión de la aplicación falla con una base íntegra, recuperar la revisión compatible permite conservar incluso las escrituras hechas después de la copia. Si se pierden datos o archivos, restaurar en un perfil separado permite verificar el punto al que se ha vuelto antes de decidir si utilizarlo. El ensayo local usa datos ficticios, los artefactos del candidato y el Docker del Lenovo. [Operación de la demo](operacion-demo-local.md).

## Antes de intervenir

1. Desde la raíz Git del candidato, activa Node con `. ./scripts/use-node.ps1`. Usa `npm run local:status` para identificar el propietario y el estado de DEMO. Registra proyecto, revisión, migraciones aplicadas y los identificadores de la historia que se quiere recuperar. Si otro proceso usa el destino de ensayo, conserva sus servicios y usa el diagnóstico de su perfil.
2. Ten a mano el identificador y SHA-256 del manifiesto del candidato compatible y del respaldo privado. Verifica los archivos con los comandos de abajo. Los paquetes de fuentes y las imágenes permiten ejecutar la revisión. Recuperar el estado requiere además la base física, su WAL, Storage, configuración local de Auth y las referencias de la historia.
3. En DEMO, una copia nueva requiere PostgreSQL y Storage en marcha. Para abrir una ventana estable de respaldo, termina los recorridos y pulsa Ctrl+C en la terminal que ejecuta `local:start`. Espera el cierre de la web y la API. El controlador conserva PostgreSQL y Storage en sus volúmenes. Si se detectó un cambio de huella durante una captura anterior, toma un respaldo nuevo en esta ventana. Al terminar la restauración y la comparación con la demo original, vuelve a ejecutar `npm run local:start`. Preserva cada respaldo previo hasta que su responsable decida su retención.

## Volver a la revisión compatible

El ensayo usa la base local de SUBMIT (`alunza-edu-laboratorio-submit`, web 3350, API 4350, BD 21422). Requiere que sus servicios estén detenidos. Comprueba que las migraciones instaladas en sus volúmenes coinciden exactamente con las del candidato elegido. El comando conserva las entregas anteriores y añade dos intentos ficticios en cada corrida correcta. En un entorno nuevo, el [ensayo de operaciones](operacion-demo-local.md#reproducir-la-degradación-y-cerrar) prepara ese perfil desechable. Comprueba que se trata de una base destinada a pruebas antes de utilizar esa preparación.

Usa el checkout que conserva las dependencias de la raíz, la configuración y el runtime de `.local/lab-submit-verification-workspace` y los dos volúmenes del proyecto. El preflight exige que SUBMIT haya cerrado sus contenedores, que su bloqueo esté libre y que los puertos 3350, 4350 y 21420–21424 estén disponibles.

Para ensayar una entrega concreta, usa su etiqueta en `.local/candidates` y el SHA-256 que se conservó al congelarla. La compilación usa una copia temporal y las dependencias del lockfile en la caché local de npm. Se requieren Docker Desktop en modo Linux, las imágenes locales y espacio para esos builds.

```powershell
. ./scripts/use-node.ps1
$etiqueta = Read-Host 'Etiqueta del candidato'
$huella = Read-Host 'SHA-256 registrado al congelar la entrega'
node scripts/runner-candidate.mjs verify --candidate ".local/candidates/$etiqueta" --expect $huella
if ($LASTEXITCODE -ne 0) { throw 'El candidato no coincide con la huella registrada.' }
npm run local:verify:rollback -- --candidate $etiqueta --expect $huella
```

La revisión de prueba conserva la API disponible para recibir una entrega, pero devuelve 503 al pedir el detalle del intento. Ese recorrido permite detectar el defecto aunque la sonda de disponibilidad responda 200. Tras volver a la API anterior, comprueba el detalle de la misma entrega con el usuario autorizado, la denegación a otro estudiante y una entrega adicional. Verifica también el recurso de la web que se sirve antes y después.

Antes de retirar la revisión defectuosa, registra su identidad, el síntoma que recibe un usuario y la última escritura confirmada. Comprueba que la versión buena entiende las migraciones actuales, incluidos permisos y contratos de la API. Si esa compatibilidad falla, conserva los datos y prepara una corrección de migración revisada. Una reversión automática de esquema podría perder las escrituras recientes.

El criterio para reabrir la aplicación es que se vuelva a servir el artefacto identificado, con la base aún en el mismo punto o más avanzada. Verifica la lectura del registro confirmado, una escritura posterior y el rechazo de una lectura sin permiso. Registra la duración junto con sus límites de inicio y fin.

El comando comprueba esos resultados y vuelve a dejar SUBMIT detenido con sus volúmenes conservados. El recibo `.local/evidence/imp-08-04/<runId>/rollback.json` identifica las revisiones, las entregas y las duraciones hasta disponibilidad y verificación funcional. Comprueba en él `status: passed`, `scratchRemoved: true` y el estado final del perfil.

## Recuperar la base y los objetos de Storage

```powershell
. ./scripts/use-node.ps1
npm run local:backup
```

Conserva el `backupId` y `manifest.sha256` de `.local/recovery-backups/<backupId>/`. El manifiesto identifica la fuente, imágenes, archivos, huellas de tablas y Storage e intervalo WAL. La línea de tiempo y la LSN final identifican el punto recuperado de PostgreSQL. La hora de escritura del manifiesto sirve para ubicar la captura. El respaldo incluye material de autenticación privado y debe conservarse con acceso restringido.

```powershell
$respaldo = Read-Host 'ID del respaldo local que se va a verificar'
npm run local:restore:verify -- $respaldo --compare-demo --exact-candidate --check-revocation
```

En la restauración se usan recursos nuevos, puertos de loopback 3330, 4330, 20421 y 20422 y servicios identificados por el propietario de la corrida. `--exact-candidate` exige que coincidan commit y huella antes de crear esos recursos. Después de extraer la copia se cotejan las migraciones instaladas con las de las fuentes, el catálogo de permisos y políticas con el del respaldo, y las tablas, identidades, metadatos y bytes de Storage. Después arrancan la API y la web del perfil y se autentican los usuarios ficticios. `--check-revocation` deshabilita temporalmente a un estudiante ficticio en esa copia, comprueba el rechazo con su JWT anterior y restituye el acceso. `--compare-demo` comprueba por separado la huella del origen.

| Comprobación para el operador        | Evidencia que se debe conservar                                                                                                                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cuenta, estado, organización y clase | Las sesiones de estudiante, profesor y ADMIN acceden solo a sus funciones. Los rechazos cruzados siguen aplicándose con los datos restaurados.                                                                      |
| Entrega y avance                     | Los identificadores del respaldo reaparecen para el estudiante y el profesor. Coinciden los intentos, resultados, eventos y avance de la actividad.                                                                 |
| Ayuda y cita                         | Reaparecen la ayuda y sus referencias históricas. El docente o estudiante autorizado puede recuperar el original y sus bytes coinciden. La generación, los fragmentos y los localizadores se conservan en la copia. |
| Revisión y exportación               | La revisión docente y el evento original siguen visibles. Para una exportación vencida se comprueban el rechazo de su consulta y la auditoría durable.                                                              |
| Preservación y cierre                | La huella de DEMO coincide antes y después. Las comprobaciones del informe cubren los servicios, red y volúmenes temporales del ensayo. Se conserva el respaldo privado.                                            |

Consulta `.local/evidence/local-recovery/restore-<runId>.json`. Comprueba el resultado, la identidad del candidato, el punto del respaldo y las verificaciones por HTTP y navegador. Si falla una comparación, conserva el informe y el respaldo, identifica en él la etapa y repite en recursos vacíos al corregir la causa. [Procedimiento de respaldo y requisitos](desarrollo-local.md#restaurar-la-demo-desde-un-respaldo).

## Decisión pendiente

Para la defensa proponemos que un segundo integrante tome una copia antes del ensayo general, conserve la última copia restaurada con éxito y anote el punto WAL y la hora en que los tres roles vuelven a operar. Para un piloto, el responsable de producto debe indicar cuántas entregas o cuánto tiempo de actividad puede perderse. El responsable técnico y la institución deben acordar el tiempo máximo para volver a dar servicio y quién custodia las copias. Con esos objetivos se podrán fijar frecuencia, retención, residencia y pruebas periódicas. DEC-009 y la aceptación humana siguen abiertas. [Decisiones del proyecto](../../specs/00-fuentes-y-decisiones.md).
