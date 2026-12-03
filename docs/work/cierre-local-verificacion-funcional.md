# Verificación funcional del candidato local

La matriz IMP-07 conserva el corte que se auditó originalmente. Este registro relaciona once escenarios y seis recorridos con las comprobaciones ampliadas para la entrega local. Una prueba escrita cuenta como ejecutada únicamente cuando existe un resultado observado para el candidato.

## Escenarios

| Escenario          | Qué se comprueba                                                                                                                                                                   | Prueba                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ALZ-HU-001-E4      | La solicitud de la cuenta deshabilitada recibe un 403 y deja un único registro de acceso con su identificador y campos públicos.                                                   | `tests/integration/foundation.test.cjs`, `scripts/integration.mjs` |
| ALZ-HU-005-E3      | Un docente sin asignación y un estudiante reciben el rechazo al gestionar la publicación. Se releen el estado, los eventos exitosos y los intentos.                                | `tests/integration/zzz-academic-adversarial.test.cjs`              |
| ALZ-HU-006-E2      | Cargar un archivo válido con el título vacío u omitido devuelve el error de campo y conserva los totales de fuentes, trabajos y generaciones.                                      | `tests/integration/zzzzzz-materials.test.cjs`                      |
| ALZ-HU-007-E4      | Antes de la publicación, el estudiante matriculado ve el estado vacío de la clase y el progreso sin evidencia.                                                                     | `tests/e2e/academic.cy.ts`, caso IMP02-02                          |
| ALZ-HU-011-E2 y E3 | Se comprueba un identificador mal formado y se comparan las respuestas por un intento inexistente y otro fuera de alcance.                                                         | `tests/integration/zzzzz-submissions.test.cjs`                     |
| ALZ-HU-020-E1      | La creación, edición y archivo dejan los tres eventos esperados con actor, entidad y hora del servidor. La repetición conserva el resultado.                                       | `tests/integration/identity.test.cjs`                              |
| ALZ-HU-020-E4      | El archivo de una organización que tiene dependencias devuelve los motivos y conserva el material, sus versiones y su índice.                                                      | `tests/integration/zzzzzz-materials.test.cjs`                      |
| ALZ-HU-021-E2      | Un rol inválido en una invitación o cambio de membresía deja intactos ambos registros.                                                                                             | `tests/integration/identity.test.cjs`                              |
| ALZ-HU-025-E1      | Entre ocho fragmentos permitidos y nueve fuera de ámbito, la consulta real devuelve los cinco permitidos más próximos en el orden esperado. El proveedor Azure se verifica aparte. | `supabase/tests/008_materials.test.sql`                            |
| ALZ-HU-025-E4      | Al denegar la lectura de contenido se registra la operación en una organización activa del actor y se conserva el material.                                                        | `tests/integration/zzzzzz-materials.test.cjs`                      |

## Recorridos

| Recorrido | Comprobación ampliada                                                                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E2E-01    | IMP02-02 enlaza publicación, ejercicio y versión, dos intentos, progreso y lectura docente sobre la misma actividad. La preparación de la organización, matrícula y ejercicios usa la API.                                      |
| E2E-02    | La suite de ayuda carga material, obtiene una cita autorizada, recupera sus bytes y guarda un nuevo intento correcto. Relee el diagnóstico original después del reintento. Usa el proveedor TEST.                               |
| E2E-03    | La suite de ayuda vuelve a leer el código y el resultado técnico guardados durante la degradación y repetición de la ayuda. Usa fallos controlados del proveedor TEST.                                                          |
| E2E-04    | La suite de gobierno comprueba las respuestas por permisos de tres roles mediante solicitudes ordinarias sobre recursos de otra organización. Se complementa con los casos de alcance por clase, Storage y RLS del repositorio. |
| E2E-05    | La suite de señales procesa observaciones reales con reglas de inactividad, estancamiento y error repetido. Reproduce el umbral de inactividad en memoria con una ventana controlada y comprueba la revisión repetida por HTTP. |
| E2E-06    | La suite de envíos modifica el ejercicio fuente, admite dos soluciones legítimas sobre la versión publicada, cierra la actividad y comprueba la relectura y repetición del envío admitido.                                      |

