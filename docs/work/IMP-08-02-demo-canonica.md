# IMP-08.02 · Demo canónica de Programación I

El objetivo del ensayo es repetir la carga del conjunto ficticio en una base
desechable, verificar sus relaciones y recorrer los tres roles usando ese mismo
conjunto. El [guion para el instituto](../guides/demo-canonica-local.md)
contiene los comandos y las acciones de presentación en el navegador.

## Alcance y procedencia

Alunza `0.0.1`, rama `codex/imp-06-07-integration`, base Git
`a265b95c68d8b55f93a81756f01752de19985c70`, con cambios locales.
El [informe de IMP-07](IMP-07-coverage.md) identificó dos brechas técnicas
en RNF-POR-02 y ORG-005. Faltaban una entrada reproducible que repitiera la
carga y una prueba de aislamiento sobre el conjunto canónico. Los resultados
de [IMP-08.01](IMP-08-01-reproduccion-local.md) corresponden a su propia
versión y a la historia recuperada tras reiniciar el perfil de reproducción.

La huella técnica de IMP-07 coincidió antes y después de ejecutar el
candidato con cambios locales. El inventario de **943 fuentes** tiene SHA-256
`43df4fc29feb96ebf63e633c79897280452405641471320afc7cd2d3ea64b88a`.
La copia de ensayo se obtuvo con `node scripts/runner-candidate.mjs prepare
--label imp-08-02-ensayo-20261130`. Su manifiesto fija 1.125 archivos con
SHA-256 `066a94b2e3dee50064a972d3b3b6e1bd1d17f7c07f4b598a64424d393792a7a6`.
Incluye las fuentes y los documentos disponibles en el momento de la captura.

La autorización vigente es la entrega local para el instituto con cuentas y
material ficticios. El ensayo usa NestJS como única API de dominio, Supabase
local y Docker. Generación y embeddings usan TEST. Se mantienen los destinos
de producción de AD-ARQ-001 y Azure OpenAI de AD-IA-001. Las campañas
remotas históricas tienen destinos y condiciones propios.

## Corpus y reloj

El [manifiesto de materiales](../../fixtures/demo/materials.mjs) vincula dos
fuentes a cada clase. Los seis originales pertenecen al candidato. Las
fuentes de texto usan LF y los PDF conservan sus bytes binarios. La API asigna
ID a las fuentes y versiones al crearlas. Para comparar cargas dentro de un
ensayo se usan los mismos ID. Entre bases recién creadas se comparan las
claves del manifiesto, las relaciones y los bytes originales.

El lote `demo-scenarios-1` usa el estudiante de B1 y la versión canónica de
«Sumar dos números». Sus ocho intentos ficticios cubren `SUCCESS`,
`SYNTAX_ERROR`, `RUNTIME_ERROR`, `FAILED_TEST`, `TIMEOUT` y `UNKNOWN`.
El 22/11/2026 a las 12:00 UTC, el evaluador DEC005_V1 alcanza el límite de
siete días de inactividad y selecciona los últimos tres envíos fallidos para
error repetido y estancamiento. El recibo del profesor B a las 12:01 UTC lleva
la etiqueta `RECORDED_FIXTURE`. El reloj solo afecta a las entradas del ensayo.

En la ayuda controlada, el arnés parte del octavo registro, con `FAILED_TEST`.
Una búsqueda vacía produce `NO_EVIDENCE`. El fallo del generador de prueba
produce `PROVIDER_UNAVAILABLE`. Al restablecerlo se obtiene `SUPPORTED` con
una cita del apartado «Diferenciar resultado y ejecución» de
[`b1-errores.md`](../../fixtures/demo/materials/b1-errores.md).
Se comprueban el contrato de cinco campos, las referencias y el historial
original en memoria. Estos escenarios se muestran como **ejemplos pregrabados**
en la defensa. El recibo HTTP de A1 identifica la pista y la revisión docente
efectivamente persistidas en la base del ensayo.

## Doble seed y recorrido HTTP

Con `npm run local:verify:demo` en el checkout, el primer ciclo
(`3ce73206-4410-4d91-aad7-d8fddb9750b2`) se detuvo en la puerta de salud de
la API antes del doble seed. La prueba diagnóstica alcanzó HTTP 200 al volver
a arrancar con la configuración del ensayo. Se conservaron las fases saneadas
de arranque en el verificador y se mantuvo el plazo de la sonda.

