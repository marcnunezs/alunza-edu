# Desarrollo local de Alunza

En el repositorio principal, la aplicación de uso cotidiano emplea el perfil `reproduction` y la instancia `paquete`. Supabase y Docker asignan los datos de esta instalación a una identidad derivada de la ruta real. Deja la carpeta en su ubicación habitual para recuperar la misma historia al reiniciar.

La web escucha en `http://127.0.0.1:3360`, la API en `http://127.0.0.1:4360`, Auth en el puerto 23421 y PostgreSQL en el 23422. Las copias de reproducción del Lenovo comparten estos puertos y se usan por turnos. Las instalaciones nuevas arrancan con el proveedor de pruebas. En el principal se puede activar Azure para los datos ficticios y conservar sus cuentas, actividades e historial. `npm run principal -- status` indica el proveedor de la sesión.

## Tutor con Azure en la aplicación principal

Tras activar Azure, el arranque cotidiano sigue siendo `npm run principal -- start`. El estudiante entra en el puerto 3360, abre un ejercicio habilitado, envía un intento y pide una explicación o una pista. Si el intento tiene una explicación simulada y está habilitado, **Pedir explicación** permite generar su primera explicación con Azure. **Historial de ayudas** conserva ambas. Reabrir una ayuda guardada o volver a pedir una explicación que ya tiene respaldo de Azure evita un nuevo cargo.

La activación conserva las seis fuentes ficticias iniciales, las actividades de la demo y las cuentas ficticias habilitadas de cada clase. Para una actividad nueva, su profesor puede cargar un PDF con texto y autorizar el envío de esa versión a Azure desde **Materiales → Cargar material**. Debe indicar que contiene únicamente datos ficticios y esperar a que aparezca **Disponible**. Después de publicar la actividad, un estudiante habilitado de esa clase puede entregar su código y pedir ayuda. Cada versión nueva del PDF requiere la elección del profesor. La indexación, la búsqueda, la generación y la revisión usan la misma reserva de presupuesto. Las llamadas de consumo incierto siguen contando para el tope.

El buscador ordena fragmentos autorizados por similitud con el intento. En las versiones de suma y doble de A1 y B1, el material de la demo también vincula el ejercicio a la lección sobre retornos. Si la distancia por sí sola es insuficiente, solo se admite ese vínculo cuando la lección aparece primera, el texto recuperado explica el retorno y el código y el diagnóstico guardados muestran un caso al que se aplica. La revisión de Azure comprueba la explicación y su cita antes de presentarlas. La falta de evidencia suficiente se muestra al estudiante.

Para los PDF que el profesor adjunta expresamente al tutor, la recuperación se acota a las versiones autorizadas y vigentes de esa actividad. Los fragmentos se ordenan por similitud con el intento. Si la distancia queda fuera del umbral previo, el buscador también comprueba si el enunciado y un fragmento comparten al menos dos términos relevantes en español. La generación y la revisión comprueban por separado si el pasaje sustenta la ayuda para el código entregado. Archivar u ocultar la fuente impide usarla en peticiones nuevas.

Para reproducir la activación, prepara el principal con sus consumidores detenidos. Las bases históricas del laboratorio deben estar accesibles para la comprobación inicial de calibración y presupuesto. El asiento es único para la instalación. El descriptor y la credencial se leen de archivos privados en el servidor.

```powershell
npm run principal -- prepare
npm run principal -- ai-enable --ledger-workspace $carpetaLaboratorio --public-env $descriptorIA --credentials $credencialIA --calibration-run $corridaCalibrada
npm run principal -- start
```

Para actualizar una instalación local de Azure que usaba los prompts de generación y revisión en v3, v4 o v5, detén el servicio y ejecuta `npm run principal -- prepare`. Con la compilación nueva, `npm run principal -- ai-prompts` muestra si está pendiente el paso a v6. Aplica `npm run principal -- ai-prompts --apply` antes de `npm run principal -- start`. La operación conserva la asignación, las tarifas, los recibos y el índice del PDF. Una primera activación con la compilación nueva ya utiliza los prompts v6.