## Verificaciones observadas

Las siete pruebas focalizadas de `tests/preproduction/local-verification.test.mjs` pasaron en el árbol de trabajo. Comprueban el proyecto, directorio, configuración local y rechazo de proyectos distintos para las pruebas que escriben datos. Pasaron los 24 casos unitarios de API y repositorio de materiales seleccionados, el análisis estático de los archivos modificados y la comprobación de tipos de Cypress.

Los 272 casos de las cinco suites de inactividad, estancamiento, error repetido, procesamiento y revisión pasaron con Node 24.21.0. Incluyen comparaciones antes, en y después de los límites de las reglas.

En la primera ejecución diagnóstica, el 2 de diciembre, aprobaron 259 de 267 casos HTTP. Tres agotaron el límite de 20 segundos por caso, dos consultas de estado devolvieron 503 y tres pruebas de señales observaron menos episodios de los esperados. El arnés detuvo la ejecución antes de pgTAP. El corte de esta ejecución precede a la migración del 2 de diciembre y a la actualización del lector de cgroup.

La comprobación directa de la traza de ese corte encontró un marcador de la cuenta deshabilitada y exactamente un registro HTTP 403 para la misma solicitud `GET /api/v1/me`. Contenía los ocho campos permitidos. La copia local saneada de la traza se conservó en `.local/evidence/entrega-funcional/http-diagnostico-20261202T112055Z.log`.

En el perfil de entrega, la prueba de concurrencia de revisión inspecciona el bloqueo instalado y observa dos operaciones reales con una transacción retenida. El control histórico que sustituye temporalmente la función de revisión queda en el perfil histórico.

En el perfil `alunza-edu-laboratorio-verification`, los 27 archivos pgTAP aprobaron sus 1.813 aserciones con las migraciones actualizadas. Incluyen la ordenación y el límite a los cinco fragmentos autorizados de ALZ-HU-025-E1. El SHA-256 de los nombres y contenidos de las migraciones y pruebas SQL copiadas es `e8cafaab5dbc42f3f77d195bd0650cf01057d5652f561991c83939371cea7025`. El recibo se encuentra en `.local/reports/imp-07/local-functional-pgtap.json`, ejecución `06e94713-1811-4596-a8a1-af2be9ac4182`.

En la misma ejecución, 17 de 22 casos HTTP seleccionados pasaron. Aprobaron la cita y reintento sobre el mismo intento, los seis modos de degradación del proveedor TEST, los permisos entre organizaciones y la prueba E17 de señales. Tres casos de SUBMIT fallaron al iniciar sesión con un estudiante que antes preparaba otra suite. Se corrigió la preparación independiente. Otro caso de señales recibió UNKNOWN al terminar la ejecución de una solución y una revisión concurrente agotó su plazo de prueba. El recibo nominal figura en `.local/reports/imp-07/local-functional-http.json`.

