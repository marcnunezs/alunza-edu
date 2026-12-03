# Reproducción y accesibilidad de la entrega local

## Versión del ensayo

El 2 de diciembre de 2026 se congelaron 1.161 archivos del árbol de trabajo del Lenovo en `entrega-reproduccion-20261202-073421`. La rama era `codex/imp-06-07-integration` y el commit base era `a265b95c68d8b55f93a81756f01752de19985c70`. Dos lecturas consecutivas coincidieron y el empaquetador verificó el manifiesto. El primer intento de captura había detectado cambios concurrentes y se descartó.

| Elemento                                | SHA-256                                                            |
| --------------------------------------- | ------------------------------------------------------------------ |
| Manifiesto del candidato                | `4f90e56f50b526ad6c6d484296450f5daa1ab44797a43e10c723ea358b5ae763` |
| Inventario de fuentes                   | `52116b553ca6ebb3282a86f2d34c6b8e52a5988e6826abb02a63f10a75d8e257` |
| Lockfile de npm                         | `f6cbcf6f2371a70d6d2857e1d536443799c6cce3a951a96964f340d1b6cf617a` |
| CLI de Supabase con enlace de red local | `8fca69a0c11599d7c0b406e5b66c8f6d05a4e59cad5456b9bb245d3bf6762461` |

El paquete se restauró fuera del repositorio en `%TEMP%/alunza-entrega-20261202-073421`. Se volvió a comprobar el árbol restaurado contra el manifiesto. La copia inicial carecía de `node_modules`, compilaciones y datos privados. Se activó Node 24.21.0 desde el equipo y se copió la CLI verificada, con idéntica huella en origen y destino. El perfil `reproduction` usa la instancia Docker `entrega` en todas las terminales. Al comienzo del ensayo, esa instancia tenía cero contenedores y cero volúmenes.

El operador técnico fue el agente de desarrollo. El perfil de reproducción utiliza datos ficticios y el proveedor de ayuda TEST. Las pruebas de Azure OpenAI y la valoración docente se registran por separado en el [acta de entrega](entrega-local-2026-12-02.md).

## Instalación y corrección del candidato

`npm ci --no-audit --no-fund` instaló 917 paquetes del lockfile en 16 minutos. Los diagnósticos identificaron Node 24.21.0, npm 11.19.0, Supabase CLI 2.101.0, Docker 29.7.2 y Compose 5.3.1. El ejecutor comprobó una cápsula real de la imagen `sha256:99d10926b38fb77cb4ad2f5b99f94905b597ed5649402279937ae1e25ac3c191`, sus límites exterior e interior y su retirada.

La primera preparación arrancó Supabase en `127.0.0.1` y se detuvo antes de la carga de datos ficticios. El inicializador de Storage solo reconocía el nombre histórico de reproducción. Se corrigió para que utilice el destino de reproducción registrado por el controlador. Se ajustaron dos archivos de pruebas a la identidad seleccionada y se aislaron las comprobaciones unitarias del estado del directorio de trabajo. Las 50 comprobaciones de configuración y Compose pasaron con cada una de las dos identidades, histórica y de entrega.

El candidato corregido se llama `entrega-reproduccion-storage-20261202`. El manifiesto tiene SHA-256 `69e9b5d13941e6c126cb215d4d736e3910d0f6a1bd85cbd760cc3b7eae7d9fec` y su inventario tiene SHA-256 `c3c9680294d981197dec08f4f37eefc32271107b95806dcd3bc718ec916c72b1`. Entre los dos inventarios cambiaron el inicializador de Storage, la prueba de perfiles y la prueba de Compose. Antes de reintentar la preparación se contrastaron los bytes de los 1.161 archivos instalados con ese manifiesto. Se conservaron las dependencias instaladas desde el mismo lockfile y la base recién creada que aún carecía de los datos de la demo.