Con el servicio listo, `npm run principal -- ai-index` reindexa los originales mediante las cuentas administradoras ficticias de sus organizaciones. `npm run principal -- ai-check` prueba una explicación y una pista sobre el ejercicio de suma. Estas dos operaciones pueden consumir Azure. Cada una guarda el avance para poder continuarla. El presupuesto asignado a esta instalación es de hasta USD 1 dentro del máximo acumulado de USD 5. El importe registrado se calcula con los tokens observados y la tarifa de Azure comprobada al activar.

## Primera preparación

Con Docker Desktop en modo Linux, abre PowerShell desde la raíz Git del repositorio principal y ejecuta estos comandos.

```powershell
. ./scripts/use-node.ps1
npm ci
powershell.exe -NoProfile -File scripts/prepare-loopback-cli.ps1
npm run runner:prepare
$env:ALUNZA_DESKTOP_ENVELOPE = '1'
npm run runner:doctor
npm run principal -- prepare
```

Node 24.21.0 y npm 11.19.0 se activan para esta terminal. `npm ci` instala las versiones del lockfile. La primera preparación puede descargar dependencias, el runtime e imágenes públicas. El asistente de Supabase prepara el enlace a loopback en Windows. El doctor del ejecutor comprueba la imagen local. Si devuelve `CAPSULE_BUILD_INPUTS_MISMATCH`, vuelve a ejecutar `npm run runner:prepare`.

La preparación aplica las migraciones y compila los componentes de la aplicación. La primera inicialización crea dos organizaciones, doce perfiles, tres clases y diez ejercicios. Las siguientes preparaciones conservan las cuentas y la historia que ya existe.

## Trabajo cotidiano

Desde una terminal de esta copia, inicia la aplicación y espera `LOCAL_READY`.

```powershell
. ./scripts/use-node.ps1
npm run principal -- start
```