El primer intento de Cypress en la copia de las 08:42 ejecutó ocho casos académicos. Pasaron siete. IMP02-02 falló al intentar vaciar el editor usando el resultado de una aserción de atributos y se corrigió la selección del elemento. Chrome 158.0.8127.91 y Cypress 16.0.0 detuvieron el proceso al pasar al segundo archivo. El digest de las fuentes al inicio fue `81702ecd6f4671151882b4c986af63b684b80cbafcc91290f9b55b98cdf87f50`. Cypress documenta ese error de transición y la corrección en 16.3.0. [Documentación de Cypress](https://docs.cypress.io/app/references/error-messages#-is-not-a-valid-url)

Una segunda ejecución completa en una copia fija aprobó 263 de 267 casos HTTP, con 19 de 21 archivos aprobados y 1.334,884 s de ejecución de Jest. Los 27 archivos pgTAP volvieron a aprobar sus 1.813 aserciones en 135 s. En esa copia se verificó después de la ejecución el mismo SHA-256 de las 972 fuentes que al empezar, `a5ab2321e0d6ca6b859ac90f8c7df4543e3e80d95192ed63402181a7d695d842`. Los resultados nominales de HTTP se conservan en `.local/reports/entrega-funcional/20261202-u1-http-cases.json`; el resumen de HTTP y SQL se conserva en `.local/reports/entrega-funcional/20261202-u1-integration.json`.

Tres pruebas de ayuda recibieron HTTP 503 durante la preparación de sus documentos. Dos consultaban el estado de un documento y la otra iniciaba la carga. SIG-14 confirmó cuatro envíos y comprobó los episodios revisado y activo, pero su proceso auxiliar de reconstrucción terminó con código 1. Ese auxiliar seguía llamando al anterior método de cierre del pool. Se actualizaron los cinco consumidores de pruebas y de migraciones que instancian directamente el servicio de base de datos. El análisis estático y la comprobación del cierre idempotente pasaron. La repetición funcional debe confirmar el resultado.

La suite completa de Chrome 158 con Cypress 16.3.0 ejecutó los 125 casos definidos en el inventario. Aprobaron 118, fallaron siete y quedaron cero omitidos. IMP02-02 aprobó el recorrido E2E-01 completo, incluida la comparación docente de ambos intentos. La copia conservó la misma huella de 974 fuentes antes y después, `65bf5f7ada4a5f8acc4cafc7bb2ca5222de4f16b32dba8aba80642f677701bce`. La instalación utilizó la imagen local con etiqueta anterior `-2`. El comprobante `.local/reports/entrega-funcional/20261202-u2-cypress-full.json` tiene SHA-256 `21a7af453727b24b7ff02e3da05bd2ca3531a7378fdb13f487792afeed019c9c`.

Dos casos reprobaron solo el tiempo. La exportación entregó los 50 CSV íntegros de 10.000 filas, con p95 de 4.714,4 ms. El tablero devolvió las 50 vistas esperadas a concurrencia uno, con p95 de 10.374,4 ms. Cuatro casos de progreso (PHASE-01, 06, 07 y 08) agotaron el plazo de 15 s al esperar contenido de reglas, señales, tablero o progreso. En PHASE-06 el identificador visible en la página se correlacionó con una respuesta HTTP 503 al consultar el detalle de una señal. REVIEW-08 se detuvo al construir el lote ficticio de 51 episodios con SQLSTATE 23514. En otras mediciones de esta ejecución, el editor aprobó 20 muestras con p95 de 629 ms y la lectura de auditoría aprobó 50 con p95 de 587,3 ms.

En una base recién preparada, la suite de los tres roles aprobó sus 55 casos entre 13:13:06 y 13:24:47 UTC. Cada caso figura en `.local/reports/entrega-funcional/20261202-u2-cypress-roles.json`, SHA-256 `920e42f415dc97c79248d1e6f2613693fd6b2eb1a84cc799ed3ef95b2ae4b2b3`. La huella antes y después coincide con la de la suite completa. Los 55 casos forman parte de aquel inventario de 125.

La revisión V4 incluye el ejecutor local `imp-03-quickjs-3`, los cinco consumidores corregidos del cierre del pool y las 16 fuentes de la política `help-generation-request-4` identificadas antes de la nueva calibración. Su manifiesto `772fa8f94ea1bb34eadccd3674ef2bc892a494cd16357ac8e288596990920761` inventaría 1.173 archivos. Los cinco workspaces de npm resuelven dentro de esa copia. Se importaron los paquetes compilados de contratos, ejecución e IA y se cargó el módulo compilado que el entrypoint de pruebas usa para arrancar la API. Los comprobantes son `.local/reports/entrega-funcional/20261202-v4-workspace-source.json`, `20261202-v4-workspace-built.json` y `20261202-v4-runner-image.json`.

El primer arranque en frío de V4 agotó la espera de disponibilidad de la API durante la importación de módulos. El recibo `20261202-v4-first-start-failed.json` conserva ese intento. La repetición completa con el mismo plazo aprobó los 267 casos HTTP de 21 archivos, incluidos SIG-14 y las tres preparaciones de ayuda que habían fallado en U1. El resultado nominal de cada caso está en `.local/reports/entrega-funcional/20261202-v4-http-cases.json`, SHA-256 `522353c0f1cbe79a9c01793394a25676c64e824d288a65f0236f68bed9ffaf39`. Se verificaron los recorridos E2E-02 a E2E-06 con Auth, API, PostgreSQL, Storage y Docker locales y el proveedor de ayuda TEST.

En la misma corrida terminaron con éxito las 1.813 comprobaciones pgTAP de 27 archivos en 68 s, las ocho comprobaciones de concurrencia de las reservas y la recuperación tras detener y reiniciar PostgreSQL. La integración correlacionó el HTTP 403 de la cuenta deshabilitada con el registro seguro de la API y detuvo el perfil desechable. La huella funcional coincidió al inicio y al final, `79f3f869ab4a7bd51c6ec546eec7d89339109320d639040ec942769e501c71ef`. El resumen íntegro se conservó en `.local/reports/entrega-funcional/20261202-v4-integration.json`, SHA-256 `c09cb1d609f0821b0461d0fe3571def6fc3166fe4c38278ac37d9a311ae9b0b0`.

Una repetición específica en V4 conservó la salida nominal de pgTAP. Los 27 archivos y 1.813 aserciones volvieron a pasar en 14 s, con el mismo digest SQL `e8cafaab5dbc42f3f77d195bd0650cf01057d5652f561991c83939371cea7025`. La ejecución `252edc20-ad1b-4db4-8196-2f77402b4477` está registrada en `.local/reports/entrega-funcional/20261202-v4-pgtap.json` y el listado completo en `20261202-v4-pgtap.log` de la misma carpeta.

El protocolo prospectivo de calibración de cinco réplicas se añadió en V5, manifiesto `b2b104c6f920b9e0ac62d894dcb523f053380f55a87dab8ff42b3e70829ccbab`. Se compararon todas las rutas y SHA-256 de V4 y V5. Las 18 diferencias corresponden a calibración y evaluación de IA, sus contratos, mediciones, datos de validación, pruebas y guías o registros de entrega. La web, los controladores de producto, el ejecutor, las migraciones y los casos HTTP y Cypress de esta fase tienen los mismos bytes en V4 y V5.

V5 instaló sus 917 dependencias con el lockfile verificado y `npm ci --offline`. El primer intento de build con enlaces de dependencias externas había fallado al resolver Next en Turbopack. Tras la instalación privada, se comprobó la ubicación de los cinco workspaces, las importaciones compiladas, el binario de Cypress y el BUILD_ID del perfil de verificación. La suite completa ejecutó 125 casos de 18 archivos en Chrome 158.0.8127.91 con Cypress 16.3.0. Duró 35 min 17 s. Aprobaron 124 y un caso excedió el tiempo objetivo. No hubo casos omitidos. Las 977 fuentes funcionales conservaron la huella `87c8c6d48c845be8579c79a4dc08ef92d5d35d1e63f12b410fd5df7da6913203`. El inventario nominal se conserva en `.local/reports/entrega-funcional/20261202-v5-cypress-full.json`, SHA-256 `7c0375a866e4c759de921a949bc058962b0d065f41d22111c9d868f1cac6a49a`.

IMP02-02 aprobó en V5 y completa el recorrido E2E-01. Pasaron los cuatro casos PHASE que habían fallado en U2. REVIEW-08 completó sus dos lotes de 51 episodios distintos y las 50 revisiones medidas de cada lote. La observación de PostgreSQL durante V5 no reprodujo el SQLSTATE 23514 de U2. El registro de U2 permite localizarlo en la preparación del lote, aunque no identifica una restricción concreta.

| Pantalla u operación en V5              | p95 c1, ms | p95 c4, ms |
| --------------------------------------- | ---------: | ---------: |
| Abrir editor, 20 muestras               |        590 |            |
| Auditoría, 50 lecturas                  |      536,4 |            |
| Listar ejercicios del banco             |        483 |            |
| Consultar detalle del ejercicio         |      719,6 |            |
| Tablero docente con dos estudiantes     |        738 |    1.153,4 |
| Tablero docente de capacidad            |    1.396,3 |    2.327,6 |
| Progreso del estudiante de capacidad    |      731,1 |      933,5 |
| Reglas de capacidad                     |      491,1 |      754,4 |
| Detalle individual para el docente      |      621,9 |    1.173,5 |
| Confirmar la revisión de una señal      |      212,7 |      350,7 |
| Generar y descargar CSV de 10.000 filas |    3.178,8 |            |

Salvo el editor, cada celda representa 50 acciones cálidas. Los perfiles c4 de pantalla usan un navegador y tres clientes de fondo según el caso. El único fallo de V5 fue el umbral de 3.000 ms de IMP06-AUDIT-EXPORT-08. La primera navegación midió 2.583 ms y las siguientes 50 descargaron archivos íntegros de 10.000 filas autorizadas sobre una población que incluía otras 1.000 filas ajenas. En la ventana de medición, Nest registró p95 de 925 ms para generar, 395 ms para enviar el contenido y 48 ms para leer metadatos. El desglose se conserva en `.local/reports/entrega-funcional/20261202-v5-csv-ui-breakdown.json`.

Se ejecutaron por separado seis arneses de rendimiento de la API en V5. Aprobaron 37 perfiles cálidos de 50 muestras, además de 82 primeras peticiones medidas tras el reinicio de la API. Las 1.932 respuestas cumplieron sus comprobaciones funcionales. La tabla muestra los p95 cálidos. El detalle de iniciación en frío, resultados por superficie y SHA-256 de cada arnés figura en `.local/reports/entrega-funcional/20261202-v5-api-summary.json`.

| API en V5                                     |                p95 c1, ms | p95 c4, ms |
| --------------------------------------------- | ------------------------: | ---------: |
| Progreso de capacidad                         |                      56,6 |       88,7 |
| Tablero de capacidad                          |                     117,3 |      212,1 |
| Reglas de capacidad                           |                      27,2 |       39,0 |
| Tablero con dos estudiantes                   |                      40,2 |       52,1 |
| Primera revisión de señal                     |                     104,9 |      113,3 |
| Repetir la revisión                           |                      39,0 |       54,7 |
| Auditoría, primera página / segunda / filtros |        28,8 / 29,9 / 20,1 |            |
| Detalle del estudiante, nueve superficies     |                 17,5–75,5 | 25,4–117,5 |
| Banco, lista / detalle / versiones / usos     | 25,1 / 20,3 / 21,4 / 18,8 |            |

La API de revisión operó sobre 105 episodios distintos. Se verificaron 105 filas de revisión y 105 eventos de auditoría. El observador local de PostgreSQL terminó con cero errores SQLSTATE 23514 durante la preparación y medición.

## Repetición de exportación en V6

El manifiesto V6 `ceda97049c62248d32356bd9cdb4bd3a13b978e2fa4b9066665ecc94a54a62ce` inventaría 1.174 archivos. La comparación con V5 encontró cuatro cambios en el código de exportación de auditoría, ocho cambios de documentación o comprobantes y un cambio en el generador de evidencia por escenario. Las pruebas conservan sus mismos umbrales. V6 instaló 917 dependencias offline desde el mismo lockfile y se comprobó la resolución de los cinco workspaces, los cuatro módulos compilados y la nueva compilación web.

Los ocho casos de exportación aprobaron con Chrome 158 y Cypress 16.3.0 en 162,5 s. La primera navegación tardó 1.986,2 ms y el p95 de las 50 exportaciones siguientes fue de **2.344,5 ms**. Cada descarga incluyó las 10.000 filas autorizadas. El tiempo quedó por debajo del objetivo de 3.000 ms. El recibo nominal es `.local/reports/entrega-funcional/20261202-v6-cypress-audit-export.json`, SHA-256 `8ac9e140a8b4ac22848432ca7e8ee6188aa2b16ab86dfbed6a2c9df4589f559e`. Los tiempos se conservan en `20261202-v6-audit-export-ui-performance.json`.

En una base recién preparada, la API aprobó 50 generaciones secuenciales de CSV con p95 de 440,75 ms y 50 descargas completas con p95 de 219,91 ms. La primera generación y la primera descarga midieron 473,52 ms y 145,37 ms, respectivamente. El comprobante `.local/reports/entrega-funcional/20261202-v6-api-csv.json` tiene SHA-256 `56cf4254748abdfe5f4cae59f42fdfce777b4583ce4fed8266617e25ccc48004`. El inventario de las 977 fuentes funcionales conservó la huella `0a2bf3f49bcdea71e2dfdd1de065c5df58a3a4f43ce99498ce0c88ba120bc349` desde antes de Cypress hasta después del ciclo de API.

En la auditoría posterior de los 125 casos sobre V6, aprobaron 118 en 18 archivos, con cero omitidos. El CSV volvió a aprobar, con p95 de 2.137,8 ms y primera navegación de 2.056,5 ms. Los siete casos IMP05-PHASE-02, 03, 05, 06, 07, 08 y 09 recibieron SQLSTATE 23514 de la misma preparación de capacidad. Esa preparación conserva la promesa de su resultado durante la suite. El observador registró una infracción de `app.attempts.attempts_check` dentro de `app_private.finish_practice_submit`. El catálogo de PostgreSQL confirmó la condición `submitted_at >= admitted_at`. La prueba de revisión de señales pasó. `.local/reports/entrega-funcional/20261202-v6-cypress-full-final.json` conserva los 125 resultados nominales, SHA-256 `95ddf026166de825af1c21c503a9d8046e885d6c221214b1688541abbdf912cd`; `20261202-v6-clock-diagnostic.json` conserva el diagnóstico sin contenido estudiantil.

Antes del arranque completo, un intento de compilación falló al faltar el directorio `node_modules/@alunza` en la copia temporal. Se conservó el fallo de infraestructura y se restauraron los cinco enlaces de workspace declarados en el lockfile. La repetición comprobó la ruta física de cada workspace y las 977 fuentes funcionales conservaron la misma huella al inicio y al final.

## Persistencia de los envíos en V8

La migración 32 toma el reloj físico de PostgreSQL después de bloquear la reserva para comprobar si sigue vigente. Al guardar un envío válido, el intento, sus dos eventos, la reserva y la clave de idempotencia comparten un instante igual o posterior al de admisión. La actualización del registro ATTEMPT abre la nueva época de captura a partir del cierre de las épocas anteriores. El manifiesto de V8 es `b30441e3bbf4146b95c28c9e013f155ac561635f50459a1da8ccae90c537903b`.

El ensayo de actualización preparó cinco intentos, una revisión docente y su auditoría en la versión 31. Antes de aplicar la migración 32, la prueba adelantó en dos minutos el último instante verificado de la época anterior. Los registros históricos conservaron su huella, la revisión pudo volver a leerse y repetirse por la API y las épocas compartieron la misma frontera sin solapamiento. El comprobante `.local/reports/entrega-funcional/20261202-v8-submit-clock-migration-upgrade.json` tiene SHA-256 `85af8cee5d207da2abdcae4985e81f339c39b3c6fbdf2fda7d3924ec44273fa7`.

En una base preparada desde cero con las 32 migraciones pasaron **1.830 aserciones pgTAP en 27 archivos**. Incluyen el caso de admisión futura con reserva vigente, el rechazo de la reserva vencida según el reloj físico, la repetición del envío y la lectura de episodios ya revisados. El recibo `20261202-v8-pgtap.json` tiene SHA-256 `bc4b8ed56f0b03608836458d04f2ff73a7eb502bf12b6296138d35833c9dd40d` y el registro `20261202-v8-pgtap.log` tiene SHA-256 `ae28bb864167e46bf1a1117b884e60aa1181fd64b006d73cf72aa73dc8f3ac50`. Ambos están en `.local/reports/entrega-funcional/`.

La integración de V8 aprobó los 267 casos HTTP de sus 21 suites en 780,766 segundos, las 1.830 aserciones SQL en una segunda ejecución y los ocho controles de concurrencia. También comprobó la caída y recuperación real de PostgreSQL y la retirada de los servicios locales. La huella funcional antes y después fue `4433dbd51161d1f1e57622e7e65244b20fc235ff3650af0327d89e4ee62fbd48`. Los recibos `20261202-v8-http-cases.json` y `20261202-v8-integration.json` tienen SHA-256 `3ddbc13b60ccf1cfb3266c7648a6fbf63e31ca6da42c3e62d78100156602c236` y `023b6af91f786930aa8db34dd25d0518f92b64c2c8ab43fcc323b211656e054f`, respectivamente.

En Chrome 158 y Cypress 16.3.0, V8 ejecutó los 125 casos de 18 archivos en 2.093,432 segundos. **Aprobaron 124 y falló el objetivo de tiempo de exportación CSV.** Pasaron los siete escenarios PHASE que habían fallado en V6, la prueba de revisión de señales y los seis recorridos de la tabla inicial entre HTTP y Chrome. El observador de PostgreSQL no registró infracciones de `attempts_check` durante el ensayo. El inventario confirmó las mismas 978 fuentes funcionales al comienzo y al cierre. Los resultados nominales están en `20261202-v8-cypress-full.json`, SHA-256 `45e29b6c523d27b9612d04cb7d13a8ba4c7405000ed343d581339a9f5ae83641`.

Los seis perfiles PHASE de 50 acciones por perfil aprobaron. El tablero alcanzó p95 de 1.264,9 ms con un cliente y 2.070,6 ms con cuatro. Progreso registró 746,8 y 1.209,6 ms, y las reglas registraron 480,9 y 749,9 ms. En revisión de señales, los p95 fueron 303,1 y 381,5 ms. Los recibos `20261202-v8-phase-ui-performance.json` y `20261202-v8-signal-review-ui-performance.json` conservan las mediciones.

Las 51 descargas de CSV recuperaron las 10.000 filas autorizadas. La primera tardó 2.352,2 ms. En las 50 cálidas se observaron mediana de 2.199,3 ms y p95 de 3.108,9 ms frente al límite de 3.000 ms. Cuatro muestras superaron los tres segundos y la más lenta tardó 3.241,5 ms. Al cotejar cada descarga con la traza HTTP, el p95 de generación fue de 979 ms, el de envío del contenido fue de 315 ms y el de las demás etapas del recorrido fue de 1.897,5 ms. En la auditoría completa anterior de V6, con el mismo código de exportación, los valores correspondientes fueron 521, 197 y 1.492,5 ms. Las 51 parejas por revisión están en `20261202-v8-full-csv-latency-pairs.json` y `20261202-v6-full-csv-latency-pairs.json`.

Se repitió dos veces seguidas la suite oficial de ocho casos de exportación sobre la misma V8. Cada serie arrancó los servicios en una base recién preparada y validó la primera descarga y las 50 cálidas de 10.000 filas cada una. En ambas pasaron **8 de 8** casos. Los recibos `20261202-v8-csv-confirm-01-samples.json` y `20261202-v8-csv-confirm-02-samples.json` conservan todas las mediciones, y los archivos `-cases.json` e `-identity.json` de cada serie registran los identificadores y la huella de las fuentes antes y después.

| Exportación CSV en V8    | Primera, ms | Válidas cálidas | p95 cálido, ms | Objetivo de 3.000 ms |
| ------------------------ | ----------: | --------------: | -------------: | -------------------- |
| Auditoría de 125 casos   |     2.352,2 |           50/50 |        3.108,9 | Superado en 108,9 ms |
| Confirmación 01, 8 casos |     1.931,4 |           50/50 |        2.084,4 | Cumplido             |
| Confirmación 02, 8 casos |     1.901,7 |           50/50 |        2.522,0 | Cumplido             |

La aceptación académica corresponde a las personas responsables.