El paquete corregido se restauró en otro directorio vacío y su árbol de fuentes obtuvo `verified-source-only`. En la copia de ejecución, la preparación aplicó las migraciones, creó la carga inicial de 2 organizaciones, 12 cuentas, 3 clases y 10 ejercicios y compiló la aplicación. El primer arranque dejó disponibles la web en 3360 y la API en 4360.

| Comprobación en el perfil de reproducción | Resultado                                                                                                                                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primer recorrido                          | 13 de 13 controles HTTP. Se conservaron cuatro intentos, la respuesta de ayuda TEST, una señal revisada y una exportación. El escáner examinó 45 artefactos públicos sin encontrar credenciales privadas ni la clave de firma.                  |
| Reinicio                                  | Se detuvo el perfil con `dataPreserved:true`. Una nueva preparación devolvió `seededNow:false`. La web y la API volvieron a `READY`.                                                                                                            |
| Relectura                                 | `local:check -- --profile reproduction --read-only` pasó los seis controles sobre el mismo recorrido y los mismos cuatro intentos. La copia terminó en `STOPPED`, con cero contenedores de esta instancia en ejecución y sus datos preservados. |
| Integridad tras el ensayo                 | Los 1.161 archivos de fuentes instalados conservaron los bytes del inventario corregido. Las dependencias, compilaciones y datos privados se verifican por sus propios procedimientos.                                                          |

Ambos comprobantes corresponden al recorrido ficticio `34f04393-255b-49bb-9df9-3fa3d41d8b32`. El SHA-256 del recorrido inicial es `faafed752c79b69758c99f21900051be4c66fc55a0c2b901868ed1d654061042` y el de la relectura es `e9ce938be260697e701ecec51295ad09ba153167229ea60a7a1e0304861f3779`. Se conservan en `.local/evidence/local-reproduction/` de la copia de ejecución.

## Accesibilidad en el navegador

En la DEMO inicial, Chrome 158 y axe-core 4.14.1 detectaron que el nombre accesible del enlace de marca difería de su texto visible. El mismo defecto apareció en el editor del estudiante, el tablero del profesor y la auditoría de administración, tanto a 1.280 como a 320 píxeles CSS. Se ajustó el encabezado compartido para que el enlace contenga el nombre visible y una descripción de su destino. La insignia decorativa queda fuera del nombre. El comprobante inicial es `.local/reports/entrega-accesibilidad/fa758984-be79-46ab-95cd-936b9522c6f5.json`.

El recorrido reproducible se ejecuta con `node scripts/local-accessibility.mjs --profile reproduction` desde la copia preparada. Inicia tres sesiones de Chrome con cuentas ficticias, usa Enter para acceder y Tab para llegar y salir del control de cada rol. Comprueba el encabezado, el ancho real del contenido y las reglas WCAG A/AA que axe puede evaluar en el DOM. Los elementos cuyo contraste requiere inspección se registran por separado. [Prueba de los tres roles](../../tests/e2e/local-accessibility/roles.cy.ts).

En la revisión corregida pasaron los tres recorridos y las seis vistas. Chrome 158.0.8127.91 abrió la actividad, el tablero y la auditoría con una cuenta diferente por rol. En los seis casos el contenido ocupó el ancho disponible, 1.265 y 305 píxeles útiles con la barra de desplazamiento. Axe registró cero infracciones. El comprobante `64af22b0-6d83-4a8a-983c-6127aa024f7e.json` tiene SHA-256 `6ffda3a3240a44b459a18ec01082293ece59d1eb07845655a5b2fba582a85ce8`.

| Pantalla y control alcanzado con Tab      | Vistas aprobadas   | Textos cuyo contraste requirió volver a comprobarse                                           |
| ----------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------- |
| Estudiante, «Código JavaScript»           | Escritorio y móvil | Ninguno                                                                                       |
| Profesor, filtro «Actividad»              | Escritorio y móvil | 46 en móvil. Los 46 pasaron. La relación mínima observada fue 12,26 a 1.                      |
| Administración, «Identificador del actor» | Escritorio y móvil | 19 en escritorio y 151 en móvil. Los 170 pasaron. La relación mínima observada fue 11,50 a 1. |