Abre [Alunza en el Lenovo](http://127.0.0.1:3360). Para consultar el estado, obtener la contraseña de los usuarios ficticios y comprobar el recorrido, abre otra terminal en la misma carpeta.

```powershell
. ./scripts/use-node.ps1
npm run principal -- status
npm run principal -- credentials
npm run principal -- check
npm run principal -- read
```

`check` prepara o reanuda un recorrido con escrituras y comprueba lo que pueden leer el estudiante, el profesor y el administrador. `read` relee el resultado ya guardado. Las credenciales se muestran en una terminal interactiva. `status` distingue una instalación preparada de una aplicación en marcha mediante `prepared`, `apiReady` y `webReady`.

Para terminar la sesión usa `npm run principal -- stop`. La base y Storage conservan sus volúmenes. Tras un cambio de código o migraciones, detén la instancia, ejecuta `prepare` y vuelve a ejecutar `start`. Si quedó un bloqueo de un controlador ya terminado, consulta `status` y utiliza `npm run principal -- recover`.

| Comando de npm existente                                                      | Acción equivalente de `npm run principal --`    |
| ----------------------------------------------------------------------------- | ----------------------------------------------- |
| `local:prepare`, `local:start`, `local:status`, `local:stop`, `local:recover` | `prepare`, `start`, `status`, `stop`, `recover` |
| `local:demo:credentials`                                                      | `credentials`                                   |
| `local:check`, `local:check -- --read-only`                                   | `check`, `read`                                 |

Estos comandos sin perfil explícito seleccionan la reproducción del principal. `npm run local:credentials` pertenece al desarrollo DEV histórico. Para comprobar los artefactos compilados de la instancia local, ejecuta `npm run principal -- artifacts`.

## Reproducir el candidato en otra copia

Si hay cambios sin commit, el identificador Git por sí solo es insuficiente.
Desde el checkout de trabajo, prepara el paquete de fuentes con una etiqueta
nueva y restáuralo en un directorio inexistente. Conserva el SHA-256 del
manifiesto para que otra persona pueda comprobar qué recibió.

```powershell
. ./scripts/use-node.ps1
$etiqueta = 'imp-08-01-local'   # Usa una etiqueta libre en cada captura.
$paquete = ".local/candidates/$etiqueta"
$copia = Join-Path $env:TEMP $etiqueta
$recibo = node scripts/runner-candidate.mjs prepare --label $etiqueta | ConvertFrom-Json
node scripts/runner-candidate.mjs restore --candidate $paquete --target $copia --expect $recibo.manifestSha256
node scripts/runner-candidate.mjs verify --candidate $paquete --tree $copia --expect $recibo.manifestSha256
Set-Location -LiteralPath $copia
. ./scripts/use-node.ps1
$env:ALUNZA_DESKTOP_ENVELOPE = '1'
$env:ALUNZA_REPRODUCTION_INSTANCE = 'paquete'
powershell.exe -NoProfile -File scripts/prepare-loopback-cli.ps1
npm ci --no-audit --no-fund
npm run runner:prepare
npm run runner:doctor
npm run local:prepare -- --profile reproduction
npm run local:start -- --profile reproduction
```

Si la imagen local del ejecutor falta o cambiaron sus fuentes, ejecuta
`npm run runner:prepare` antes de `runner:doctor`. En otro Lenovo activa el
runtime desde la copia. El ensayo usa el mismo build de DEMO y exige una
copia propia. La primera preparación necesita libres los puertos 3360, 4360 y
23420–23424. El identificador de los recursos Docker se deriva de la ruta de la copia.
Cada carpeta de reproducción conserva sus volúmenes y su propio estado de instalación. La URL del navegador es <http://127.0.0.1:3360>. Espera `LOCAL_READY`.
Para entrar con una cuenta ficticia, consulta los correos de
`fixtures/foundation/identity.json` y ejecuta
`npm run local:demo:credentials -- --profile reproduction` en una terminal interactiva.
Define `$env:ALUNZA_REPRODUCTION_INSTANCE='paquete'` en cada terminal de la nueva copia. Para volver a abrir uno de los ensayos históricos, usa el selector con el que se creó y su carpeta original.
Cada instalación reutiliza su propio directorio privado `.local` al reiniciar.
Abre otra terminal de PowerShell. En la primera línea usa la etiqueta que
elegiste al capturar el candidato.

```powershell
Set-Location -LiteralPath (Join-Path $env:TEMP 'imp-08-01-local')
. ./scripts/use-node.ps1
$env:ALUNZA_REPRODUCTION_INSTANCE = 'paquete'
npm run local:status -- --profile reproduction
npm run local:check -- --profile reproduction
npm run test:artifacts -- --profile reproduction
npm run local:stop -- --profile reproduction
npm run local:prepare -- --profile reproduction
npm run local:start -- --profile reproduction
```

La primera preparación crea 2 organizaciones, 12 perfiles (2 administradores,
2 profesores y 8 estudiantes), 3 clases y 10 ejercicios. `local:check` carga
los seis documentos ficticios y espera que la API los indexe, dos por clase.
La segunda preparación debe mostrar `seededNow: false`. Tras el nuevo
`LOCAL_READY`, ejecuta `npm run local:check -- --profile reproduction --read-only`
y después `npm run local:stop -- --profile reproduction`. La relectura contrasta
la historia de los tres roles en `.local/evidence/local-reproduction/`. Para
retomar la historia, conserva la copia con su `.local` privado y sus volúmenes.
La guía de [restauración](#restaurar-la-demo-desde-un-respaldo) cubre la
recuperación de un respaldo completo.

**Comprobar las imágenes de Compose.** Con los consumidores nativos detenidos,
ejecuta `npm run local:prepare -- --profile reproduction` para dejar Supabase
activo. En esa copia, ejecuta:

```powershell
npm run compose:up -- --profile reproduction
(Invoke-WebRequest http://127.0.0.1:4360/health/ready).StatusCode
(Invoke-WebRequest http://127.0.0.1:3360/acceso).StatusCode
npm run compose:down -- --profile reproduction
npm run local:stop -- --profile reproduction
```

Compose inicia web y API con imágenes y proyecto propios. La API del contenedor
tiene RUN deshabilitado. El recorrido de ejercicios usa el arranque nativo
anterior y Docker local. Supabase genera claves distintas para el perfil y
la API usa el rol limitado `alunza_app`. Los tres valores `NEXT_PUBLIC_*`
de la plantilla corresponden a configuración pública del navegador.
La configuración de CI está en [foundation.yml](../../.github/workflows/foundation.yml)
y la de preproducción en [infra/preproduction](../../infra/preproduction/README.md).
El chequeo offline `npm run preprod:check` informa configuración pendiente
con código 2 cuando se usa la plantilla.

Para ejecutar también `npm run typecheck` en la copia, abre PowerShell en su
raíz con Node activado. El generador de rutas de Next.js necesita el mismo
entorno público que el build. En una terminal dedicada, ejecuta:

```powershell
$env:ALUNZA_REPRODUCTION_INSTANCE = 'paquete'
$perfil = Get-Content -Raw .local/lab-reproduction-workspace/.local/runtime.json | ConvertFrom-Json
$esperado = node --input-type=module -e "import { localReproductionTarget } from './scripts/local-target.mjs'; console.log(localReproductionTarget.projectId)"
if ($perfil.projectId -ne $esperado -or $perfil.authUrl -ne 'http://127.0.0.1:23421') { throw 'Perfil inesperado' }
$env:ALUNZA_LOCAL_DEMO_BUILD = '1'
$env:NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4360'
$env:NEXT_PUBLIC_SUPABASE_URL = $perfil.authUrl
$env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $perfil.publishableKey
npm run typecheck
```

## Operación de otros perfiles

DEV, DEMO del laboratorio, TEST, SUBMIT, recuperación y evaluación con Azure tienen destinos fijos y estado propio. Algunos ensayos reconstruyen una base o interrumpen un contenedor. El perfil por ruta cubre los comandos de la tabla del principal. Las operaciones de estos otros perfiles se realizan desde su copia propietaria y requieren que esté disponible su entorno.

<details>
<summary>Consultar el procedimiento registrado para el laboratorio, recuperación y CI</summary>

## Verificación de los tres roles

Para reproducir el dataset del instituto y el recorrido de los tres roles en un
solo ensayo, ejecuta `npm run local:verify:demo`. Utiliza la base desechable
SUBMIT. El [guion de IMP-08.02](demo-canonica-local.md) identifica las cuentas,
el corpus de seis documentos y los ejemplos de ayuda y señales a reloj fijo.

```powershell
npm run local:stop -- --profile demo
npm run local:verify
npm run local:start -- --profile demo
```

`local:verify` selecciona exclusivamente **LOCAL VERIFICATION** y ejecuta 55 casos
Cypress de acceso, identidad, contenido, RUN/SUBMIT, materiales, ayuda, progreso
y gobierno. Reconstruye sólo su base de pruebas. Conserva las aserciones de
fallo, permisos, persistencia y rendimiento incluidas en esos escenarios.
No equivale a la CI integral de 17 etapas ni a aceptación remota o docente.

El resultado está en `.local/reports/imp-00-05/e2e-local-roles.json`; las
evidencias están en `.local/evidence/local-roles`. No utilices los comandos
históricos `test:e2e` o `test:integration` para abrir la demo anterior: conservan
su destino TEST y su comportamiento de reconstrucción.

## Aislamiento y recuperación

### Restaurar la demo desde un respaldo

Para decidir entre retirar una revisión defectuosa y recuperar datos desde una copia, sigue el [procedimiento de rollback y restauración del Lenovo](rollback-y-restauracion-local.md).

Usa el mismo checkout con su Node fijado, las dependencias del lockfile, Docker
Desktop en modo Linux y Chrome. Para tomar el respaldo deben estar activos los
servicios Supabase de DEMO. Para restaurarlo bastan el respaldo, el código de
esa versión y las imágenes Docker locales identificadas en él.

```powershell
. ./scripts/use-node.ps1
npm run local:backup
```

Guarda el `backupId` impreso. El directorio privado
`.local/recovery-backups/<backupId>` contiene la copia física de PostgreSQL con
WAL, los archivos binarios de Storage, las referencias de la historia de la demo
y la configuración local necesaria para acceder con sus cuentas. Contiene claves
y contraseñas. Consérvalo fuera de Git. El manifiesto identifica la versión y
las sumas SHA-256 que se comprueban antes de restaurar. Si las huellas de los
datos difieren durante la captura, el comando termina con error.

```powershell
# Sustituye los 12 caracteres por el identificador impreso al crear el respaldo.
npm run local:restore:verify -- 012345abcdef --compare-demo
```

La opción `--compare-demo` comprueba también la huella del origen antes y después
del ensayo. Para probar un respaldo con el origen fuera de servicio, omite esa
opción. El comando restaura en dos volúmenes vacíos, verifica el respaldo de
PostgreSQL y arranca Auth, API, Storage y web en un entorno temporal del mismo
checkout. Necesita libres los puertos de loopback 3330, 4330, 20421 y 20422.
La API del ensayo tiene deshabilitados la ejecución de código y los trabajadores
de ayuda, materiales, señales e invitaciones. Los procesos de mantenimiento que
caducan respuestas y exportaciones operan sobre la copia restaurada.

El informe compara tablas y archivos con la huella guardada antes de arrancar
NestJS. Luego contrasta por API intentos, cita descargable, señal, avance,
auditoría y denegaciones de permisos. Chrome entra como estudiante, profesor y
administrador. El comando cierra el ensayo y retira sus recursos temporales.
Conserva el respaldo y un informe por corrida en
`.local/evidence/local-recovery/restore-<id>.json`. Comprueba el estado
`passed` y el commit del informe. El ensayo histórico usa DEMO de la copia propietaria del respaldo.

### Perfiles y cierre de procesos

Los puertos de la tabla siguen el orden **web / API NestJS / Auth / PostgreSQL**.
Cada proyecto Supabase local tiene su propia red y volúmenes Docker. Dentro
del directorio de cada perfil, `supabase/config.toml` fija el proyecto y los
puertos, `supabase/signing_keys.json` contiene la clave de firma y
`.local/runtime.json` guarda las credenciales privadas generadas en el arranque.
Los nombres y puertos están en [los destinos del laboratorio](../../scripts/local-target.mjs).

| Ambiente                                 | Proyecto y puertos                                                                                          | Directorio o configuración                                                                                                                                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DEV                                      | `alunza-edu-laboratorio` · 3200 / 4200 / 17421 / 17422                                                      | Raíz del checkout. `db:migrate` genera `apps/web/.env.local`, `apps/api/.env.local` y `.local/compose.env`.                                                                                                                                                                                      |
| DEMO                                     | `alunza-edu-laboratorio-demo` · 3300 / 4300 / 18421 / 18422                                                 | `.local/lab-demo-workspace`. Datos persistentes y build `apps/web/.next-local-demo`.                                                                                                                                                                                                             |
| Verificación de roles                    | `alunza-edu-laboratorio-verification` · 3300 / 4300 / 18421 / 18422                                         | `.local/lab-verification-workspace`. `local:verify` reconstruye su BD y usa `apps/web/.next-local-verification`.                                                                                                                                                                                 |
| Verificación SUBMIT                      | `alunza-edu-laboratorio-submit` · 3350 / 4350 / 21421 / 21422                                               | `.local/lab-submit-verification-workspace`. Los ensayos de guardado y admisión reconstruyen su BD y compilan la web en un directorio temporal.                                                                                                                                                   |
| LAB-EVAL                                 | `alunza-edu-laboratorio-eval` · 3400 / 4400 / 19421 / 19422                                                 | `.local/lab-evaluation-workspace`. La API obtiene su entorno de `.local/api-environment.json` dentro de ese directorio. El puerto 4401 es de operaciones locales.                                                                                                                                |
| Reproducción histórica con selector fijo | `alunza-edu-laboratorio-reproduction` · 3360 / 4360 / 23421 / 23422                                         | `.local/lab-reproduction-workspace` en otra copia. El arranque nativo usa el build DEMO de esa copia. Compose usa `.local/compose.env` dentro del directorio del perfil.                                                                                                                         |
| CI de GitHub                             | Runner Ubuntu 24.04. La integración TEST usa `alunza-edu-laboratorio-test` · 3300 / 4300 / 18421 / 18422    | `.github/workflows/foundation.yml` ejecuta `npm ci` y `npm run ci:verify`. TEST usa `.local/lab-integration-workspace`. El workflow selecciona los informes que carga como artefactos.                                                                                                           |
| Preview por PR                           | Diseño previsto en Vercel con una API y datos de prueba aislados                                            | El [plan de operación](../../specs/11-operacion-y-despliegue.md) describe la preview propuesta. Su URL, orígenes permitidos y proyecto Supabase se fijan por destino.                                                                                                                            |
| Preproducción y producción               | Destinos previstos para web en Vercel, API en Azure Container Apps, Supabase, Vercel Sandbox y Azure OpenAI | La [guía de preproducción](../../infra/preproduction/README.md) usa `infra/preproduction/manifest.example.json` y `runtime.env.example` como plantillas. El manifiesto privado de preproducción se guarda en `.local/preproduction/manifest.json`. La publicación de producción sigue pendiente. |

La web recibe las URL públicas de API y Supabase y la clave publicable del
proyecto mediante `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` y
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. La conexión PostgreSQL del rol
`alunza_app` y las credenciales administrativas de Auth y Storage corresponden
al servidor. La conexión de migración y la contraseña de las cuentas ficticias
permanecen en el estado privado del perfil. [Inventario de variables](../../.env.example).

DEMO, verificación de roles, TEST y physical-test comparten los puertos
3300/4300/18420–18424. Ejecuta uno a la vez. Reproducción usa puertos propios
y exige su copia independiente para conservar el build. Web y API nativas
escuchan en loopback. Al arrancar Supabase, comprueba el `Binding observado`
que imprime la CLI del proyecto. Docker Desktop puede publicar sus puertos en
`0.0.0.0` y `::` aun con la red del perfil configurada para loopback.

Si un reinicio interrumpe al controlador, consulta `local:status`. Para un dueño
ya inexistente, `npm run local:recover` archiva y retira únicamente el lock del
perfil DEMO tras verificar identidad y exclusión. Para una verificación
interrumpida usa `npm run local:recover -- --profile verification`. En la
copia de reproducción usa `npm run local:recover -- --profile reproduction`. Un dueño
activo o puertos incompatibles provoca rechazo; no borres locks manualmente.

Los diagnósticos saneados de arranque se conservan bajo
`.local/lab-demo-workspace/.local/sessions/`. `LOCAL_READY` confirma web/API;
`local:check` y `local:verify` comprueban los recorridos. Los resultados de IA
TEST no acreditan calidad pedagógica ni integración Azure. Docker local tampoco
acredita el aislamiento del ejecutor productivo.

### Probar un fallo al guardar un envío

Desde la raíz del laboratorio, con Docker Desktop en modo Linux, la imagen del
ejecutor local preparada y Chrome instalado, ejecuta:

```powershell
. ./scripts/use-node.ps1
npm run local:verify:submit
```

El comando reconstruye exclusivamente la base del proyecto Docker
`alunza-edu-laboratorio-submit` a partir de migraciones y datos ficticios.
Usa los puertos 3350 (web), 4350 (API) y 21420–21424 (Supabase). Puedes
ejecutarlo mientras la demo permanece en su perfil habitual.

Chrome envía una solución como estudiante. PostgreSQL provoca un fallo al
confirmar ese envío. La prueba edita el borrador, recarga la página y pide
ayuda para la ejecución pendiente. Después retira el fallo, adelanta el
vencimiento de esa reserva y espera que el reconciliador confirme el resultado
guardado. El botón **Recuperar envío** repite la petición con la clave y el
código originales. El profesor comprueba el único intento y su progreso.
Con un ejercicio ya completado, la estudiante también abre un enlace de
actividad inválido, reintenta la consulta y vuelve a su actividad original.
El navegador comprueba el mensaje de error y que se recupera el avance de 1/2.

El informe de la ejecución está en
`.local/reports/imp-07/submit-persistence.json`, con una copia por corrida en
`.local/reports/imp-07/history/`. Incluye las observaciones de PostgreSQL y los
contadores del proveedor TEST. Al terminar se cierran los servicios de prueba
y se retira la compilación web temporal.

### Probar el cierre de una actividad durante un envío

Puedes repetir los tres casos con los mismos requisitos del ensayo de guardado.

```powershell
. ./scripts/use-node.ps1
npm run local:verify:admission
```

El comando reconstruye el perfil de prueba `alunza-edu-laboratorio-submit`.
Usa tres actividades ficticias independientes. En la primera, el profesor
cierra mientras la estudiante tiene abierta la confirmación del envío. En la
segunda, el entorno de prueba espera a que PostgreSQL registre la admisión,
permite que el profesor cierre y después deja continuar la ejecución. Chrome
repite la petición con la clave original y comprueba el historial de ambos roles.
En la tercera actividad, que permanece abierta, el borrador supera el límite
de 65.536 bytes UTF-8 en un byte.

El informe `.local/reports/imp-07/submit-admission.json` registra los resultados
por caso, los instantes observados en PostgreSQL y las llamadas al proveedor
TEST. Cada corrida tiene además su copia en `.local/reports/imp-07/history/`.

</details>