El ciclo completo `232e0f1b-3304-4166-9dd7-979ec3a8facc` terminó con
código 0. Antes de la primera carga académica había cero clases y cero
fuentes. El arnés compartido ya había inicializado las seis identidades de
fundación. Cada pasada ejecutó el seed con las doce cuentas y subió los seis
documentos por la API autenticada, reutilizando las mismas claves de operación.

| Observación en la base desechable   | Primera y segunda carga                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Organizaciones y roles activos      | 2 organizaciones, con 1 administrador, 1 profesor y 4 estudiantes en cada una                            |
| Clases y matrículas                 | A1 con 2 estudiantes, A2 con 2 y B1 con 4                                                                |
| Ejercicios y actividades            | 5 ejercicios JavaScript por institución, 3 actividades de cada estado y 18 asignaciones en total         |
| Documentos y Storage                | 2 por clase, 6 fuentes indexadas, 6 fragmentos y 6 originales descargados con el SHA-256 de sus archivos |
| Relaciones e identidades comparadas | `44851a07df4bc4d59e816d387d1947ac2020057ea0d157414a225d770043a894` en las dos pasadas                    |

Después de esa comparación, el profesor A publicó una actividad adicional.
Sobre ella pasaron 13 controles HTTP y la variante de permisos.

- Docker devolvió `SUCCESS`, `FAILED_TEST` y `TIMEOUT` en práctica. Los tres
  envíos fallidos y la corrección con `SUCCESS` persistieron como cuatro
  intentos. Estudiante y profesor los releyeron. El progreso 1/1 señaló el
  intento correcto como su fundamento.
- El estudiante recibió y abrió una pista `SUPPORTED` de TEST. El documento
  descargado coincidió con `a1-condiciones.txt`, SHA-256
  `1f525330de536e20dbcb576651721e335702e73e70f5b799d6264ef0c9f9f37e`.
  El profesor recuperó el mismo contenido desde el detalle autorizado.
- Las dos confirmaciones con un código vigente dejaron una sola matrícula en
  A1. El segundo pedido de revisión de `REPEATED_ERROR` conservó al profesor A
  y la fecha original `2026-11-30T18:30:16.870190Z`. Administración descargó
  el CSV filtrado por el ID de la señal y se verificó el evento de auditoría.
- Cuatro operaciones fuera de rol o de organización devolvieron 404 sin datos.
  Para retirar temporalmente A2 al profesor A se usó al profesor B del propio
  fixture como suplente, con membresía temporal en A. El esquema exige un
  docente activo por clase. El tablero A2 respondió 200, 404 y 200 con el
  mismo JWT antes, durante y después de la reasignación. A1 siguió en 200.
  El ensayo restituyó la asignación y retiró la membresía temporal de B.

El recibo privado `.local/evidence/imp-08-02/232e0f1b-3304-4166-9dd7-979ec3a8facc/verification.json`
tiene SHA-256 `04843953be97821f71750df70b9d2ea21ee6e757a51ff154d1a569f2c79ac370`.
Los clientes usaron loopback. Docker publicó el puerto de PostgreSQL 21422 en
`0.0.0.0` y `::` durante el ensayo. El cortafuegos del anfitrión quedó sin
verificar. El arnés detuvo los servicios del proyecto SUBMIT al terminar.

## Reproducción desde el paquete

Con el primer ensayo detenido, se ejecutó esta secuencia desde el checkout.
El destino de restauración estaba libre. La copia solo contenía las fuentes
del manifiesto al verificarse por primera vez.

```powershell
. ./scripts/use-node.ps1
$paquete = '.local/candidates/imp-08-02-ensayo-20261130'
$copia = Join-Path $env:TEMP 'alunza-imp0802-ensayo-20261130'
$huella = '066a94b2e3dee50064a972d3b3b6e1bd1d17f7c07f4b598a64424d393792a7a6'
node scripts/runner-candidate.mjs restore --candidate $paquete --target $copia --expect $huella
node scripts/runner-candidate.mjs verify --candidate $paquete --tree $copia --expect $huella
Set-Location -LiteralPath $copia
npm ci --offline --no-audit --no-fund
npm run local:verify:demo
```

La restauración y la verificación devolvieron `verified-source-only`. npm
instaló 916 paquetes del lockfile desde la caché. La copia sin `.git` usa el
manifiesto externo como identificación. Después del ensayo se cotejaron por
SHA-256 sus 1.125 archivos inventariados y coincidieron todos.