Algunas celdas de las tablas estaban parcialmente ocultas cuando axe inspeccionó toda la página. Para repetir la medición, se usa la anchura indicada en el comprobante y se desplaza cada elemento de `unresolvedContrast` al centro de la vista mediante `scrollIntoView({block: 'center'})`. Después de dos actualizaciones de pantalla se aplica `axe.run(elemento, {runOnly: {type: 'rule', values: ['color-contrast']}})`. En el ensayo cada uno de los 216 elementos obtuvo un resultado de aprobación propio. También se contrastaron los colores calculados de texto y fondo. El comprobante complementario tiene SHA-256 `dbb6dcef5372f6155c4b5cd14adcd33814b00cbc3b2b9475b56c6f69153f85e9`.

**Narrador de Windows confirmó los tres anuncios (3/3).** El 02/12, entre las 19:03 y las 19:05 UTC, el operador usó la tecla Tab en Chrome para llegar a cada control en tres pantallas de DEMO con cuentas ficticias. En cada pantalla registró la frase nueva que apareció en la ventana nativa «Resumen de voz». El comprobante identifica el control, la hora y la huella SHA-256 del recorte de cada transcripción. [Comprobante público de la entrega local](comprobantes-entrega-local.json)

- En el editor del estudiante, «Código JavaScript, editar».
- En el selector de actividad del profesor, «Actividad, Todas las actividades, cuadro combinado, contraído, tiene menú emergente».
- En la pantalla de auditoría de administración, «Identificador del actor, editar».

