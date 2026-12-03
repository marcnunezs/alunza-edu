# IMP-08.01 · Reproducción local del candidato para el instituto

Ensayo del 30/11/2026 en el Lenovo. El operador parte de una copia de fuentes
verificada, instala desde el lockfile y conserva la misma historia ficticia
después de detener y volver a iniciar la aplicación. El [procedimiento de
arranque](../guides/desarrollo-local.md#reproducir-el-candidato-en-otra-copia)
es la guía para repetirlo.

**Candidato final del 30/11.** El paquete
`.local/candidates/imp-08-01-lenovo-final-20261130` identifica 1.119 archivos.
Manifiesto SHA-256 `5fc6a27bf1b463441d9c7f57c328cd112fcc0a61227889ba06105715d2a5c8c8`.
El algoritmo de IMP-07 identifica las 939 fuentes técnicas con la huella
`25080810b6c9830b9b349a1a7fa2fff82885e82cadcd547b79f3cbe31da0c248`.
La copia de ejecución del candidato final es `%TEMP%/alunza-imp0801-final`.
El paquete fija los bytes anteriores a la redacción final de esta bitácora.

## Punto de partida

Alunza `0.0.1`, rama `codex/imp-06-07-integration`, commit base
`a265b95c68d8b55f93a81756f01752de19985c70`. Había modificaciones locales
y fuentes nuevas. El inventario técnico de entrada era de 936 fuentes con
SHA-256 `93b0578d051289a0643d97dea1e0ffa4cbbf42bdef0cf116157074e49419cf7d`.
La captura incluye el código local del candidato y omite credenciales, datos
privados, adjuntos y evidencias Office.

El [informe de IMP-07](IMP-07-coverage.md#actualización-del-29112026)
registra 92 escenarios con cobertura completa y 16 parcial. Los ensayos HTTP y
Chrome del 29/11 usaron la huella `4853a13ec67f…`. El baseline de la auditoría
fue `b12fb6f`. El [respaldo ensayado el 26/11](LOCAL-recuperacion-demo-2026-11-26.md)
corresponde a `2c8239a`. Cada registro conserva sus resultados y su versión.

El alcance local de RNF-POR-01 usa los flujos RF/HU/CU/PT-001, 009, 010 y
013 para comprobar sesión, ejecución, persistencia y ayuda. RNF-SEG-03/05
motiva la separación de configuración y el control de credenciales públicas.
AD-ARQ-001 y AD-IA-001 siguen vigentes. La prioridad acordada el 30/11 es la
presentación local con Docker e IA TEST. Las autorizaciones históricas para
destinos privados o campañas de proveedor tienen su propio alcance.

## Primer ensayo desde una copia limpia

Desde la raíz se ejecutó `. ./scripts/use-node.ps1` y se preparó
`node scripts/runner-candidate.mjs prepare --label imp-08-01-20261130`.
El paquete contiene 1.118 archivos, incluidas las seis fuentes ficticias.
El inventario técnico usado por IMP-07 identifica la versión de este primer ensayo
con 939 fuentes y SHA-256
`40eadf0d679be7d706f4b2ecb664ee505b67c382d3fbb82e3c895cf0c3474f32`.
El manifiesto tiene SHA-256
`0f309aa7ea060e9c8e39b9cbc29eba3ef4794e44fc4c016f805849727e7bc7eb`,
y el inventario de ese paquete, que incluye documentación,
`bde2414548580e21c73d9437e9e2f6fd44cd8686fcadaafca4e4c9537647435d`.
La huella del lockfile es
`3eee9276fd95b0cfe182475e2464d8d4759b46fb591daeedadd15b5ceda5c15d`.
Contiene 30 migraciones hasta `20261129192952_practice_local_vm_host_slots.sql`.

Se ejecutaron `restore --candidate … --target … --expect …` y
`verify --candidate … --tree … --expect …` con ese manifiesto. Ambos dieron
`verified-source-only` en `%TEMP%/alunza-imp0801-20261130`, fuera del árbol
de desarrollo. La copia empezó sin dependencias, builds ni directorio privado.
En el motor Docker del portátil no había contenedores ni volúmenes de
`alunza-edu-laboratorio-reproduction`. La DEMO habitual tenía Supabase
activo y su controlador web/API figuraba `STOPPED`.

En la copia, `npm ci --no-audit --no-fund` instaló 916 paquetes del lockfile.
Se reutilizaron el runtime fijado, la caché de npm y las imágenes disponibles
en Docker Desktop. `npm run local:doctor` informó Node 24.21.0, npm 11.19.0
(script de activación), Supabase CLI 2.101.0, Docker 29.7.2 y Compose 5.3.1.
`npm run runner:doctor` aprobó la imagen local
`sha256:99d10926b38fb77cb4ad2f5b99f94905b597ed5649402279937ae1e25ac3c191`
y comprobó el retiro de la cápsula.

La copia rechazó `npm run local:start -- --profile reproduction` antes
de su preparación con `LOCAL_PREPARE_REQUIRED`. El checkout habitual rechazó
`npm run local:prepare -- --profile reproduction` con `LOCAL_DEMO_BUILD_SHARED`
antes de preparar servicios. El chequeo offline
`npm run preprod:check -- infra/preproduction/manifest.example.json`
devolvió código 2 con la plantilla desactivada. Sus operaciones permitidas
constituyen una lista vacía. El informe registra `remoteExecuted: false`.

## Recorrido de los tres roles

En la copia, los siguientes comandos emplearon `-- --profile reproduction`.

| Comando                                        | Observación                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run local:prepare`                        | `PREPARED` y `seededNow: true`. Supabase aplicó las 30 migraciones. PostgreSQL contenía 2 organizaciones, 12 perfiles, 3 clases y 10 ejercicios. Las fuentes documentales se incorporan durante el recorrido docente.                                                                                                                                   |
| `npm run local:start` y `npm run local:status` | `LOCAL_READY` y posteriormente `READY`, con web en 3360 y API en 4360 saludables.                                                                                                                                                                                                                                                                       |
| `npm run local:check`                          | 13 controles HTTP aprobados. La publicación docente quedó accesible al estudiante. RUN produjo `SUCCESS`, `FAILED_TEST` y `TIMEOUT`; tres envíos fallidos y el reintento correcto quedaron visibles para estudiante y profesor. La ayuda TEST citó un archivo descargable. Se comprobaron revisión docente, auditoría, avance y denegaciones de acceso. |
| `npm run test:artifacts`                       | El escáner inspeccionó 45 archivos públicos con las credenciales privadas y la clave de firma generadas para esta copia. Cero coincidencias.                                                                                                                                                                                                            |
| `npm run local:stop` y `npm run local:status`  | `STOPPED`, con ambos consumidores detenidos y los volúmenes conservados.                                                                                                                                                                                                                                                                                |
| `npm run local:prepare` por segunda vez        | `PREPARED` y `seededNow: false`. Tras reiniciar Supabase siguieron presentes los 6 documentos y 4 intentos. Se contrastaron los 1.118 archivos de la copia con el manifiesto después de las compilaciones. Todos conservaron sus bytes.                                                                                                                 |

El informe privado `three-role-smoke-1796031514937.json` en
`.local/evidence/local-reproduction/` de la copia tiene SHA-256
`47b43640592cb871290092886e05c70a9d21f524c70d205cae4332910417b1ac`.
La lectura independiente con `docker exec supabase_db_alunza-edu-laboratorio-reproduction psql`
contó 2 administradores, 2 profesores, 8 estudiantes, 2 documentos en cada una
de las 3 clases y 4 intentos. Los datos proceden de los fixtures versionados.

Se invocaron `validatePublicEnvironment` y `loadConfig` desde Node con un
marcador ficticio como clave pública y como URL de base de datos inválidas.
En ambos casos se comprobó que el error identificaba la variable y omitía
el valor. Docker informó bindings `0.0.0.0` y `::` para Supabase.
El ensayo usó loopback. El alcance del firewall del Lenovo queda sin verificar.

## Lectura tras el reinicio y Compose

Con el Supabase de la segunda preparación en marcha, se ejecutó
`npm run compose:up -- --profile reproduction` en la copia. Compose compiló
y arrancó el proyecto `alunza-edu-laboratorio-reproduction-apps`.
Ambos contenedores alcanzaron `healthy`. Las consultas con `Invoke-WebRequest`
a `http://127.0.0.1:4360/health/ready` y `http://127.0.0.1:3360/acceso`
devolvieron HTTP 200. `docker image inspect` identificó las imágenes locales.

| Componente | ID de imagen local                                                        |
| ---------- | ------------------------------------------------------------------------- |
| API        | `sha256:204f57075e6b2fa37dcf1b9bf7c2ed1e8c4e23cd1128fe2f76284db9b2bce63e` |
| Web        | `sha256:a457f01910ec1357939119dfc2e78bc094ff1366f9fbea4fbdb8a186361ba923` |

`npm run local:check -- --profile reproduction --read-only` aprobó seis
controles sobre la API en Compose. Recuperó los mismos cuatro intentos, el
avance 1/1, la fuente de la ayuda, la revisión de la señal y la auditoría.
El informe `three-role-read-only-1796031730236.json` identifica la misma
historia que el de creación y tiene SHA-256
`746111cabef3fc569db18aa0e01e0ef99764e2f89dab8327ec32ec5b6e3b3bf3`.
RUN y SUBMIT se ejercitaron en el perfil nativo con el ejecutor Docker.

Chrome 158.0.8127.37 abrió tres sesiones en Compose con el mismo `runId`.
La estudiante vio el avance 1/1 y los cuatro intentos, el profesor consultó esos
mismos intentos y administración encontró el evento original de exportación.
El invocador local `node .local/imp-08-01-browser/run.mjs --run` reutilizó
[las tres pruebas de lectura](../../tests/e2e/local-recovery/roles.cy.ts)
con los orígenes del ensayo y bloqueó peticiones de escritura a la API.
El recibo `browser-b5bff648-a1d2-4c2a-bc83-e76732c1796e.json` tiene
SHA-256 `0f8547dd1fa8d4503c5ea75ce47ad78a46d139e5336a6eeddaf33dc2980140cc`.

Después de `compose:down` se creó exclusivamente en la copia de prueba un
lock con un PID cuyo proceso ya había terminado. `local:status` informó
`STALE_OWNER`, `local:recover` archivó ese lock con `LOCK_RECOVERED` y repetir
la recuperación devolvió `NO_LOCK`. El arranque nativo volvió a `READY`.
La relectura volvió a aprobar los seis controles y `local:stop` detuvo el
perfil. Esta recuperación cubre la interrupción del controlador. El rollback
y la restauración integral en destino pertenecen a IMP-08.04.

## Corrección del arranque por defecto

La revisión del primer ensayo detectó que otra copia, al omitir el perfil,
podía usar el identificador Docker de la DEMO habitual. El candidato final
comprueba el runtime privado local y la presencia previa de los volúmenes o
del contenedor de base de datos antes de preparar o parar DEMO. Un
`config.toml` copiado es insuficiente para operar esos datos.

Para repetir el arranque desde cero se detuvo el primer ensayo y se retiraron
únicamente sus dos volúmenes y su red. Se comprobaron los nombres, las
etiquetas, el propietario y la ausencia de contenedores conectados antes de
ejecutar `docker volume rm` y `docker network rm` sobre esos tres recursos.
Los recibos del primer ensayo siguen en su copia. La captura, restauración y
verificación del segundo paquete usaron `scripts/runner-candidate.mjs` y
el SHA-256 del manifiesto indicado al comienzo.

En la segunda copia se instaló con `npm ci --no-audit --no-fund` (916
paquetes). Antes de crear el perfil independiente, `npm run local:prepare`
y `npm run local:stop` sin perfil devolvieron código 1 y
`LOCAL_DEMO_RUNTIME_REQUIRED`. Se compararon cinco archivos propios de la
DEMO habitual (runtime, marcadores de seed y preparación, firma y configuración
Supabase). Sus huellas coincidieron antes y después de ambos rechazos.
Las únicas diferencias técnicas entre los paquetes del primer y segundo ensayo
están en `scripts/local-workspace.mjs` y su prueba focal.

## Comprobaciones del candidato final

Con los mandatos de preparación, arranque y parada de la guía, el primer
`local:prepare` informó `seededNow: true` y el posterior al reinicio,
`seededNow: false`. `local:status` confirmó la disponibilidad de web y API.
`test:artifacts` examinó 45 archivos públicos. El control HTTP del perfil
nativo aprobó 13 comprobaciones; la relectura sobre Compose aprobó seis.
Ambos recibos identifican la historia `dc8641ee-5a6f-417e-9bbc-0e4bf9e43c2d`.

| Recibo de la copia final                                                          | SHA-256                                                            |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `three-role-smoke-1796032415244.json`                                             | `51aa0b51a225ff0885eb2184b6ac98bc7b2e5a2d3188244daf33b43ef5b7fa9d` |
| `three-role-read-only-1796032497395.json`                                         | `a95a79ea42f05a491c59165b85da5d7f67ecdfbaf954afd9e6a3ed05d6277c19` |
| `three-role-read-only-1796032569340.json` (nativo, tras recuperar el controlador) | `53fba4c563ebd764ef32e831b86636882eb10f58eb41ffb8c95f10df11a5d80c` |

La consulta SQL en la segunda preparación contó 30 migraciones, 2 organizaciones,
2 administradores, 2 profesores, 8 estudiantes, 3 clases, 10 ejercicios, 6
documentos (2 por clase) y 4 intentos. La web en Compose y la disponibilidad de
la API devolvieron HTTP 200. Los ID locales de las imágenes fueron
`sha256:728b6006415321ac10f6c3a7b905c038f665c75e0157a486f541d29fd1baa509`
(API) y `sha256:3ca995f7f7635171121c0c10d66366bdd75bcca81c262250cbf9b29f2a936c0b`
(web).

En Chrome 158.0.8127.37, `node .local/imp-08-01-browser-final/run.mjs --run`
aprobó las tres lecturas sobre la historia del candidato final a las 06:55
(Santiago). El recibo conservado en `.local/imp-08-01-browser-final/` es
`browser-361a936d-434d-42de-b632-02a6fef979b8.json`, SHA-256
`371dbce44b2939a402899351dbd5f2a8d6fd3193fcd348fc141ef1d7aef96e38`.
Tras compilar, los 1.119 archivos de la copia seguían coincidiendo con el
manifiesto. El paquete y los informes locales quedan disponibles para revisión.

`compose:down` retiró los consumidores del ensayo. Con un lock ficticio
de propietario terminado, `local:status`, `local:recover` y su repetición
devolvieron `STALE_OWNER`, `LOCK_RECOVERED` y `NO_LOCK`. Se reinició el
perfil nativo y pasaron de nuevo las seis relecturas. El estado final fue
`STOPPED` y `prepared: true`. Se conservaron los dos volúmenes del candidato
final y su copia privada. Los 45 contenedores activos al inicio conservaron
sus nombres e identificadores, y los cinco archivos comprobados de la DEMO
habitual conservaron sus huellas.

En la copia limpia, la primera ejecución de `npm run typecheck` rechazó la
ausencia de las tres variables públicas de Next.js. Se repitió con la URL de
API, la URL de Auth, la clave publicable del perfil y el selector del build
DEMO. Pasaron los tipos de los workspaces y del arnés E2E. La guía incluye
estos pasos. El primer `npm run test:preproduction` en el checkout de trabajo,
durante la instalación de la primera copia, registró 1.365 pruebas aprobadas
y siete fallos por timeout en tres suites. Se conservó ese resultado al
repetir el control completo sobre la versión final.

El candidato final pasó `npm run lint` y
`npm run test:preproduction -- --json --outputFile=.local/imp0801-pruebas-finales.json`
con **73/73 suites y 1.376/1.376 pruebas**, incluidos los rechazos de destino
y la recuperación. La repetición mantuvo los timeouts originales. Pasó
`npm run format:check`. El control offline `npm run quality:coverage`
conserva las 163 entradas y la cobertura parcial de RNF-POR-01.

## Despliegue y revisión pendiente

Los servicios usados corresponden al Lenovo. La generación y los embeddings
usaron el proveedor TEST. No hubo publicación, migración remota, uso del Ryzen
ni llamadas a Azure OpenAI o Vercel Sandbox en este incremento. El despliegue
institucional/productivo sigue pendiente y no corresponde atribuir gasto
observado, RPO/RTO, CI integral ni aceptación a este ensayo.

Para la revisión cruzada, otro integrante puede levantar la copia final desde
su ruta con `npm run local:start -- --profile reproduction`, cotejar por rol
los intentos, la fuente y el avance con los manuales y registrar el manifiesto
que revisó. Para ensayar desde cero en otro equipo, puede restaurar ese paquete
en un directorio nuevo con Docker y seguir la guía. Siguen pendientes el
recorrido humano completo de publicación y envío desde el navegador y la
aceptación docente. El siguiente incremento ordenado es **IMP-08.02**, demo
canónica y guion verificable.