El ciclo `23d553cb-9f78-47af-88a6-f3bf7991cdcb` terminó con código 0 en la
copia. Reconstruyó el proyecto SUBMIT, repitió la carga completa y conservó
los mismos conteos y relaciones en ambas pasadas, con huella interna
`292bd964ffe30aa4fe81f1f5babc4843a893cdfc10d9b165041c8491dbc84e66`.
Pasaron de nuevo los 13 controles HTTP y la variante de clase reasignada.
El archivo citado volvió a ser `a1-condiciones.txt` con los mismos bytes.
Dentro de esa copia, el recibo
`.local/evidence/imp-08-02/23d553cb-9f78-47af-88a6-f3bf7991cdcb/verification.json`
tiene SHA-256 `c8a58866634c5affa055d4b81e92779a0bc0d4045544d43a6431d308b0ed2260`.

## Controles complementarios

Los comandos del Lenovo se ejecutaron después de `. ./scripts/use-node.ps1`,
con Node 24.21.0 y npm 11.19.0.

| Comando ejecutado                                                                                                   | Resultado observado                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run runner:doctor`                                                                                             | Docker 29.7.2 en Linux, imagen `sha256:99d10926b38fb77cb4ad2f5b99f94905b597ed5649402279937ae1e25ac3c191`, cápsula de comprobación retirada.                                                |
| `node scripts/demo-scenarios.mjs`                                                                                   | Tras compilar los módulos del proyecto, dos evaluaciones del mismo lote devolvieron el mismo JSON serializado, SHA-256 `34f6933f62695dc96a4db4a1aed8e537c4e20bd60f449ebf75cc1ade8c76bcc8`. |
| `npm run test -w @alunza/api -- --runTestsByPath src/audit/audit-export.spec.ts`                                    | 27 pruebas aprobadas de CSV y exportación, incluidos prefijos de fórmula convertidos en texto literal y recuperación de la exportación.                                                    |
| `npm run test -w @alunza/web -- --runTestsByPath test/signal-review-operation.test.mjs test/attempt-state.test.mjs` | 13 pruebas aprobadas sobre recuperación de solicitudes y revisión. El primer intento con `node --test` terminó antes de ejecutar las aserciones porque estos archivos requieren Jest.      |
| `npm run test:preproduction -- --runTestsByPath tests/preproduction/local-demo-check.test.mjs`                      | Nueve pruebas aprobadas en la primera verificación focal, incluidas las barreras entre el destino desechable y la DEMO persistente.                                                        |

Para el control conjunto se ejecutó el siguiente comando desde el checkout.
La primera pasada detectó que el SHA-256 de esta bitácora en la matriz de
IMP-07 correspondía a su redacción anterior. Pasaron 132 de 133 pruebas.
Al incorporar los resultados de la copia se actualizó la referencia de la
matriz y se repitió el control con ambas piezas sincronizadas.

```powershell
npm run test:preproduction -- --runTestsByPath tests/preproduction/local-demo-check.test.mjs tests/preproduction/local-verification.test.mjs tests/preproduction/local-workspace.test.mjs tests/preproduction/quality-coverage.test.mjs tests/preproduction/runner-candidate.test.mjs
```

La repetición pasó las cinco suites y sus **133 pruebas**. Pasaron
`npm run lint` y `npm run format:check`. El control `npm run quality:coverage`
devolvió `consistent` con cero errores para las 163 entradas, 92 de los
108 escenarios HU con comprobaciones completas y 16 con comprobaciones
parciales. RNF-POR-02 y ORG-005 enlazan este ensayo. La CI integral y la
aceptación del producto son comprobaciones separadas.

## Entrega y revisión pendiente

El ensayo técnico se hizo en el Lenovo. El perfil desechable ejercitó el
servicio a través de HTTP. Las interacciones de navegador descritas en el
guion quedan para que las realice otra persona, incluidas las cancelaciones
y la confirmación de los mensajes que ve cada rol.

Para la revisión del instituto, se propone que un integrante reproduzca el
candidato con `npm run local:verify:demo` y otro siga el guion en la DEMO con
los tres perfiles de navegador. Deben registrar el manifiesto, el paso y lo
que observan. Corresponde al profesor valorar la pertinencia de la pista y
sus fuentes. La aceptación CAPSTONE sigue pendiente.

El incremento termina en el equipo local. No se publicó una release, no se
aprovisionaron recursos y no se ejecutaron migraciones remotas ni llamadas a
Azure OpenAI o Vercel Sandbox. El siguiente trabajo del plan es **IMP-08.03**,
inventario de configuración por entorno, observabilidad y controles de
operación. La promoción y el ensayo de rollback en destino tienen sus propios
incrementos.