En el primer ensayo, el árbol de accesibilidad de Chrome expuso los tres nombres de control y la transcripción de Narrador quedó incompleta. En otro ensayo preliminar, Windows identificó una ventana de Chrome con el campo ficticio «Piedra violeta». Un diálogo de Seguridad de Windows que solicitaba permisos de red para Cypress interrumpió la comprobación antes de que el operador pudiera enfocar el campo. Para reproducir la prueba final, abre cada pantalla de DEMO, lleva el foco al control con Tab y lee la frase nueva en «Resumen de voz». [Guía de transcripción de Narrador](https://support.microsoft.com/en-us/accessibility/windows/narrator/chapter-2-narrator-basics)

En los ensayos preliminares también se evaluó NVDA portátil 2026.3.2. A las 10:34 UTC la revisión automática bloqueó su descarga y preparación con el motivo «rejected: blocked by policy». La cobertura verificada en este equipo corresponde a Narrador de Windows.

## Tiempo hasta contenido utilizable

El 02/12 a las 11:31 UTC, Chrome 158.0.8127.91 completó 84 acciones desde el Lenovo utilizando la historia del candidato corregido. La instancia contenía 2 organizaciones, 12 perfiles, 3 clases, 8 membresías de clase, 10 ejercicios y 4 intentos del recorrido. La organización consultada tenía 19 de los 25 eventos de auditoría. Durante esta campaña el equipo también restauraba copias y probaba el ejecutor. La concurrencia del navegador medido fue 1, a 1.280 × 800 píxeles.

| Rol y pantalla            | Acceso hasta inicio utilizable, p95 | Pantalla de rol, p95 | Primera navegación a la pantalla | API de detalle, p95 |
| ------------------------- | ----------------------------------: | -------------------: | -------------------------------: | ------------------: |
| Estudiante, editor        |                          1.739,1 ms |           1.679,8 ms |                       2.471,4 ms |          1.014,4 ms |
| Profesor, tablero         |                          1.217,8 ms |           1.572,7 ms |                       1.277,4 ms |            286,5 ms |
| Administración, auditoría |                          1.248,7 ms |             823,6 ms |                         583,5 ms |            164,3 ms |

Se ejecutaron ocho accesos por rol en contextos de navegador nuevos. El reloj comenzó al pulsar el botón de acceso y se detuvo al aparecer el enlace operativo a clases en la página de inicio, después de dos ciclos de dibujo. El p95 conjunto de los 24 accesos fue 1.248,7 ms. Para cada pantalla se midieron 20 navegaciones completas desde inicio hasta que quedaron visibles el editor editable, el resumen del tablero o la lista de auditoría. En los p95 de pantalla se incluye la primera navegación. Se empleó el rango más próximo, redondeando hacia arriba la posición de la muestra. Con ocho accesos el p95 de un rol coincide con el máximo observado.

Se conservaron las 84 muestras, con cero fallos de navegación y cero fallos en las 192 peticiones HTTP instrumentadas. Durante el acceso, los p95 de Auth fueron 867,7, 815,5 y 608,9 ms para estudiante, profesor y administración. Los p95 de `GET /api/v1/me` fueron 354,3, 137,5 y 160,8 ms, respectivamente. Cada petición se midió desde su emisión hasta la recepción completa de la respuesta. Los seis p95 de interfaz y las lecturas de API observadas quedaron bajo el objetivo local de tres segundos en este conjunto de datos. Las pruebas de mayor volumen de auditoría, tablero, RUN y SUBMIT utilizan sus propios perfiles y comprobantes.

## Rendimiento de RUN y SUBMIT

El 02/12/2026 se restauró el candidato `rendimiento-local-lookahead-20261202-02`. Su manifiesto tiene SHA-256 `2fb0c8f073fa90838dbc74237205c51da9949d792f38185cb2dc43d65ae25fa7`. Las 1.168 fuentes coincidieron antes y después de las mediciones. El ejercicio «Sumar dos números» tiene un caso visible para RUN y añade un caso oculto para SUBMIT. Se midió cada petición desde su emisión hasta la respuesta de la API. El objetivo local exige un p95 inferior a cinco segundos.

| Operación | Solicitudes simultáneas | Respuestas válidas | Tiempo del tramo | p95 HTTP | Objetivo  |
| --------- | ----------------------: | -----------------: | ---------------: | -------: | --------- |
| RUN       |                       1 |              50/50 |         141,50 s |  3,917 s | Cumplido  |
| RUN       |                       4 |              50/50 |          64,36 s |  8,330 s | Pendiente |
| SUBMIT    |                       1 |              50/50 |         172,54 s |  6,891 s | Pendiente |
| SUBMIT    |                       4 |              50/50 |          74,09 s |  8,822 s | Pendiente |

Cada serie incluyó las primeras respuestas tras reiniciar la API. Se aplicó el percentil de rango más próximo a todas las muestras. En ambas campañas se confirmó la imagen admitida, la identidad del candidato y la ausencia de cápsulas al cierre. En RUN, la cantidad de contenedores ajenos pasó de 47 a 55. En SUBMIT se obtuvieron tiempos de las 100 solicitudes, con cero eventos rechazados. La captura final del inventario de Docker quedó incompleta.

El recibo oficial de RUN tiene SHA-256 `5028fa7c88ded1f13cbdeb19dec0f0e7b3513f486946db806120434f2be4a82f` y el de SUBMIT, `cac7af2f70755512e1d0c2333626183c1bd34c1151e48391bc3e4ca025be6ce8`. Los resultados de latencia y calidad de la ayuda Azure constan en la campaña de IA y en el [acta de entrega](entrega-local-2026-12-02.md).

Estas campañas utilizaron la imagen Docker `sha256:99d10926b38fb77cb4ad2f5b99f94905b597ed5649402279937ae1e25ac3c191`. Una comprobación posterior encontró diferencias con tres archivos del ZIP de ensayo, `bridge.cjs`, `worker.cjs` y `watchdog-observation.cjs`.

### Repetición con el ZIP de las 09:46

Se repitió el mismo ejercicio en la instalación del manifiesto `179ec465367671813295600c46a003b473569511b7ddfd14d72a7863c9014301` y la imagen `sha256:f654873ad5efdc2eb05f97f029a0bf046d25ca6aa74b70cdb433528d1d7acc33`. Las otras campañas de prueba estaban detenidas. La observación de Docker confirmó la misma carga antes de RUN, entre ambas operaciones y después de SUBMIT. La huella externa a la base del perfil SUBMIT coincidió al inicio y al término de cada ejecución.

| Operación | Solicitudes simultáneas | Respuestas válidas | Duración de las 50 solicitudes |     p95 | Meta inferior a 5 s |
| --------- | ----------------------: | -----------------: | -----------------------------: | ------: | ------------------- |
| RUN       |                       1 |              50/50 |                       64,412 s | 1,700 s | Cumple              |
| RUN       |                       4 |              50/50 |                       35,042 s | 3,643 s | Cumple              |
| SUBMIT    |                       1 |              50/50 |                       92,975 s | 2,359 s | Cumple              |
| SUBMIT    |                       4 |              50/50 |                       44,124 s | 3,912 s | Cumple              |

Los dos comandos terminaron con código 0, verificaron la limpieza de cápsulas y conservaron las mismas fuentes e imagen. SUBMIT registró las 40 mediciones de fase de cada una de sus 100 solicitudes, con cero eventos rechazados. El recibo crudo de RUN tiene SHA-256 `0df57a11fbc7b73f7bacb9f743816756e53cd30f1e3153fbfaf1d67690c75a56` y el de la primera serie de SUBMIT, `37c0ddc5b35f9166bd402062e7c850c24847cebb67158a2dd6989e5a99d2c7d4`. El criterio de estabilidad contempla tres series consecutivas de SUBMIT en la misma copia.

### Incidencia al iniciar la segunda serie y prueba del banco académico

El 02/12 a las 16:32 UTC, Node terminó antes de iniciar el entorno porque no encontraba `@alunza/contracts`. Se cotejaron todas las dependencias obligatorias del lockfile y se encontró que faltaban las cinco uniones de `node_modules/@alunza` con los workspaces de esta copia en TEMP. Se restablecieron los cinco destinos declarados por npm y se recompilaron contratos, IA y ejecutor. El lockfile tiene SHA-256 `2b05f228e11d21c5580132f3009bf65ff6863574ad2eadd3e883dde3760eb2d6`. Volvieron a coincidir las 1.172 fuentes y la identidad y procedencia de la imagen. El motivo de la desaparición de esas uniones quedó sin determinar.

El siguiente intento sí produjo un recibo oficial fallido, SHA-256 `bf548df82d02a356823e41fe1dd46c0e8a61573f40f8e9a26422ac088d4b8110`. La API del arnés demoró 29.912 ms en cargar sus módulos. Terminó de inicializar la aplicación a los 30.098 ms y expiró el plazo de arranque de 30.000 ms. El proceso se detuvo antes de emitir la primera petición de SUBMIT. El recibo contiene cero muestras y carece de p95. Posteriormente, tres procesos nuevos cargaron la misma lista de módulos en 952, 1.089 y 938 ms. Se conservó el recibo fallido para el criterio de continuidad.

El comando `npm run test:academic:fixtures` aprobó las 20 comprobaciones del banco en 43,255 s con la misma imagen. Para cada uno de sus diez ejercicios, la solución correcta produjo SUCCESS y la incorrecta, FAILED_TEST. Las 20 ejecuciones verificaron la limpieza de sus cápsulas. El recibo tiene SHA-256 `92e782bb55d1c0d135f46ce13f88b6a828495e58e155f873d8d306aaa4b823d4`.

### Tres series consecutivas de SUBMIT

Tras el fallo de arranque se inició una secuencia completa en la misma copia, con las aplicaciones DEMO, VERIFICATION e IA detenidas. Cada ejecución reconstruyó los datos de SUBMIT y usó el mismo ejercicio, una prueba visible y una oculta. Las primeras 50 solicitudes de cada serie se enviaron de una en una y las 50 siguientes, con cuatro simultáneas.

| Serie | Válidas c1 / c4 |       p95 c1 / c4 | Duración de las 50 solicitudes c1 / c4 | SHA-256 del recibo crudo                                           |
| ----- | --------------: | ----------------: | -------------------------------------: | ------------------------------------------------------------------ |
| 1     |   50/50 y 50/50 | 2,057 s / 4,026 s |                    86,416 s / 41,602 s | `7ab8b8b45000768870f19b895ed7ca467ae46f5786069f2d9a0b513e5eb5f83e` |
| 2     |   50/50 y 50/50 | 2,650 s / 3,950 s |                    90,899 s / 43,029 s | `9e56518599a70cd47a0bd53002be56a4f74ab4298b1abea5e5a8d0181b2afee3` |
| 3     |   50/50 y 50/50 | 1,983 s / 3,928 s |                    86,599 s / 42,675 s | `534a67843bf14438a5598e9c5552afbcc0da3e33fbc8cf1ab7697d7ae93bf565` |

Los tres comandos terminaron con código 0. Los seis p95 quedaron bajo el umbral de cinco segundos. Las 300 solicitudes registraron sus 40 eventos de fase, con cero rechazos. Cada ejecución confirmó que el candidato, la imagen y el entorno permanecieron estables y que se retiraron todas las cápsulas. La huella del inventario externo de Docker, `a1eef4ce1b3b8f0a1dd21b747c033fbcb6318defe7c034751c907f8472974770`, coincidió entre las tres series y con la primera medición de RUN/SUBMIT. Después de la última serie se verificaron de nuevo las 1.172 fuentes del ZIP. [Criterio de las tres series](../../scripts/ci-verify.mjs).

### Confirmación de SUBMIT tras la migración 32

La migración 32 modificó el instante de cierre durable del intento. Se ejecutó una campaña adicional de 100 entregas en la copia persistente V8, con manifiesto SHA-256 `b30441e3bbf4146b95c28c9e013f155ac561635f50459a1da8ccae90c537903b`. Se verificaron el lockfile, la resolución local de los cinco workspaces y las 1.175 fuentes al inicio y al final. La prueba mantuvo la misma imagen Docker y la configuración de las campañas anteriores.

| Solicitudes simultáneas | Respuestas válidas | Duración de las 50 solicitudes |     p95 | Meta inferior a 5 s |
| ----------------------: | -----------------: | -----------------------------: | ------: | ------------------- |
|                       1 |              50/50 |                       98,515 s | 2,269 s | Cumple              |
|                       4 |              50/50 |                       51,454 s | 4,619 s | Cumple              |

La ejecución terminó con código 0. Conservó 100 trazas completas y 4.000 eventos de fase sin rechazos. El recibo verificó el entorno, el candidato, la imagen y la retirada de cápsulas. El perfil SUBMIT quedó detenido. El archivo `submit-performance-1796236474246-4d448e3b-fa33-4694-9168-46245d23d452.json` tiene SHA-256 `bd4fe42fe06ae5dd124fa57d4078e7dcf003a720d0cf866f08d1238f3963276e`. El ensayo de actualización y sus pruebas HTTP y de base de datos se documentan en la [verificación funcional](cierre-local-verificacion-funcional.md).

## Verificación de la imagen del paquete

Se extrajo el ZIP de ensayo de las 09:20, SHA-256 `1c71acf918239255bd48ce159fdd9e4dbec9798448a23dd2aee988e97e36f1e9`. El manifiesto `fea4c7dd40b7922cd0316be29767f9f4fb935ea69efe2163a9da0ff35b0a0c90` coincidió con las 1.171 fuentes instaladas. El Node propio del paquete fue 24.21.0 y npm 11.19.0 instaló 917 dependencias. Se compararon los archivos de la imagen existente con los del paquete antes del arranque.

La construcción con una etiqueta privada produjo la imagen `sha256:7c2e2c297bff4d0036ccb8b0ae09ba224cd82557c253a2f8a683a9ab4d008767`. Sus 55 archivos de aplicación y dependencias coincidieron byte a byte con los insumos extraídos. El contexto completo incluyó el Dockerfile y tuvo SHA-256 `d03d6a551b932f917d9c107fe4d31f0b21e49aabb49afb3bd393e08c3762035f`. El ensayo de este ZIP se detuvo antes de arrancar la aplicación.

El ZIP de las 09:35 verificó 1.172 fuentes y la nueva imagen `imp-03-quickjs-3` pasó el control de procedencia y aislamiento. En la preparación se observó que Supabase CLI 2.101.0 truncaba el nombre del proyecto de 43 a 40 caracteres. Se conservaron los dos volúmenes del proyecto y se detuvieron sus ocho servicios. El manifiesto de esa revisión fue `9b98d53ae746d53766e017f9ffc0974bb28a1237b89ac987a641a73ef8143e19`.

### Dos arranques desde el ZIP corregido

El ZIP de las 09:46 usa el sufijo `pkg-` y doce dígitos hexadecimales derivados de la ruta para identificar su proyecto. La prueba se hizo en una carpeta nueva con Node 24.21.0, npm 11.19.0, Supabase CLI 2.101.0 y Docker 29.7.2. Se instalaron 917 paquetes con `npm ci --offline` usando la caché del Lenovo. Se comprobaron las 1.172 fuentes instaladas antes y después de la reproducción.

| Elemento                         | Resultado observado                                                                                                                                                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Archivo ZIP                      | SHA-256 `d4d923f6deeeaf8b0fc2e92903bd9554848b104eed7f9b2c9355ca87e0236431`                                                                                                                                              |
| Manifiesto del candidato         | `179ec465367671813295600c46a003b473569511b7ddfd14d72a7863c9014301`                                                                                                                                                      |
| Imagen construida desde este ZIP | `sha256:f654873ad5efdc2eb05f97f029a0bf046d25ca6aa74b70cdb433528d1d7acc33`. Los 55 archivos de código y dependencias y la huella de los 56 insumos coincidieron. El doctor verificó los límites exteriores e interiores. |
| Proyecto de reproducción         | `alunza-edu-laboratorio-pkg-2005e2fcaa72`. Web 3360 y API 4360 en loopback.                                                                                                                                             |
| Primer arranque                  | Ambas aplicaciones alcanzaron READY. Pasaron los 13 controles de los tres roles, incluidos publicación, ejecución, intento, fuente de ayuda TEST, revisión docente, exportación y denegaciones por ámbito.              |
| Segundo arranque                 | La preparación informó `seededNow: false`. La relectura pasó sus seis controles y recuperó los mismos cuatro intentos, la ayuda, la revisión de la señal y la exportación.                                              |
| Detención final                  | Estado STOPPED. Se contaron cero contenedores activos del proyecto y siguieron presentes sus volúmenes de base y almacenamiento.                                                                                        |

La primera preparación de esta copia salió con código 1 durante `migration up`. La CLI mostró todas las versiones aplicadas hasta `20261202111000` y el reintento idempotente informó que la base ya estaba al día. Después, `local:prepare` terminó con `seededNow: true`. El ensayo conservó el fallo inicial. Los recibos del recorrido y de la relectura tienen SHA-256 `0b6591dc3b6e86021e6647c4c8525cd19077a61f2de947994d5e1d3ecc88d65a` y `654e0fe25b9a81894d0090621abb0e7a5ce36f5a052c99cf3009488bc29af0ec`.

Desde la copia preparada, con `ALUNZA_REPRODUCTION_INSTANCE=entrega` en el entorno y el perfil listo, ejecuta `node scripts/local-screen-performance.mjs`. Para ensayar una copia anterior a la incorporación de este instrumento, invócalo por ruta absoluta manteniendo la copia como directorio de trabajo. El comprobante `screen-performance-8002661b-31de-450d-ab33-6a99a8d2a738.json` se conserva en `.local/evidence/local-reproduction/` y tiene SHA-256 `bbb83f3f774882bfa42bbdfcce5fbedc51eef5f43fd0b9dab449c8a7060d5f67`. La ejecución terminó con el perfil detenido y sus datos conservados. [Instrumento de medición](../../scripts/local-screen-performance.mjs).
