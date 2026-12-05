# Estado actual y navegación de Alunza

**Recorrido para el instituto · 04/12/2026.** En **Inicio → Iniciar tutorial**, el estudiante practica cómo pedir una pista y consultar su fuente. El profesor practica cómo asociar un PDF a la actividad. Sus recorridos tienen seis pasos y el de administración tiene cinco. La actividad **Seguimiento docente · semana de inactividad grabada** permite mostrar avance parcial, los seis diagnósticos y tres tipos de señal con datos ficticios identificados. La guía del paquete describe la instalación en limpio, el modo TEST y la configuración de Azure en el equipo receptor. [Guion del tablero](guides/recorrido-tablero-demo.md) · [Instalación del paquete](guides/paquete-local.md) · [Guion de Paridad y los tres roles](work/2026-12-04-demo-instituto.md).

**Presentación en el instituto · 04/12/2026.** La demo del Lenovo permite mostrar cómo el profesor aporta el PDF de una actividad, el alumno recibe pistas basadas en su intento y el profesor consulta la señal del tablero. Ante el rechazo de una respuesta por su contenido, el tutor puede generarla una segunda vez dentro de la misma solicitud y nivel. La revisión de los 27 requisitos identifica qué puede verse en esta instalación, qué tiene evidencia de versiones anteriores y qué requiere otra prueba o la aceptación del profesor. [Guion por rol y brechas](work/2026-12-04-demo-instituto.md) · [Prueba del reintento](work/2026-12-04-demo-instituto.md#reintento-automatico-del-tutor).

**Tutor en la aplicación principal · 03/12/2026.** En este Lenovo, `npm run principal -- start` abre la web en 3360 y la API en 4360 con Azure OpenAI habilitado para las cuentas, los ejercicios y los materiales ficticios autorizados. Desde un intento guardado, el estudiante puede pedir una explicación o una pista y abrir el fragmento citado. Las respuestas anteriores conservan el contenido con el que se generaron. Una instalación nueva empieza en modo de prueba hasta que se habilita su propio presupuesto. [Preparación y acceso](guides/desarrollo-local.md#tutor-con-azure-en-la-aplicación-principal) · [Uso por el estudiante](guias-roles/estudiante.md).

En una actividad nueva de las clases ficticias habilitadas, el profesor ya puede subir un PDF con texto y autorizarlo para el tutor. En **Paridad en parejas**, un estudiante de A1 obtuvo una explicación y una primera pista sobre su propio código. Ambas citaron la primera página del PDF nuevo y permitieron abrir el archivo que subió el profesor. [Recorrido y coste](work/2026-12-03-integracion-principal.md#pdf-nuevo-en-una-actividad-nueva) · [Carga por el profesor](guias-roles/profesor.md).

El tutor de la demo ofrece tres niveles. En la prueba de **Paridad en parejas**, el primero pidió predecir qué ocurriría con 4, el segundo examinó la división escrita por el alumno y el tercero propuso un experimento con el operador de resto. Las tres pistas citaron el PDF de A1. [Recorrido y coste de las tres pistas](work/2026-12-03-integracion-principal.md#tres-niveles-de-pista-en-paridad-en-parejas).

La integración inicial del principal se comprobó con el proveedor TEST. Los resultados históricos identifican su versión, proveedor e instancia. [Pruebas en el principal](work/2026-12-03-integracion-principal.md) · [Sincronización de noviembre](work/2026-11-22-sincronizacion-principal.md).

**Tutoriales por rol · 03/12/2026.** Después de iniciar sesión, **Iniciar
tutorial** abre cinco pasos de práctica para el rol de la organización
seleccionada. Se puede repetir desde **Inicio** o **Clases y contenido**.
Para las organizaciones archivadas, **Inicio** ofrece el recorrido en modo
de lectura. Cada respuesta de práctica muestra una explicación inmediata.
Véanse las guías de [estudiante](guias-roles/estudiante.md),
[profesor](guias-roles/profesor.md) y [administración](guias-roles/administracion.md)
y las [pruebas de navegación y acceso](../tests/e2e/role-tour/roles.cy.ts).
Cypress aprobó diez casos con sesiones de prueba, incluidos el cambio de rol
entre organizaciones, la repetición del recorrido y la revocación de acceso.
Los tres roles completaron los cinco pasos en Chrome con cuentas de la demo
local. Una apertura del tutorial de administración superó el plazo del ensayo.
Siete aperturas posteriores para ese rol completaron el recorrido en el mismo
build. El caso de organización archivada se comprobó con datos de prueba.

**Entrega local del 02/12/2026.** La aplicación y el ejecutor corren en el
Lenovo. La ayuda real usa el recurso Azure OpenAI existente. El tope acordado
para las pruebas de esta entrega es USD 5 acumulados. El
[acta técnica](work/entrega-local-2026-12-02.md) registra las comprobaciones
de esta versión. El agente realizó los recorridos de estudiante, profesor y
administración. La [matriz de diciembre](work/escenarios-locales-verificados.md)
identifica los resultados por escenario y versión. Los cortes de noviembre
que siguen conservan el estado que tenía cada incremento en su fecha.

**IMP-08.04 · Rollback y restauración en el Lenovo, 30/11/2026.** En SUBMIT
se retiró una revisión de API que aceptaba entregas pero fallaba al leerlas.
La versión anterior recuperó esa escritura con las migraciones vigentes. En
RECOVERY se restauraron PostgreSQL y los archivos de Storage de la demo en
volúmenes nuevos. Los tres roles recuperaron su historia y el token de un
estudiante perdió y recuperó acceso al cambiar su estado en la copia.
Quedan pendientes la reproducción por otro integrante y la decisión sobre
RPO, RTO y custodia. Sigue **IMP-08.05**, manuales y material de entrega.
[Procedimiento](guides/rollback-y-restauracion-local.md) · [Versiones, punto WAL y resultados](work/IMP-08-04-recuperacion-local.md).

**IMP-08.03 · Operación local de la demo, 30/11/2026.** En el Lenovo se
releyeron los cuatro intentos de DEMO y se enlazó una entrega con su ejecución,
su ayuda y tres recibos. El ensayo de degradación usa PostgreSQL y Docker
en la base desechable SUBMIT, con generación TEST. RNF-POR-03 conserva su
brecha remota. Quedan pendientes la revisión humana del runbook y el acuerdo
de responsables y destinatarios. [Runbook](guides/operacion-demo-local.md) ·
[Versión y resultados](work/IMP-08-03-operacion-local.md).

**IMP-08.02 · Demo canónica verificada en el Lenovo, 30/11/2026.** El doble
seed de la base desechable conservó 2 organizaciones, 2 administradores,
2 profesores, 8 estudiantes, 3 clases, 10 ejercicios y 6 documentos.
El profesor y el estudiante leyeron los mismos cuatro intentos y el tablero
docente rechazó la clase reasignada con la sesión original. La ayuda usó
TEST. Siguen pendientes el ensayo
humano de los tres roles y la aceptación docente. [Guion](guides/demo-canonica-local.md)
y [versión y resultados](work/IMP-08-02-demo-canonica.md).

**IMP-08.01 · Arranque local reproducido, 30/11/2026.** Una copia limpia del
candidato instaló las dependencias desde el lockfile y arrancó con Supabase y
Docker en puertos propios. El recorrido docente y estudiantil pasó 13 controles
HTTP. Después de detener los servicios y repetir la preparación, la API en
Compose recuperó la misma historia con seis controles de relectura. La
reproducción por otro integrante y la aceptación
docente siguen pendientes. [Versión, guía y resultados](work/IMP-08-01-reproduccion-local.md).

**Prioridad vigente desde el 30/11/2026 · Entrega para el instituto.** El desarrollo se concentra en la demo local del Lenovo. Se priorizan los defectos que impidan al profesor publicar una actividad, al estudiante ejecutar y entregar su solución o al profesor consultar el intento guardado y el avance. El siguiente hito es ensayar ese recorrido desde el navegador del portátil y contrastar el guion y los manuales con lo que ve cada rol. La infraestructura de producción queda para la etapa personal posterior. [Arranque local](guides/desarrollo-local.md) · [Entrega y defensa](plan/08-entrega-y-operacion.md#entrega-local-para-el-instituto).

**Primera ronda con cuatro VM preparadas en el Ryzen, 30/11/2026.** Las cuatro entregas simultáneas quedaron guardadas en PostgreSQL y confirmadas por la API del Lenovo en 3,022 s desde los envíos. En cinco rondas se guardaron 20 de 20 al primer intento. Cada entrega usó una VM nueva y el pico conjunto fue 5,39 GiB de los 8 GiB autorizados. Desde que se pidieron las cuatro VM hasta la cuarta respuesta de la primera ronda transcurrieron 6,757 s. [Tiempos y evidencia de preproducción privada](work/IMP-03-entregas-ryzen-vm-preparadas.md).

**Latencia de cuatro entregas guardadas en el Ryzen, 29/11/2026.** Con el
kit de arranque rápido y consola virtio, en cuatro de cinco rondas las cuatro
entregas quedaron guardadas en PostgreSQL y recibieron HTTP 201 antes de 5 s.
La primera ronda tardó 5,879 s hasta el cuarto guardado y 5,890 s hasta la cuarta
respuesta. Se recuperaron las 20 entregas después de reiniciar la API y se
verificó el retiro de las 20 VM independientes. En un ensayo posterior con
afinidad fija a cuatro núcleos, los últimos guardados de las cinco rondas
tardaron entre 5,054 y 5,379 s. El umbral sigue pendiente en el arranque en frío.
[Tiempos por ronda y comprobaciones](work/IMP-03-latencia-entregas-ryzen.md).

**Cuatro entregas simultáneas en el Ryzen, 29/11/2026.** En cinco rondas de
cuatro estudiantes, las 20 entregas se guardaron al primer envío. El Ryzen
ejecutó cuatro máquinas virtuales simultáneas. Desde el POST hasta la respuesta,
la mediana por entrega fue 5,37 s y el p95 5,67 s. Ninguna bajó de 5 s.
[Aislamiento, tiempos y evidencia](work/IMP-03-cuatro-entregas-ryzen.md).

**Ensayo inicial con un puesto en Lenovo–Ryzen, 29/11/2026.** La API Nest
envió entregas por SSH restringido al ejecutor KVM y las guardó en PostgreSQL.
En cinco olas de cuatro solicitudes se admitieron cinco entregas (mediana
6,43 s, p95 observado 6,59 s) y quince recibieron `RUNNER_BUSY`. Los cuatro
intentos de la última ola quedaron guardados a los 30,43 s con reintentos por
turnos. Tras reiniciar la API y revocar el canal se recuperaron las 18 entregas
de las dos campañas. Ese perfil admitía una VM simultánea y las entregas
tardaron más que el objetivo de 5 s. [Recorrido, evidencia y límites](work/IMP-03-preproduccion-lenovo-ryzen.md).

**Una VM privada ejecutada y retirada en el Ryzen, 29/11/2026.** Se probó
un RUN de suma en la LAN con el kit físico `.13`. Pasó la prueba visible.
El recibo registró una VM creada, cero activas y cero inciertas, con retiro
verificado desde Lenovo y sin cambios en el inventario histórico. La petición
al broker tardó 2,542 s. Este ensayo precedió a la campaña con la API de
preproducción del Lenovo. [Resultados y alcance](work/IMP-03-ensayo-privado-ryzen-2026-11-29.md).

**Consulta de actividades verificada, 29/11/2026.** La API rechazó cuatro
consultas inválidas sin alterar el avance ni los datos persistidos. En Chrome,
la estudiante vio el error, reintentó y recuperó su avance al volver a la
actividad válida. Las dos pruebas usaron las mismas fuentes. La matriz de los
108 escenarios funcionales tiene 92 con comprobaciones completas y 16 parciales.
[Pruebas y alcance de IMP-07](work/IMP-07-coverage.md#actualización-del-29112026).
Los [manuales por rol](plan/08-entrega-y-operacion.md) están preparados para
revisión por sus lectores.

**Preparación de preproducción, 29/11/2026.** El responsable de producto
admitió una VM Linux desechable por ejecución como candidata de preproducción.
El comprobador local contrastó el broker, el huésped y el manifiesto del kit
físico. Faltan el destino efectivo y las mediciones remotas. La plantilla de
Azure Container Apps incorpora la opción de mantener activo el trabajador de
materiales con Storage privado y embeddings. La compilación y las pruebas
locales cubrieron autenticación por identidad administrada y por clave.
El despliegue y la indexación en ese destino siguen pendientes.
[Decisión y comprobador Linux](work/IMP-03-decision-ejecutor-2026-11-16.md),
[viabilidad de Azure](work/IMP-03-prefactibilidad-azure-vm.md) y
[guía del trabajador](../infra/preproduction/README.md).
Azure restringe la F1s en Brazil South para la suscripción estudiantil
consultada. El [Ryzen del laboratorio](work/IMP-03-destino-privado-ryzen.md)
está accesible por la red privada, dispone de KVM y conserva el kit verificado.

**Cierre de actividad y admisión verificados, 27/11/2026.** Pasaron tres casos
en Chrome contra el perfil local de pruebas. Cerrar antes de la admisión
conservó el borrador en modo de lectura y dejó cero intentos. Cerrar después
permitió guardar un único intento, que estudiante y profesor consultaron. Una
entrada que excedía el límite UTF-8 en un byte fue rechazada y el borrador
siguió editable al recargar. [Resultados de IMP-07.03](work/IMP-07-03-cierre-admision-local.md).

**Fallo de guardado verificado en el laboratorio, 26/11/2026.** Chrome confirmó
que la estudiante conserva el borrador tras un error 503 y una recarga. El
proveedor TEST recibió cero llamadas mientras fallaba el guardado. Recuperar
el envío con su clave original dejó un solo intento y un solo ejercicio
completado, visibles también para el profesor. El perfil de prueba tiene sus
propios datos y puertos. [Resultado de IMP-07.03](work/IMP-07-03-fallo-guardado-local.md).

**Recuperación de la demo local, 26/11/2026.** El checkout incorpora respaldo
físico de PostgreSQL y Storage y un ensayo en volúmenes vacíos con los tres
roles. El respaldo `0de0aecb19de` del commit `2c8239a4a55e` pasó el ensayo
con los tres roles en Chrome, la recuperación de intentos y citas y cinco
denegaciones de acceso. Las 109 tablas originales comprobadas conservaron su
contenido. La
[guía de uso](guides/desarrollo-local.md#restaurar-la-demo-desde-un-respaldo)
y el [registro técnico](work/LOCAL-recuperacion-demo-2026-11-26.md) describen
qué se compara y cómo reproducir el ensayo.

**Entorno local y tres roles verificados, 24/11/2026.** Se incorporaron una demo persistente y un perfil de verificación independiente, con preparación, arranque, estado, parada y recuperación. Aprobaron 55/55 casos Cypress, 1.272 pruebas de preproducción, lint, tipos y el escaneo de 45 artefactos por build. La historia conectada aprobó 13 controles HTTP y seis de relectura tras reinicio, conservando cuatro intentos, ayuda/fuente, revisión docente, progreso y auditoría. La preparación repetida no volvió a cargar fixtures. Se comprobó la preservación de 49 archivos protegidos, 220 tablas de DEV/TEST/LAB-EVAL y 22 volúmenes; el formato global conserva una diferencia previa en `infra/runner/README.md`. DEMO quedó activa en `http://127.0.0.1:3300`; IA TEST, sin llamadas Azure ni despliegues. No equivale a aceptación integral de los RF, docente o remota. [Guía local](guides/desarrollo-local.md), [resultados y límites](work/LOCAL-estabilizacion-2026-11-24.md).

**Recuperación corregida y ayuda Azure real, 19/11/2026.** La consulta `help-query-4` prioriza estructura y conceptos sin ejecutar código ni alterar el diagnóstico. Azure05 aprobó calibración con 1/3 positivos nuevos y cero falsos; las reproducciones06–07 conservan ese corpus ya observado. Se identificó y corrigió una pista indebida en FEEDBACK mediante un esquema de generación restrictivo y versionado, conservando los validadores. Azure07 guardó ayuda `SUPPORTED`, fuente original, revisión `ACCEPT` y reintento `SUCCESS`; pasó la observación de navegador para alumno y profesor, con un ACK real. La automatización activó botones por DOM, sin certificar mouse/teclado ni latencia. El último cambio pasó 373 pruebas focales y 19 del arnés. Consumo acumulado: 310 recibos completos, cero inciertos y US$0,004342. Se mantienen máximo total US$5, límites y respaldo TEST, con ambas ayudas de presentación sin consumir. No acredita cobertura pedagógica general ni aceptación docente. [Resultados y evidencias](work/DEMO-recuperacion-fuentes-2026-11-19.md), [guion Azure](guides/demo-profesor-azure.md), [respaldo TEST](guides/demo-profesor-guion.md).

**Respaldo local para el profesor preparado, 19/11/2026.** Lenovo TEST quedó disponible en `http://127.0.0.1:3300`, con 12 comprobaciones de acceso, seis de flujo HTTP y tres de observación en Chrome aprobadas. Se verificaron fuente descargable, intento fallido persistido, ayuda `SUPPORTED` con referencia, lectura real y nuevo intento `SUCCESS`; queda otra actividad con una explicación sin consumir para la presentación del 20/11. Se conservaron los fallos de preparación y sus registros, DEV y el corpus en revisión. La auditoría confirmó cero trabajos pendientes y 12 recibos TEST del lote vigente. Embeddings y generación son simulados; el ejecutor Docker de Lenovo no reproduce la VM individual de 2 GiB del Ryzen. No acredita Azure, p95 ni aceptación docente; el trabajo posterior con Azure se registra arriba. [Guion y arranque](guides/demo-profesor-guion.md), [resultados y límites](work/DEMO-profesor-2026-11-19.md), [preparación Azure](guides/demo-azure-requisitos.md).

**Feedback visible medido y revisión docente preparada, 18/11/2026.** La campaña final TEST en Lenovo completó 100 ayudas en serie y 100 con concurrencia cuatro, con p95 hasta contenido visible de **1305,3/4954,8 ms**. Se verificaron 200 artefactos ligados a las mismas solicitudes, 234 muestras, 763 recibos y cobertura combinada 43/43; el replay no añadió trabajo. Un primer ensayo detectó 429 por anticipar la ventana de cuota antes de preparar la página: se corrigió el evaluador, se conservaron sus fallos y se repitió con una nueva corrida. Pasaron 13 suites y 232 pruebas de evaluación. TEST terminó detenido, con volúmenes y evidencias conservados y DEV intacto. El cuaderno docente contiene 12 documentos y 47 fichas, con revisión humana pendiente. IA TEST y red local: no acredita Azure, rendimiento Ryzen ni aceptación pedagógica. Sin ampliar límites, desplegar ni contratar servicios. [Registro y límites](work/IMP-04-feedback-visible-corpus.md), [reproducción](guides/evaluacion-ayuda-navegador.md), [revisión docente](guides/revision-docente-corpus.md).

**Evaluación Azure preparada offline, 18/11/2026.** Se reutiliza el arnés v2 y se añade un generador local de expediente con candidato/inventario SHA-256, borrador sin autorización, 43 casos adversarios, cuatro casos técnicos de calibración y rúbrica/revisión humana pendientes. El usuario confirmó que aún no tiene recursos Azure; siguen pendientes recurso/perfiles efectivos, autenticación/cuota, precios/presupuesto/autorización y mediciones reales. Aprobaron 530 pruebas locales de IA y evaluación. El arnés no admite directamente el destino físico ni `local-vm` en evaluación; LAB-EVAL aislado sigue siendo la ruta implementada. La medición de navegador debe acompañar las mismas ayudas autorizadas. No hubo inferencias Azure, cambios de límites, despliegue ni contratación. [Preparación, comprobaciones y pendientes](work/IMP-04-preparacion-azure-2026-11-18.md), [guía](guides/preparacion-evaluacion-azure.md).

**Intento, ayuda y reintento verificados en el Ryzen, 18/11/2026.** El perfil local aprobó **3/3 escenarios de navegador**, con seis intentos persistidos, cuatro ayudas y seis VM retiradas: fuente consultable, ausencia de evidencia y fallo de generación con recuperación sin consumir indebidamente una pista. Nueve observaciones SQL independientes confirmaron persistencia antes del proveedor; los reintentos crearon evidencia nueva sin alterar los originales. Se conservaron los registros anteriores de once tablas y los respaldos previos; el laboratorio terminó con 100 intentos, 185 recursos y cero pendientes, servicios/puertos/túnel detenidos. La suite general final aprobó **56/56 suites y 1135/1135 pruebas**. Se conservan la corrida fallida de preparación y un timeout previo de prueba. API/Auth/Storage/PostgreSQL/KVM reales; IA TEST y TXT sintético: no acredita Azure, calidad pedagógica, calibración, p95 remoto ni aceptación humana. Sin cambios a límites, despliegue o contratación. [Resultados y evidencias](work/IMP-04-ayuda-fisica-13.md), [procedimiento](guides/validacion-local-ayuda-13.md).

**Inventario Python y suite de preproducción verificados, 18/11/2026.** Se corrigió la exclusión de cachés Python sin borrar archivos ni relajar la auditoría de fuentes. La suite completa aprobó **52/52 suites y 1019/1019 pruebas**, con los plazos existentes; también pasaron los focos de captura/cobertura, lint y formato. Los tres `.pyc` y los dos respaldos físicos previos conservan tamaños y SHA-256. Queda cerrada la falla de inventario del incremento anterior; esta comprobación no acredita CI integral, despliegue ni aceptación humana. [Cambio, recibos y límites](work/IMP-03-inventario-cache-python.md).

**Apagado físico corregido y verificado, 18/11/2026.** Dos ciclos del candidato final cerraron Kong y PostgREST en 858,817/867,232 ms, incluida la restauración de políticas, bajo el plazo existente de 20 s. Kong terminó con 0; PostgREST conservó 255, identificado como interrupción esperada de su binario fijado y corroborado con señal/log actuales y cero conexiones restantes. Los cinco servicios quedaron detenidos, sin QEMU ni puertos abiertos del laboratorio; 79 tablas, 94 intentos, 179 recursos y evidencia previa se conservaron. Pasaron 40 pruebas focales y se verificó el respaldo en Lenovo. La suite amplia conserva un fallo por bytecode previo en el inventario y tres timeouts cuya repetición aislada pasó; no acredita CI integral. [Registro y límites](work/IMP-03-apagado-servicios-fisico.md), [procedimiento reproducible](guides/apagado-servicios-fisicos.md). Sin cambios al ejecutor `.13`, ampliaciones de límites, despliegues ni contratación.

**Navegador y capacidad local `.13` verificados, 17/11/2026.** Chrome 157 contra el Ryzen aprobó 48/48 pruebas: ocho escenarios funcionales y 40 normales, con p95 hasta resultado renderizado de 4761,700 ms RUN8 y 4515,800 ms SUBMIT8. HTTP final aprobó nueve gates y 40 normales (p95 4630,391867/4461,343316 ms). Capacidad aprobó 24 ofertas, ocho admisiones/VM y 16 rechazos sin estado durable, compartiendo un solo puesto entre dos API. Pasaron recuperación antes de crear VM y después de guardar resultado, 1791 aserciones SQL, 1096 pruebas API, 238 de contratos y 151 web. Se conservan límites y artefactos `.13`; la optimización de permisos mantiene RLS. La auditoría confirmó 176 VMs retiradas, cero pendientes/inciertos y 94 intentos únicos. Los servicios y túneles están detenidos; Kong/PostgREST terminaron con códigos anómalos documentados, sin pérdida de volúmenes. [Cambios, fallos conservados y evidencia](work/IMP-03-navegador-capacidad-13.md) y [reproducción](guides/validacion-local-navegador-13.md). Perfil local caliente por LAN; no acredita RNF remoto, CI integral ni aceptación humana. Sin despliegue ni contratación; AD-ARQ-001 permanece intacta.

**Recorrido HTTP físico de `.13` verificado, 17/11/2026.** En el Ryzen, API NestJS, Auth y PostgreSQL reales aprobaron 40/40 muestras normales de ocho casos: 20 RUN8 con p95 de 4597,111313 ms y 20 SUBMIT8 con p95 de 4389,107517 ms, medidos hasta el último byte HTTP. Pasaron nueve gates funcionales; la campaña creó 47 VMs nuevas, una por admisión efectiva. Un gate adicional creó una VM y aprobó recuperación tras SIGKILL de la API: resultado TIMEOUT ya persistido, un único intento sobre la misma ejecución, mismo boot y prueba de retiro, dos replays idénticos y nueva clave rechazada con admisiones deshabilitadas. Son 48 VMs nuevas entre ambos ensayos. El perfil fue caliente, secuencial y loopback; no acepta navegador, concurrencia ni RNF remoto. Se conservan los límites, el uso opt-in local/test de `local-vm` y AD-ARQ-001, sin despliegue ni contratación. Pasaron también 146 pruebas de API y 25 archivos SQL/1701 aserciones en Lenovo. Los fallos previos se conservan. [Implementación](work/IMP-03-api-local-vm.md) y [evidencia física y límites de aceptación](work/IMP-03-api-fisica-13.md).

**Candidato físico `.13` verificado, 17/11/2026.** Se corrigieron el cierre tardío mediante una reserva de hasta 50 ms dentro del mismo presupuesto y la pérdida de contabilización de tiempo/salida/cgroups cuando hay evidencia válida de OOM. Se conservan la optimización y los límites. En el Ryzen aprobaron 20/20 adversariales, 12/12 repeticiones de los cuatro defectos, 40/40 muestras normales de ocho casos y 2/2 interrupciones del anfitrión. El p95 del ciclo local es 4064,061 ms RUN y 4073,751 ms SUBMIT; el mayor cierre observado en los ensayos de tiempo fue 2956,43832 ms, sin recortar duraciones. Pasaron 653 pruebas del runner, 26 del lanzador y la verificación independiente de recibos. La auditoría confirmó retiro completo y bases intactas; el kit y sus discos se respaldaron y rehashearon en Lenovo. La invocación de laboratorio con hashes sigue en unos 7,485 s p95. API/persistencia, concurrencia, aceptación remota y RNF completo permanecen pendientes; las muestras no certifican tiempo real estricto ni cambian AD-ARQ-001. [Evidencia y reproducción de `.13`](work/IMP-03-candidato-fisico-13.md). Sin despliegue ni contratación.

**Ciclo físico optimizado y adversariales medidos, 17/11/2026.** Con overlays en tmpfs y arranque sin SATA/PS2 innecesarios, el candidato `.12` mantiene sus límites y completa 40/40 muestras RUN8/SUBMIT8: p95 local de 4070,062/4057,414 ms, desde creación de overlays hasta retiro. La invocación de laboratorio con hashes previos/posteriores sigue en unos 7,48 s p95; API, persistencia, concurrencia y RNF completo permanecen pendientes. Aprobaron 16/20 adversariales y las dos pruebas de retiro del anfitrión. Se conservan cuatro fallos: los bucles cerraron 5,80495/2,981394 ms después del presupuesto de 3000 ms, y dos OOM mostraron pérdida de contabilización de tiempo/cgroups en el runner congelado. No se rebajaron pruebas ni límites. El siguiente incremento debe corregir estos dos problemas en un candidato nuevo y repetir sus controles antes de integrar la API. [Cambios, evidencia y reproducción](work/IMP-03-rendimiento-adversarial-fisico-12.md). Sin despliegues ni contratación.

**RUN8 y SUBMIT8 aprobados en Linux físico, 17/11/2026.** En `attempt-02`, dos VMs nuevas del Ryzen completaron ocho casos cada una con salida 0, `measured` y `SUCCESS`. El kit-v2 usa kernel revisión 3 y arnés revisión 2, con raíz virtio y almacén NVMe para evitar la carrera de nombres de disco; la imagen y el bundle `.12` permanecen intactos. Los tiempos cobrados fueron 714,103623/759,542977 ms y los ciclos completos, 8339,79/8789,23 ms para RUN/SUBMIT. Se conservaron los límites de 1 CPU/2 GiB, 128 MiB por cápsula, 3 s totales y 64 KiB de salida. La auditoría confirmó ausencia de QEMU y scratch propios e integridad del paquete original. La meta de 5 s sigue pendiente: estas dos muestras no calculan p95 ni acreditan pruebas adversariales físicas o integración remota. Los fallos previos se conservan en el [registro del kit físico](work/IMP-03-kit-fisico-12.md).

**Anfitrión Ryzen elegible, 17/11/2026.** Ubuntu 24.04.5 LTS está instalado en el SSD Crucial de 240 GB, con kernel 6.8.0-149-generic y acceso SSH por clave desde Lenovo. QEMU/qemu-img 8.2.2 están instalados y `alunza` pertenece a `kvm`. El paquete `.12` mantiene su integridad; el inspector y el preflight congelado terminaron con código 0, sin sudo. Aprobaron las 11 comprobaciones, con `hostEligible=true`, `prepareToolsAvailable=true`, KVM API 12 y `vmStarted=false`. La preparación del anfitrión está cerrada; siguen pendientes las tres bases compatibles del huésped y la ejecución física de `.12`. El [registro de preparación](work/IMP-03-preparacion-fisica-12.md) conserva los reportes nativos, versiones y fallos históricos.

**Preparación física de `.12`, 17/11/2026.** Se verificaron los artefactos congelados y se preparó una transferencia offline con inspector de host, inventario y descriptor pendiente. El usuario arrancó el PC Ryzen desde el USB: las fotografías muestran Linux 6.8.0-139-generic x86-64, virtualización `none` y KVM API 12. El paquete también pasó su verificador en RAM. El resumen fotografiado del inspector aprueba las comprobaciones físicas/KVM, pero devuelve código 2 y `hostEligible=false`: la consulta posterior confirma que `qemu-system-x86_64` y `qemu-img` no están en el PATH de la sesión live. El pendrive Ubuntu en `D:` quedó reparado y pasó la comparación de 954 archivos con la ISO; se retiró el instalador Windows anterior con autorización y se copió/verificó el paquete `.12`, sin formatear. La ejecución del candidato sigue pendiente. Windows y WSL2 no son elegibles; siguen pendientes validar el host, un kernel compatible y dos discos ext4 vírgenes. El kernel histórico carece de `FW_CFG_SYSFS`; su raíz no tiene systemd y resulta incompatible con parte de los binarios disponibles. No se arrancó una VM ni se modificaron `.12` o sus límites. El [registro de preparación](work/IMP-03-preparacion-fisica-12.md) identifica lo disponible, lo rechazado, las comprobaciones y el siguiente paso.

**Costo por caso reducido, 17/11/2026.** El candidato `.12` conserva los límites y reduce arranque/terminación del worker con cargador CJS y pool/tareas WASM de uno. En el A/B sin perfil de WSL2, RUN8/SUBMIT8 de la imagen final completaron ocho casos con 675/598 ms cobrados, frente a 1085/1049 ms de la base; son dos muestras por brazo, no p95. Los fallos de VirtualBox se conservan y la base también aprobó en WSL2: no extrapolar a Linux físico. La imagen final aprobó cold/preparado, límites, 20 regresiones reales y limpieza; 575 pruebas del runner pasaron. El [registro del incremento](work/IMP-03-costo-por-caso.md) separa experimentos, verificaciones e identidades. Está preparado el [guion físico](work/IMP-03-validacion-fisica.md), con control de presupuesto decreciente y recibos de ocho casos. Faltan host físico, artefactos compatibles y ejecución real; AD-ARQ-001 y la aceptación remota mantienen su estado. Sin despliegue ni contratación.

**Incremento local de límites y watchdog, 16/11/2026.** El runner `.11` verifica hoja y ancestro exterior en `cold` y casos 3–8, con una misma frontera por intento. La observación real reveló que el puente necesitaba CAP_KILL para terminar al UID10001; se corrigió manteniendo estudiante sin capabilities y namespace PID privado. Aprobaron identidad, watchdog, salida acumulada de 65536 bytes y OOM directo/de descendientes; se verificó limpieza completa. La aceptación de ocho casos sigue **fallida**: las variantes agotaron 3 s en el quinto/sexto caso. Hay 511 pruebas del runner aprobadas y un [registro con resultados y limitaciones](work/IMP-03-limites-watchdog-local.md). El [arnés de una VM por ejecución](work/IMP-03-vm-por-ejecucion.md) está preparado, con bundle identificado; faltan artefactos Linux compatibles y ensayo KVM físico. No hubo despliegue, contratación ni cambio de proveedor productivo.

**Decisión de viabilidad preparada, 16/11/2026.** La [propuesta PROP-EJEC-001](work/IMP-03-decision-ejecutor-2026-11-16.md) compara Vercel, VM Linux por ejecución, microVM propia y alternativas administradas. Recomienda continuar el candidato Linux con huésped virgen desechable, cerrar los controles comunes de límites/tiempo y medir el ciclo completo antes de elegir destino remoto. La [guía del candidato reproducible](work/IMP-03-candidato-reproducible.md) permite capturar, verificar y restaurar fuentes con manifiesto y SHA-256, sin mezclar evidencia histórica con aceptación actual. La propuesta no modifica AD-ARQ-001 ni acredita un kit Linux nuevo, despliegue o cumplimiento de p95; IMP-03.07 mantiene sus gates pendientes.

**crun configurable y API local medida, 15/11/2026.** Se integró crun 1.31 con identidad fijada, registro durable y reposición después del cierre HTTP. La API compilada y Auth/PostgreSQL reales completaron 200 mediciones: 199 resultados correctos y un `UNKNOWN/CANCELLED` de infraestructura bajo concurrencia. Los p95 fueron RUN/SUBMIT secuenciales 7,908/8,645 s y, con cuatro solicitudes simultáneas, 27,886/30,080 s. La meta de cinco segundos sigue pendiente. La espera por una única pareja domina bajo concurrencia; también hay coste de preparación, servicio y admisión por reducir. Se verificaron 128 MiB agregados, salida acumulada, recuperación tras interrupción y replay, con el ejecutor contenido en 1 CPU/2 GiB. El control de tiempo conserva su presupuesto de 3 s, pero una prueba cerró en 3,348 s y no acredita corte físico exacto. No hubo despliegue ni operaciones sobre los contenedores de otros proyectos. IMP-03.07 remoto e IMP-04 conservan sus bloqueos. [Implementación, métricas, incidencias y evidencia](work/IMP-03-crun-api-local.md).

**crun supera el objetivo local de latencia, 15/11/2026.** El A/B de 50 SUBMIT por runtime, con systemd, RAM, arranques simultáneos y reposición tras cierre, bajó el p95 con espera y limpieza de 5,602 s con runc a 4,651 s con crun 1.31. Cumplieron 41/50 y 49/50; los 100 resultados fueron correctos. El servicio activo también mejoró (p95 3,548→3,115 s). Ambos runtimes pasaron 31 verificaciones de límites y aislamiento, incluidos 128 MiB agregados entre padre e hijos; la cancelación requirió reconciliación, que verificó la limpieza. Se auditaron 348 identidades y cero recursos activos propios, con el Docker habitual intacto. Conviene continuar con crun como candidato e integrar y medir el flujo completo de API localmente; no hubo cambio productivo ni despliegue y la aceptación remota de IMP-03.07 sigue pendiente. [Comparación, alcance y evidencia](work/IMP-03-latencia-linux.md#comparación-de-crun-y-runc-manteniendo-systemd).

**SSH recuperado y limpieza desglosada, 15/11/2026.** La VM había sufrido un kernel panic; un único reinicio del laboratorio recuperó SSH. Los 50 SUBMIT posteriores aprobaron, con p95 instrumentado de 5,662 s y 38/50 bajo 5 s. Por cápsula, el primer `runc.Delete` tomó 173 ms de mediana y el auxiliar, 193 ms. Lanzar e inicializar sus tres procesos ocupó 203 ms; dentro de la destrucción destacó `systemd.stopUnit`, con 43 ms. El siguiente candidato es un A/B privado de crun manteniendo systemd, incluyendo preparación y cierre; no hay mejora demostrada y optimizar solo la inicialización de los dos delete no basta para 5 s. Se verificó ausencia de las 108 identidades y recursos privados, con el Docker habitual intacto y SSH operativo al cierre. [Desglose, modelos y evidencia](work/IMP-03-latencia-linux.md#desglose-de-runcdelete-y-del-auxiliar-de-limpieza).

**Recorrido de salida recuperado y revisado, 15/11/2026.** La campaña guardada completó 50 SUBMIT correctos; p95 instrumentado 5,566 s y 41/50 bajo 5 s. El tramo dominante está dentro de Docker: 330 ms de mediana al retirar la tarea, incluidos 120 ms de `runc.Delete` y 138 ms de una operación auxiliar de limpieza. Conviene concentrar allí un candidato que preserve los controles; ahorrar 225 ms todavía dejaría 5,341 s en el modelo de esta serie. La auditoría de cierre verificó cero recursos privados. Al retomar, SSH no respondió, así que la comprobación actual quedó limitada a los registros y al estado de VirtualBox. [Datos, alcance y recomendación](work/IMP-03-latencia-linux.md#de-la-salida-del-pid-al-shim-containerd-y-docker).

**Resultado y retirada de cápsulas en RAM, 13/11/2026 (Chile).** Con arranques simultáneos y reposición tras el cierre, el p95 de 50 SUBMIT fue 5,012 s; cumplieron 47/50. El paquete llegó en 813/765 ms de mediana (visible/oculto); el `DELETE` y la verificación de ausencia tardaron 43/40 ms. En 20 cápsulas adicionales se localizaron 394 ms de mediana entre la salida del proceso principal y el acuse de Docker. Conviene acortar esa confirmación manteniendo los controles. Se retiraron ambos motores privados y el Docker habitual quedó intacto. [Mediciones, modelo y auditorías](work/IMP-03-latencia-linux.md#entrega-del-resultado-y-retirada-de-cada-cápsula-en-ram).

**Arranques simultáneos frente a escalonados en RAM, 13/11/2026.** En un mismo motor privado de la VM, los p95 desde la llegada del SUBMIT hasta verificar la limpieza fueron 5,225 s y 5,241 s. Cumplieron la meta 44/50 y 46/50, respectivamente; todos los excesos ocurrieron al esperar una pareja. La diferencia de p95 cambia de signo al omitir un par de bloques. Conviene mantener los arranques simultáneos y medir la entrega del resultado y la retirada de cada cápsula. Las 200 cápsulas medidas aprobaron y se verificó la limpieza. [Ensayo y datos](work/IMP-03-latencia-linux.md#arranques-simultáneos-o-escalonados-en-ram).

**Disco frente a RAM para crear y arrancar cápsulas, 13/11/2026.** En la VM, el p95 de 50 SUBMIT por brazo, con espera y limpieza, bajó de 6,767 a 5,871 s. Cumplieron los 5 s 25/50 en disco y 46/50 en RAM. Mejoró la creación en Docker; el p95 del tramo PID → `procReady` no bajó. La prioridad es el resto de `POST /start`, en particular la espera entre registrar la tarea y ordenarle arrancar. Las 200 cápsulas aprobaron sus casos y la auditoría confirmó la limpieza. La meta sigue pendiente. [Ensayo local y datos](work/IMP-03-latencia-linux.md#almacenamiento-temporal-para-la-creación-en-docker-y-la-preparación-hasta-procready).

**Retorno de runc create en la VM, 13/11/2026.** En las 100 cápsulas dominó
el tiempo anterior al retorno de `runc create`. En la última de cada pareja,
el PID → retorno tomó 348 ms de mediana y el retorno → registro, 20 ms.
La prioridad es la preparación inicial dentro de `runc`, en especial hasta
que recibe `procReady`. El p95 del SUBMIT fue 5,668 s. En esta serie, incluso
eliminar todo el tramo PID → retorno daría 5,223 s en el modelo. El inventario
final quedó en cero. [Mediciones y prioridad](work/IMP-03-latencia-linux.md#del-nacimiento-del-pid-al-fin-de-runc-create-y-al-registro-de-la-tarea).

**Creación de la tarea en la VM, 13/11/2026.** En 48/50 parejas, el tramo más
largo de la última cápsula fue desde el nacimiento del PID hasta que el shim
registró su tarea (350 ms de mediana, 544 ms de p95). Conviene localizar el
coste a cada lado del retorno de `runc create`. Los 50 SUBMIT aprobaron ambos
casos y su p95 fue 5,433 s desde llegada hasta limpieza. El inventario del
huésped quedó en cero. [Desglose de los tres tramos](work/IMP-03-latencia-linux.md#del-nacimiento-del-pid-a-la-tarea-creada-la-orden-de-arranque-y-node).

**Arranque antes de Node, 13/11/2026.** En 100 cápsulas, el tramo entre pedir el
arranque y entrar a Node fue siempre más largo que el tramo hasta recibir el
HTTP 204. En la última cápsula de cada pareja fueron 1,246 s y 0,081 s de
mediana, respectivamente. La primera prioridad es la preparación entre el
nacimiento del PID y la entrada al ejecutable. Los 50 SUBMIT aprobaron;
el p95 del runner fue 5,605 s y el inventario final quedó en cero.
[Medición y objetivo de mejora](work/IMP-03-latencia-linux.md#del-post-de-arranque-al-proceso-y-a-la-respuesta-de-docker).

**Preparación de cápsulas en la VM, 13/11/2026.** Mantener la reposición después
del cierre del SUBMIT y optimizar primero el arranque de Docker: fue la fase
más larga de la última cápsula en 49 de 50 parejas. La preparación dio
2,797 s de p95 y el SUBMIT, espera y limpieza incluidas, 5,526 s. Los 50
aprobaron ambos casos; el inventario final quedó en cero. Acortar el arranque
un 40 % daría 4,871 s de p95 en el modelo; falta probar una mejora real.
[Perfil por cápsula y siguiente ensayo](work/IMP-03-latencia-linux.md#preparación-de-las-dos-cápsulas-en-paralelo-después-del-cierre).

**Reposición al recibir el resultado oculto, 13/11/2026.** En el A/B local, el
p95 desde llegada hasta limpieza pasó de 5,855 s a 6,187 s y los envíos en
menos de 5 s pasaron de 33/50 a 38/50. El servicio del SUBMIT que preparó la
siguiente pareja tardó más en 32/40 comparaciones (mediana emparejada +0,518 s).
Las 100 solicitudes aprobaron, se respetó una pareja en reserva y el inventario
final fue cero. [Comparación y evidencia](work/IMP-03-latencia-linux.md#reposición-al-recibir-el-resultado-del-caso-oculto).

**Reposición durante el SUBMIT anterior, 13/11/2026.** En la VM del laboratorio,
el p95 desde la llegada hasta la limpieza subió de 5,340 a 6,045 s al preparar
la siguiente pareja durante el caso oculto. Hubo más envíos bajo 5 s (44/50
frente a 40/50), pero se alargó el servicio del envío que repone en 39/40 pares.
Se respetó el máximo de una pareja en reserva y el inventario quedó en cero.
[Mediciones globales, espera y coste para el envío en curso](work/IMP-03-latencia-linux.md#reposición-durante-el-segundo-caso-del-submit-anterior).

**SUBMIT con dos cápsulas ya arrancadas, 13/11/2026.** En el ensayo A/B de la VM,
el p95 bajó de 7,479 a 5,527 s. La variante consiguió 3,577 s de p95 con la
pareja lista y 5,605 s cuando la llegada tuvo que esperar. Ambos modos aprobaron
50/50 envíos y el inventario final de la VM quedó en cero. El siguiente
experimento propuesto es adelantar la reposición con capacidad acotada.
[Perfil, resultados y recibos](work/IMP-03-latencia-linux.md#comparación-con-dos-cápsulas-de-un-solo-uso-ya-arrancadas).

**Entrega de resultados en el laboratorio, 13/11/2026.** En 50 SUBMIT calientes
de dos casos, todos aprobaron y el p95 del runner fue 6,455 s. Desde el inicio
del proceso hasta recibir el resultado, el p95 fue 2,097 s para la cápsula
visible y 2,191 s para la oculta. El primer experimento propuesto es preparar
ambas cápsulas de un solo uso por adelantado. [Perfil por caso, evidencia y proyección](work/IMP-03-latencia-linux.md#del-arranque-de-cada-cápsula-a-la-entrega-del-resultado).

**Laboratorio persistente en el portátil, 13/11/2026.** Ubuntu Server quedó
operativo en VirtualBox. Tras un apagado ordenado, Windows confirmó por SSH
que Docker tenía la cápsula precargada a los 88,262 s desde el encendido. En
dos SUBMIT del mismo fixture hubo un `TIMEOUT` y un `SUCCESS`, con limpieza
verificada en ambos y tiempos de arranque registrados por caso.
[Configuración, mediciones y recibos](work/IMP-03-latencia-linux.md#laboratorio-persistente-de-virtualbox-13112026).

**Comparación con KVM nativo, 13/11/2026.** La estación disponible ejecuta
Windows 11. Ubuntu en WSL2 dispone de KVM anidado. El tiempo de disponibilidad
del huésped en Linux físico y los arranques individuales de las cápsulas
visible y oculta siguen pendientes de medir en ese entorno.
[Diagnóstico y método del ensayo](work/IMP-03-latencia-kvm.md).

**Perfil de latencia Linux local, 13/11/2026.** En una VM ya activa, el p95 de
RUN fue 3,90 s para un caso y el de SUBMIT con un caso visible y otro oculto
fue 7,88 s. En la solicitud que ocupó el rango p95 de SUBMIT, arrancar las
dos cápsulas tomó 4,12 s. En un reinicio precargado, Docker estuvo disponible
a los 28,50 s del reloj del anfitrión. Conviene medir la disponibilidad
de un huésped virgen y reducir el arranque por caso. La campaña incluyó 256
solicitudes y 62 timeouts, todos con limpieza verificada. El p95 del recorrido
desde Chile y la aceptación de IMP-03.07 siguen pendientes.
[Perfil, recomendaciones y recibos](work/IMP-03-latencia-linux.md).

**Validación Linux local, 12/11/2026.** La cápsula confinó la presión agregada
en las 21 muestras válidas del laboratorio. Se observaron nueve muertes por
memoria y el control externo sobrevivió en todos los casos. Una muestra de la
suma con imagen precargada tardó 8,35 s entre ejecución y auditoría posterior con `docker ps`. Quedan
pendientes el proveedor remoto, su integración y el p95 completo desde Chile.
[Resultados y decisión pendiente](work/IMP-03-ejecutor-linux-validacion.md).

**Respuesta de Vercel, 12/11/2026.** Soporte confirmó que la microVM es la
frontera de recursos que garantiza Sandbox. Docker anidado puede arrancar,
pero Vercel no ofrece un subárbol delegado con límites garantizados para el
contenedor. El HTTP 500 se originó en el Docker Engine de la VM. IMP-03.07
sigue bloqueado para preproducción. Se propone validar primero una VM Linux
desechable por ejecución. El plan incluye una prueba local en la que dos
procesos caben por separado y exceden juntos el presupuesto de 128 MiB.
El cambio de proveedor sigue pendiente de decisión.
[Comparación y plan de validación](work/IMP-03-ejecutor-linux-plan.md) ·
[Respuesta de soporte](work/IMP-03-sandbox.md#respuesta-del-ingeniero-de-vercel-del-12112026).

**Séptimo ensayo Vercel, 12/11/2026.** El observador de solo lectura y
`dockerd` vieron el mismo subárbol de cgroup v2 en São Paulo. Su raíz visible
estaba montada en lectura y escritura, tenía procesos directos y cero
descendientes. CPU, memoria y PID estaban disponibles, con la delegación a
hijos deshabilitada. Moby usaría `/docker` por defecto. Ese grupo estaba
ausente y no se identificó ningún padre ya delegado para las cápsulas.
Se creó una VM y se hicieron
12 llamadas a Sandbox. El inventario final del proyecto confirmó cero VM y
cero snapshots.
[Observación remota y limpieza del séptimo ensayo](work/IMP-03-sandbox.md#séptimo-ensayo-en-são-paulo-del-12112026).

**Diagnóstico local de la cápsula v9.** La estación ejecutó el caso de suma con
los demás proyectos activos y los cuatro límites efectivos. En una VM aislada,
dos condiciones del grupo padre de Docker reprodujeron los seis campos del
fallo de São Paulo. Una bloqueó la creación de subgrupos y la otra impidió
delegar los controladores mientras el padre contenía un proceso. Al revertir
cada condición, la cápsula obtuvo el resultado esperado. Un padre dedicado
funcionó dos veces en local con el padre original aún bloqueado.
[Diagnóstico diferencial y controles](work/IMP-03-sandbox.md#diagnóstico-diferencial-del-sexto-ensayo).

**Sexto ensayo Vercel, 11/11/2026.** En São Paulo, Docker devolvió HTTP 500
al arrancar la cápsula y el supervisor v9 reconoció un fallo de configuración
de cgroup. El contenedor permaneció en `created`, sin inicio ni OOM. El caso
`sync-json-success` terminó como `UNKNOWN` y la API no obtuvo un resultado
estudiantil. Se usaron una VM y 10 de las 36 llamadas autorizadas. El journal
confirmó la ausencia de esa VM y cero snapshots. La aceptación de RUN/SUBMIT
sigue pendiente.
[Registro y evidencia del sexto ensayo](work/IMP-03-sandbox.md#sexto-ensayo-en-são-paulo-del-11112026).

**Diagnóstico de arranque verificado en local, 11/11/2026.** El candidato v9
obtuvo el resultado esperado de `sync-json-success` en Docker 20.10.24/API 1.41
con la cápsula precargada. Al impedir el arranque del runtime en ese huésped,
el supervisor observó HTTP 400 completo y un contenedor creado que nunca
arrancó. Los archivos privados y los contenedores quedaron retirados en ambos
casos. La causa del quinto ensayo en São Paulo sigue indeterminada. El sexto
ensayo empleó el digest `c356719e0558…`.
[Registro y evidencia de v9](work/IMP-03-sandbox.md#diagnóstico-de-start-en-el-candidato-v9).

**Quinto ensayo Vercel, 11/11/2026.** En São Paulo, la imagen privada v8
arrancó Docker, cargó la cápsula y llegó a la petición de arranque del
contenedor. El driver devolvió el marcador fijo de la fase `START` y código 75.
Falta distinguir si Docker respondió con un estado distinto de 204 o si falló
el intercambio de la petición. El caso `sync-json-success` terminó en `UNKNOWN`
tras 19,6 s, sin resultado estudiantil verificable. Se usaron una VM y 9 de las
36 llamadas autorizadas. El journal confirmó la ausencia de la VM y cero
snapshots. El siguiente paso es distinguir localmente ambas condiciones de
`START` antes de otro ensayo. IMP-03.07 sigue abierto.
[Registro IMP-03.07](work/IMP-03-sandbox.md#quinto-ensayo-en-são-paulo-del-11112026).

**Diagnóstico local del driver, 11/11/2026.** La imagen del cuarto ensayo y
el candidato `imp-03-quickjs.8` devolvieron el valor esperado de
`sync-json-success` en Docker 20.10.24/API 1.41. El supervisor y el driver se
invocaron por separado en huéspedes de 1 vCPU y 2048 MB, con la misma cápsula
precargada. El usuario que subió la entrada leyó el resultado `0600` y la
limpieza dejó cero contenedores. En frío, el huésped agotó la espera del
bootstrap y el plazo de importación. La causa del fallo de São Paulo sigue
abierta. La imagen v8 distingue la primera fase fallida sin registrar código,
pruebas ni salida privada. Este candidato pasó al quinto ensayo en `gru1`.
La aceptación de RUN/SUBMIT y su p95 siguen
pendientes. [Registro IMP-03.07](work/IMP-03-sandbox.md#instrumentación-y-verificación-local-del-driver).

**Cuarto ensayo Vercel, 10/11/2026.** El supervisor `imp-03-quickjs.7` arrancó
Docker en São Paulo, comprobó que el daemon anunciaba cgroup v2 con memoria,
swap y límite de procesos, y cargó la imagen de la cápsula. La VM usó la imagen
publicada `03eef7a921c7…`, 1 vCPU, 2048 MB, red `deny-all` y un TTL de 39.826 ms.
Vercel aceptó el comando del driver con HTTP 200. La ejecución falló antes de
leer el resultado privado. El siguiente paso es distinguir localmente si el
driver devolvió un código de salida distinto de cero o escribió en stdout o
stderr. Se usaron **una VM y 9
de 36 llamadas**. Se verificaron la eliminación de esa VM y cero snapshots.
La aceptación de RUN/SUBMIT y de los límites efectivos del proceso estudiantil
sigue pendiente. [Registro IMP-03.07](work/IMP-03-sandbox.md).

**Arranque de Sandbox corregido en local, 10/11/2026.** El candidato
`imp-03-quickjs.7` ejecutó el supervisor por ruta absoluta con elevación
restringida y limpió los archivos de un caso. El bootstrap ahora espera al
daemon cuando Docker 20.10 devuelve solo datos del cliente. La imagen OCI
`03eef7a921c7…` se construyó y verificó localmente antes de su publicación
y del cuarto ensayo en São Paulo.
[Registro IMP-03.07](work/IMP-03-sandbox.md).

**Tercer ensayo Vercel, 10/11/2026.** La VM en São Paulo aceptó la referencia
corregida y recibió los archivos del supervisor. Al intentar iniciar el comando
`node /vercel/sandbox/remote-init.mjs` con `sudo: true`, Vercel respondió HTTP 400
`executable_not_found`. El arranque de Docker y la ejecución de la cápsula siguen
pendientes. El ensayo consumió una VM y 7 de 36 llamadas. Se verificaron la ausencia
de esa VM y cero snapshots. [Registro IMP-03.07](work/IMP-03-sandbox.md).

**Preparación corregida, 10/11/2026.** El generador de campañas ya deriva del
recibo de publicación la referencia completa de equipo, proyecto, repositorio y
digest. Se verificó localmente que el nuevo manifiesto y `SANDBOX_IMAGE` coinciden
y que el adaptador alcanza la carga del supervisor. El próximo expediente está
preparado como borrador para validar Docker anidado en Vercel. [Registro IMP-03.07](work/IMP-03-sandbox.md).

**Segundo ensayo Vercel, 10/11/2026.** La traza identificó `IMAGE_MATCHES` como la
única comprobación fallida. El SDK devolvió la referencia con prefijo de equipo y
proyecto, con el mismo digest publicado. La comparación literal con el nombre
corto rechazó el arranque antes de cargar el supervisor. Se usaron 5 de 36 llamadas
y una VM en São Paulo. Se verificó la eliminación de la sesión y cero snapshots.
En la reproducción local, solicitar la forma con el prefijo observado permitió
llegar a la carga del supervisor con la misma validación de identidad. Docker
anidado y RUN/SUBMIT en preproducción siguen pendientes. [Registro IMP-03.07](work/IMP-03-sandbox.md).

**Primer ensayo Vercel, 10/11/2026.** El ensayo de capacidad en `alunza-preprod`
falló antes de cargar el supervisor. Vercel creó una VM en São Paulo con 1 vCPU,
2048 MB y `deny-all`. De las cinco llamadas al proveedor, una fue de creación y
cuatro de limpieza. Se verificaron la ausencia de la VM y cero snapshots. El motivo
exacto del fallo previo a la carga sigue abierto. Nueve reproducciones locales
aislaron el rechazo por formato de referencia de imagen, por snapshot actual o
de origen y por directorio de sesión relativo. La validación de Docker anidado,
cgroups y RUN/SUBMIT en preproducción continúa pendiente. La imagen privada de
`practice-runner` está publicada y la revisión de retención corresponde al 17/11.
[Registro IMP-03.07](work/IMP-03-sandbox.md).

**IMP-03.07 verificado localmente, 04/11/2026:** integración RUN/SUBMIT con
Vercel, registro durable y recuperación implementados. El [registro](work/IMP-03-sandbox.md)
detalla contratos, pruebas y campañas preparadas. La aceptación en preproducción
sigue pendiente de destinos, credenciales, presupuesto y ensayos reales; no hubo
despliegue ni gasto remoto y producción permanece deshabilitada.

**IMP-07.01 completado en su alcance, 03/11/2026:** auditoría de las 163
obligaciones y control offline en [el registro](work/IMP-07-coverage.md) y la
[matriz única](work/IMP-07-coverage-matrix.json). Su estado y comprobaciones se
consultan en ese registro: validador consistente y 40/40 pruebas focales, sin
omisiones. Separa cobertura estática, evidencia del candidato
auditado, resultados históricos y brechas. No cierra .04 ni la aceptación del
MVP. Sandbox IMP-03.07 se desarrolla en el corte posterior indicado arriba.

**IMP-06.07 verificado funcionalmente, 03/11/2026:** los 16 escenarios originales aprobaron sobre el mismo candidato: seis HTTP, 1.513 aserciones SQL y seis Cypress, más ocho Cypress de regresión .06. Inventario vigente 125/18; contextual conservado 69/10. Tipos, formato, lint, builds, artefactos y pruebas generales/focales aprobados. [Plan](work/IMP-06-governance-phase-plan.md), [matriz](work/IMP-06-governance-phase-matrix.md) y [registro con fallos y resultados](work/IMP-06-governance-phase.md).

La aceptación integral permanece **bloqueada**: el agregador devuelve código 2 por .04 pendiente y CI integral no ejecutada. El catálogo offline `resumption-15` conservó 13.676 archivos y leyó cinco eventos del ETL secundario, pero su procedencia sigue sin acreditarse: **HOLD_UNRESOLVED_SECONDARY_ETL**. No abrió el principal ni reanudó campañas; permanecen **9/17 y 0/1 CI final**. El siguiente asunto es acreditar la procedencia y el mapping del catálogo conservado antes de considerar otra lectura condicionada o reanudar el cierre .04. Aceptación humana/remota, el cierre restante de IMP-07 e IMP-08 siguen pendientes.

**Corte histórico IMP-06.06, 02/11/2026:** checkpoint acumulado `8161b3b` y CSV privado con límites, recuperación idempotente, reautorización y vigencia de 24 horas. Aprobaron 24 HTTP, 1.513 aserciones SQL, upgrade .05→.06, ocho Cypress nuevos y ocho de regresión; p95 generación/descarga API 333/102 ms y recorrido UI 1,77 s. [Plan](work/IMP-06-audit-export-plan.md), [contrato](work/IMP-06-audit-export-dictionary.md) y [registro completo](work/IMP-06-audit-export.md). El diagnóstico offline `resumption-14` preservó 13.654 artefactos y leyó solo dos cabeceras: ETL adicional de ventana posterior, procedencia inconclusa. No califica el sensor ni modifica la parada .04: 9/17 y 0/1 CI final. .07 y aceptación humana/remota siguen pendientes.

**Corte histórico IMP-06.05, 02/11/2026:** visor administrativo implementado y verificado localmente conforme al [plan autorizado](work/IMP-06-audit-read-plan.md). Consulta real, ocho campos operativos, filtros/corte/paginación y registro operativo separado. Aprobaron 9 HTTP, 1.419 aserciones SQL, upgrade .04→.05 y 8 Cypress; p95 local API ≤20,89 ms y navegación 394,5 ms, sin errores. El [diccionario](work/IMP-06-audit-read-dictionary.md) y [registro](work/IMP-06-audit-read.md) conservan contratos, pruebas generales, muestras y límites. No reanuda ni cierra el protocolo .04 descrito abajo; CSV .06, aceptación integrada .07 y aceptación humana/remota siguen pendientes.

**Actualización 02/11/2026:** IMP-06.04 implementado y con focos locales aprobados según
[plan](work/IMP-06-signal-review-plan.md),
[contrato](work/IMP-06-signal-review-dictionary.md) y
[registro de pruebas](work/IMP-06-signal-review.md). El usuario eligió revisión
solo sobre matrícula activa. El cierre integral permanece pendiente: la CI
conserva fallos en la latencia PHASE-07 y en una expectativa anterior de DASH-03
sobre señales ya revisadas. La corrección de esa expectativa afecta solo esa prueba; el registro
conserva su repetición dirigida y la evaluación independiente de ayuda con sus estados reales.

**Decimotercera reanudación, corte histórico del 02/11/2026 (Santiago; `resumption-13`):**
el usuario completó el paso manual con la captura
`capture-20261102T2014038955625` del paquete secuencial. Hubo un solo arranque;
los controles de captura, retención del RAW, muestreo de **24 muestras** y
limpieza aprobaron, y la sesión quedó inactiva.

La única invocación del lector offline congelado se detuvo con
**`RAW_INVENTORY_MISMATCH`**, antes de crear `offline-analysis` y con
**cero lecturas ETL**. El inventario contiene el RAW esperado de **48300032
bytes** y otro ETL de **262144 bytes**, cuyo nombre comienza por
`WPRC_Internal_Collector_`. Su origen y semántica siguen pendientes de
clasificación; el nombre no los demuestra. No se excluyó ese archivo ni se
modificó el guard o repitió la invocación.

La cobertura de la ventana y de las 24 consultas **no fue evaluada**. El sensor
sigue sin calificar y el cierre técnico local permanece **pendiente**. No se
pide otra acción manual ni hubo nuevo E2E, carga o captura durante el análisis;
ON/OFF, ABBA y CI siguen detenidos: **9/17** campañas y **0/1** CI final.
Código activo y B intactos; el
[registro de cierre](work/IMP-06-signal-review-closure.md) conserva la captura,
el rechazo y la evidencia pendiente.

**Duodécima reanudación, corte histórico del 02/11/2026 (Santiago; `resumption-12`):**
quedó preparado y verificado un protocolo de captura **secuencial**, todavía
**no ejecutado**. Conserva **24 lecturas a 1 Hz**, **12 trabajadores**,
**64 KiB × 512 buffers** y guard de **45 s**. Añade un tope de archivo de
**268435456 bytes** (`MaximumFileSize=256`), consultas `QUERY` antes y después
de la carga y conservación obligatoria del ETL RAW original. La lectura
posterior deberá comprobar modo real, pérdidas, identidad, reloj y cobertura
de las 24 consultas antes de aceptar evidencia de estados.

Aprobaron las pruebas focales del controlador, limpieza, consulta de sesión,
helper y lectores; también el preflight con PowerShell 7.6.9, el perfil WPR
y la preparación Node, sin iniciar sesión, consultas reales ni carga.
El paquete de **51 archivos** quedó congelado. Esto verifica la preparación,
no una captura secuencial real, una corrección del sensor ni su calificación.

La autorización del usuario ya existe; queda pendiente la **ejecución manual
elevada por privilegios de Windows**. Se permite un solo intento, con parada
ante pérdida, límite, cobertura insuficiente o limpieza incompleta. El déficit
histórico de **1874,632 ms** permanece conservado y no se atribuye a
sobrescritura circular sin evidencia. Siguen **9/17** campañas y **0/1** CI
final, sin nuevas ON/OFF, ABBA ni CI. Código activo y B intactos; sensor y
cierre técnico local **pendientes**, según el
[registro de cierre](work/IMP-06-signal-review-closure.md).

**Undécima reanudación, corte histórico del 02/11/2026 (Santiago):** el usuario
completó la captura manual con PowerShell 7 elevado y la sesión quedó detenida.
Las **24 muestras**, la carga y la limpieza aprobaron sus controles. El lector
TDH falló al resolver CSwitch v5; un lector offline con Microsoft TraceEvent
3.2.8 fijado y **62 aserciones focales aprobadas** completó la lectura del ETL
original: **831451 eventos scheduler**, sin formas no soportadas.

La lectura completa confirmó **cobertura insuficiente**: el primer evento
scheduler es **1874,632 ms posterior** al primer bracket; las consultas 0 y 1
terminaron antes de ese evento. La auditoría independiente confirmó que no
pueden reconstruirse las 24 consultas con esa evidencia. Se aplica la parada,
sin partición parcial, descarte de muestras ni recaptura. El resultado no
demuestra por sí solo la causa de la ausencia de eventos ni del autocoste.

El paso manual ya terminó, pero el sensor sigue sin calificar y el cierre
local permanece **pendiente**. No hubo nueva carga, ON/OFF, ABBA, campañas
contextuales ni CI durante el análisis: **9/17 y 0/1 CI final**. Código
ejecutable y B intactos; los fallos previos se conservan en el
[registro de cierre](work/IMP-06-signal-review-closure.md). La próxima
medición deberá conservar la ventana completa y demostrar su cobertura antes
de atribuir estados; no se inicia automáticamente ni cambia la aceptación.

**Décima reanudación, corte histórico del 02/11/2026 (Santiago):** el usuario
amplió el máximo autorizado a **17** corridas contextuales; el acumulado sigue
en **9/17** y **0/1** CI final. Un único diagnóstico acotado obtuvo **72 pares
válidos** —12 sin carga inducida y 60 bajo carga— y localizó **99,8836 %** del tiempo de
las **46 llamadas lentas** en la etapa `nativeQuery`, que invoca
`NtQuerySystemInformation` con clase 8. El autocoste original fue **16,05699 %**,
con carga compartida de **92,25 %**, huecos de **0,6968 %** y deriva de reloj
menor a **1 ms**. El inventario de **792 archivos** permaneció estable durante
el ensayo y los tres procesos propios terminaron con código cero.

La inspección estática de la DLL local confirmó que `GetSystemTimes` también
invoca esa clase 8. Estos resultados localizan la frontera costosa; no explican
sus tiempos internos de ejecución o espera ni demuestran una corrección. No se
activó otro candidato, no se calificó el sensor y no hubo nuevas corridas
ON/OFF, contextuales, ABBA ni CI. B permanece intacto y TEST detenido.

El único intento de iniciar ETW fue denegado con **`0x80070005`**; la instancia
quedó confirmada como inactiva. La investigación requiere ahora una acción
manual con privilegios de administrador. El paquete privado y acotado
`resumption-10/etw-run` quedó preparado y verificado: huellas, perfil WPR,
preparación sin carga, pruebas nativas, lector sintético y limpieza. Sus
comprobaciones focales no acreditan una captura ETL real ni una calificación
del sensor. El
[registro de cierre](work/IMP-06-signal-review-closure.md) registra esa
preparación, sus pruebas y límites con sus estados reales. El contexto elevado se usará
solo para investigar el mecanismo del sensor y no permitirá atribuir la causa
de PHASE-08 ni comparar su rendimiento con las corridas anteriores. El cierre
integral de IMP-06.04 permanece **pendiente**; IMP-06.05–.07 y la aceptación
humana/remota siguen fuera de este alcance.

**Novena reanudación, corte histórico del 02/11/2026 (Santiago):** el sensor no
quedó calificado y la parada continúa vigente. Un diagnóstico acotado de
**120 capturas con 12 trabajadores de carga** localizó más del **99,9 %** del
tiempo instrumentado en `os.cpus()` (**23101,84 de 23111,29 ms**). Esto localiza
la llamada costosa en ese ensayo; no demuestra su mecanismo interno ni atribuye
una causa a los fallos históricos.

Se construyó un candidato que leía solo contadores en el mismo proceso y
conservaba la suma y los truncamientos originales. Aprobó **693 pruebas de
preproducción**, **55 aserciones nativas**, **12 comparaciones de lecturas
intercaladas** y un fallo controlado de dependencia con A rojo/B verde.
Sin embargo, la única calificación formal, con **60 s en reposo y 120 s bajo
carga**, lo rechazó: autocoste bajo carga de **28,607 %** frente a **28,888 %**
del original, sobre el límite de **1 %**; en reposo fueron **0,0543 %** y
**0,098 %**, respectivamente. La carga compartida fue **90,88 %**, los huecos
**3,203 %**, la deriva de reloj menor a **2,7 ms**, sin errores ni pérdidas;
los cinco procesos propios finalizaron con código cero.

Eliminar los metadatos no resolvió el autocoste y no se demostró su causa.
El candidato rechazado quedó **archivado y desactivado**: se restauraron
exactamente las fuentes de ejecución anteriores y solo permanecen activos
dos tests nuevos que preservan la contabilidad de tiempo transcurrido y los
huecos. La configuración B del reporter permanece intacta. No se ejecutaron
nuevas corridas ON/OFF, contextuales, ABBA ni CI: el acumulado sigue en
**9/16** contextuales y **0/1** CI final, con TEST detenido y el cierre integral
de IMP-06.04 **pendiente**. El
[registro de cierre](work/IMP-06-signal-review-closure.md) conserva el candidato,
la calificación y sus límites. IMP-06.05–.07 y la aceptación humana/remota
siguen fuera de este alcance.

**Octava reanudación, corte histórico del 02/11/2026 (Santiago):** se registró
antes de ejecutar la calibración **OFF–ON–ON–OFF**, con un máximo global de
**16** corridas contextuales y una única CI final condicionada. Las pruebas
offline de sus controles aprobaron **80/80**. Solo se ejecutó **CAL_OFF1**:
**68 PASS/1 FAIL**, con PHASE-07 concurrente en **4150,8 ms** y PHASE-08
aprobado en **2838,3 ms**.

La serie se detuvo porque el autocoste del sensor común del anfitrión para
tablero concurrente fue **2,036 %**, superior al límite de **1 %**. Sus capturas
registraron una mediana de **1,509 ms**, p95 de **139,866 ms** y máximo de
**456,242 ms** de tiempo transcurrido del propio sensor. La auditoría offline
confirmó la aritmética y que excluir los bordes conservadores no cambia el
rechazo; estas medidas no atribuyen el coste a CPU ni a una llamada concreta.

En ese corte, el acumulado era **9/16** contextuales y **0/1** CI final. No se ejecutaron ON1,
ON2, OFF2, una nueva ABBA ni la CI final. La comparación quedó incompleta y la
causa no estaba demostrada: el cierre integral de IMP-06.04 seguía **pendiente**.
B quedó restaurado e intacto, TEST detenido y las fuentes ejecutables del
repositorio sin cambios. El [registro de cierre](work/IMP-06-signal-review-closure.md)
conserva la evidencia y los límites de esta parada. IMP-06.05–.07 y la aceptación
humana/remota permanecen fuera de este alcance.

**Corte histórico del 02/11/2026 (séptima reanudación, auditoría sin nuevas campañas):** se
recalcularon los **18 p95 y las 9 cargas HTTP** de D_A08, D_B08 y ABBA_A1; las
pruebas offline del análisis aprobaron **15/15**. Coinciden las fuentes comunes,
versiones, definición de la métrica y el oráculo esperado declarado en los
reportes; este último no es un snapshot completo de la base de datos. Las cargas
conservaron tres lectores sostenidos y respuestas válidas; las latencias medias
HTTP bajaron de D_A08 a A1 en las tres superficies.
El diagnóstico ON/OFF también afecta la configuración del build y su autocoste
directo no acota los efectos indirectos. A1 carece de telemetría equivalente:
no se atribuye causalmente su no reproducción de PHASE-08. Seis consultas a
registros históricos de energía/térmicos de Windows terminaron sin errores y
sin eventos coincidentes; esto no prueba estabilidad del anfitrión.
En ese corte, la parada seguía vigente: **8/11** contextuales y **0/1** CI final,
sin B1, B2, A2 ni CI nuevas. B permanecía intacto y TEST detenido. La causa
definitiva y el cierre seguían pendientes; el [registro de cierre](work/IMP-06-signal-review-closure.md)
conserva la procedencia y los límites de esta auditoría.

**Sexta reanudación, corte de campaña del 01/11/2026 (Santiago):** el usuario
amplió el máximo global a **11** corridas contextuales y mantuvo una única CI
final condicionada. Se amplió y calificó el diagnóstico TEST para **tablero y
progreso**, conservando los gates originales y las condiciones de parada.
D_A08 obtuvo **67 PASS/2 FAIL**, los dos fallos previstos: PHASE-07 y PHASE-08
con p95 concurrente de **4481,2** y **3356,7 ms**. Calificó como control A,
con observación válida y **3664/3664** peticiones correlacionadas; no representa
una aceptación del rendimiento.

D_B08 obtuvo **69 PASS**, los seis gates aprobados y observación válida,
con **2253/2253** peticiones correlacionadas. Los p95 concurrentes de PHASE-07 y
PHASE-08 fueron **2777,2** y **2016,1 ms**. La comparación instrumentada respalda
la hipótesis del arnés y cumple la predicción registrada, pero no completa la
confirmación ABBA ni demuestra una causa definitiva.

La nueva **ABBA_A1**, sin diagnóstico adicional, terminó
`2026-11-02T02:23:44.959Z` (01/11 en Santiago) con **68 PASS/1 FAIL**:
PHASE-07 registró p95 concurrente **3962 ms** y PHASE-08 aprobó con **2828,3 ms**.
No reprodujo los dos fallos exigidos para A; el protocolo detuvo automáticamente
la campaña, aunque conservó los 69 casos, las 27 capturas requeridas y las
fuentes estables. No se ejecutaron B1, B2, A2 ni la CI final. Se restauró B y se
detuvo TEST. El acumulado es **8/11** contextuales consumidas, **1/4** corridas
de la nueva ABBA ejecutadas, **0** controles ABBA conformes y **0/1** CI final.
La causa definitiva y el cierre integral de IMP-06.04 permanecen **pendientes**;
el [registro de cierre](work/IMP-06-signal-review-closure.md) conserva resultados,
predicciones y límites. IMP-06.05–.07 y la aceptación humana/remota siguen
separados de esta autorización.

**Antecedentes históricos de cierre, anteriores a la sexta reanudación:**
La [campaña posterior de cierre](work/IMP-06-signal-review-closure.md) conserva
las tres D_A, incluida la ejecución tras corregir la carga anticipada de SDKs de IA:
**68 PASS/1 FAIL/0 SKIP**, banco y fundación aprobados, cinco arranques API de
2,21–4,48 s y PHASE-07 con p95 concurrente **3393 ms**. Su observación fue válida,
con 1460/1460 peticiones correlacionadas; esa corrección no demuestra la causa
de los 100 s históricos de arranque.
Después se identificó trabajo del reporter de Cypress dentro del arnés. La opción
`runnerUi: false` tiene regresión real A/B favorable, conservando reintentos,
errores y viewport. D_B terminó **69 PASS/0 FAIL/0 SKIP**, con observación válida,
1070/1070 peticiones correlacionadas y p95 del tablero de **1809,9/2428,1 ms**
(serie/concurrencia 4), bajo los umbrales originales. El mecanismo del arnés
cuenta con regresión y D_B favorables; el cierre causal final sigue pendiente.
Tras la parada anterior, una nueva autorización amplió el máximo global a **8**
corridas contextuales. A1 terminó `2026-11-02T00:09:03.910Z` (01/11 en Santiago)
con **67 PASS/2 FAIL/0 SKIP/0 pendientes**: PHASE-07 y PHASE-08 superaron el gate
concurrente de 3000 ms, con p95 de **4081,8** y **3110,1 ms**, respectivamente.
El fallo adicional de PHASE-08 detuvo la secuencia; su causa no está demostrada.
Fuentes y protocolo permanecieron congelados y se restauró B. El acumulado es
**5/8** contextuales consumidas, **1/4** corridas ABBA ejecutadas y **0** controles
ABBA conformes; **0/1** CI final. No se ejecutaron B1, B2 ni A2. El
[registro de cierre](work/IMP-06-signal-review-closure.md) conserva la evidencia
y los límites de esta parada.

**Quinta reanudación, corte histórico de investigación del 01/11/2026 (Santiago):** la causa de
PHASE-08 seguía sin atribuirse; el diagnóstico de navegador de aquella etapa solo cubría el
tablero. No se añadió un cambio de rendimiento. La regresión aislada de B obtuvo
dictamen **PASS**, con **2 PASS/1 FAIL centinela**; no acredita una repetición de
los 69 casos contextuales ni de los 103 completos. No hubo campañas nuevas:
siguen **5/8** contextuales consumidas, **1/4** corridas ABBA ejecutadas (A1 rechazada),
**0** controles conformes y **0/1** CI final. Reiniciar ABBA exige cuatro corridas
con solo tres restantes: un mínimo de **9** contextuales globales, sin otras
corridas diagnósticas, excediendo el máximo actual. A1 no se reutiliza ni se
cambian los criterios para aceptarla. El
[registro de cierre](work/IMP-06-signal-review-closure.md) conserva la investigación
y esta limitación; el cierre integral permanece pendiente.

Los cortes históricos siguientes no acreditan aceptación humana/remota.

Corte histórico: **27/10/2026, America/Santiago**, tras el cierre técnico
local del gobierno del banco IMP-06.02 y del detalle docente IMP-06.03, con CI
integral de .03 aprobada 17/17. Este índice resume
evidencia existente; no acredita una
nueva ejecución, aceptación humana ni despliegue. Antes de modificar código,
contrastar este corte con Git y los archivos de la capacidad afectada.

## Qué existe y qué sigue pendiente

| Área                            | Estado comprobado y fuente                                                                                                                                                                                                                                                                     | Límite o trabajo siguiente                                                                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IMP-00 — Fundación              | Workspace, identidad técnica, entorno, CI y ensayos locales: [fundación](work/IMP-00-foundation.md), [CI](work/IMP-00.05-ci-y-cypress.md), [ensayos](work/IMP-00.06-08-ensayos.md).                                                                                                            | Los prototipos históricos y ensayos locales no acreditan proveedores productivos.                                                                                                         |
| IMP-01 — Identidad              | Gobierno institucional, permisos, invitaciones y aislamiento implementados y probados localmente: [registro](work/IMP-01-identity.md).                                                                                                                                                         | La aceptación institucional/CAPSTONE y la operación remota siguen separadas.                                                                                                              |
| IMP-02 — Contenido              | Clases, banco versionado, actividades y editor implementados con el alcance del [registro](work/IMP-02-content.md).                                                                                                                                                                            | Gobierno integral del banco RF-024 se completa en IMP-06; no atribuir a este corte capacidades posteriores.                                                                               |
| IMP-03 — Práctica               | RUN y SUBMIT con Docker, historial, reintentos y progreso mínimo: [práctica](work/IMP-03-practice.md), [envíos](work/IMP-03-submissions.md).                                                                                                                                                   | IMP-03.07/Vercel Sandbox remoto y aceptación productiva pendientes.                                                                                                                       |
| IMP-04 — Ayuda                  | Materiales, ayuda y evaluación probados en TEST: [materiales](work/IMP-04-materials.md), [ayuda](work/IMP-04-help.md), [evaluación](work/IMP-04-evaluation.md). [Demo Azure real](work/DEMO-recuperacion-fuentes-2026-11-19.md) con calibración limitada, ayuda citada y lectura en navegador. | IMP-04.08 integral, mayor cobertura de calibración, evaluación docente y latencia Azure hasta ayuda visible siguen pendientes.                                                            |
| IMP-05 — Progreso y señales     | Cierre técnico local de .01–.08; progreso, reglas, episodios y tablero integrados. [Registro .08](work/IMP-05-acceptance.md) y [matriz](work/IMP-05-acceptance-matrix.md).                                                                                                                     | RF-017 integrado en IMP-06.03; revisión pública RF-019 implementada en .04 con focos aprobados y cierre integral pendiente. Se conservan los límites y antecedentes sin causa demostrada. |
| IMP-06 — Gobierno y seguimiento | Consulta .01 y gobierno .02 verificados localmente; detalle docente .03 con cierre técnico local y CI 17/17. Revisión pública .04 implementada con focos aprobados. [Visor .05](work/IMP-06-audit-read.md) y [CSV .06](work/IMP-06-audit-export.md) verificados localmente.                    | Cierre integral .04 pendiente según su protocolo; aceptación integrada .07 y aceptación humana/remota separadas.                                                                          |
| IMP-07 / IMP-08                 | [Calidad integral](plan/07-calidad-integral.md) y [entrega](plan/08-entrega-y-operacion.md) planificadas.                                                                                                                                                                                      | Verificación global, aceptación, recuperación, manuales y entrega reproducible según sus criterios.                                                                                       |

La CI final local de IMP-06.03 terminó `2026-10-28T02:00:29.275Z` (27/10 en
Santiago): **17/17 etapas**, **2259 Jest**, **221/221 HTTP**, **1216 aserciones SQL**,
**95/95 Cypress** y tres series SUBMIT consecutivas aprobadas. La evaluación de
ayuda TEST aprobó 234 muestras y cobertura 43/43, sin llamadas externas.
Código y documentación permanecieron congelados, incluidos preparación y
evaluación de ayuda: 753 archivos completos idénticos y 599 fuentes con huella
`b04d76eac9d9741d6a880261c3d69ac56c59022c6633067e2e58678529c494e1`.
El [registro .03](work/IMP-06-student-detail.md) conserva pruebas de actualización,
inmutabilidad, rendimiento, fallos anteriores y límites; la documentación de
cierre se actualizó después. La UI del detalle tuvo p95 637,70/1270,10 ms
serial/concurrente con 50 muestras por perfil. Esto mide consulta de ayuda ya
entregada y no cambia el pendiente de latencia de generación visible en navegador.

La CI local de IMP-06.02 terminó `2026-10-27T17:07:42.330Z`: **16/17 etapas
aprobadas**, con 2234 pruebas Jest, 214 HTTP, 1126 aserciones SQL, 88/88 Cypress
y tres gates SUBMIT consecutivos. La evaluación de ayuda rechazó
`CANDIDATE_CHANGED` porque el agente editó documentación durante su preparación;
esa etapa aprobó al repetirla con todos los archivos congelados a las
17:28:18 UTC (234 muestras y cobertura 43/43, proveedor TEST). El
[registro .02](work/IMP-06-bank-governance.md) conserva el fallo, el resultado
de la repetición y el cambio posterior de etiqueta del reporte Cypress.
No se atribuye CI 17/17 al candidato .02.

Como antecedente, la CI local de IMP-06.01 terminó `2026-10-27T04:49:50.805Z` (27/10 en
Santiago): **17/17 etapas**, 83/83 casos Cypress y tres gates SUBMIT
consecutivos. El [registro IMP-06.01](work/IMP-06-bank-read.md) conserva
contratos, muestras, intentos anteriores y límites. Sus 568 archivos de
fuentes mantuvieron la huella
`bc8e8618f567d73b8b5cbd37759dd84e704c30fb21ff15ecc14fa6bb27160b9b`
durante la ejecución; los documentos de cierre se actualizaron después.

Como antecedente, la CI local de IMP-05.08 terminó `2026-10-27T00:12:20.364Z` (26/10 en
Santiago): **17/17 etapas**, con tres gates SUBMIT consecutivos. El
[registro .08](work/IMP-05-acceptance.md) conserva candidato, comandos,
conteos, muestras, fallos anteriores y límites. Su fuente de 549 archivos tiene
huella `daa670b3fca99f41f6a1ff557ca3a2c1fe727aade26012490f01012e23a29029`;
las ediciones documentales posteriores no equivalen a otra CI de producto.

## Dónde consultar cada cosa

| Necesidad                                    | Fuente principal                                                                                                                                             | Cómo mantenerla                                                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Autoridad, alcance y decisiones aprobadas    | [Fuentes y decisiones](../specs/00-fuentes-y-decisiones.md), ERS y artefactos aprobados enlazados.                                                           | Conservar procedencia y alcance; una implementación no modifica por sí sola un requisito.                                                   |
| Requisitos y aceptación                      | [RF](../specs/02-requisitos-funcionales.md), [108 escenarios](../specs/03-flujos-y-criterios-de-aceptacion.md), [calidad](../specs/10-calidad-y-pruebas.md). | Mantener identificadores y comportamiento exigido; enlazar resultados, sin convertirlos en bitácoras.                                       |
| Estructura y responsabilidades implementadas | [Arquitectura](../specs/05-arquitectura.md).                                                                                                                 | Actualizar módulos, fronteras y diagramas cuando cambie la estructura real; distinguir destino productivo de entorno verificado.            |
| Datos y contratos vigentes                   | [Modelo de datos](../specs/06-modelo-de-datos.md), [API](../specs/07-api-y-contratos.md), [señales](../specs/14-progreso-y-senales.md).                      | Resumir semántica y enlazar diccionarios, migraciones y DTO; OpenAPI se genera desde contratos, no se edita para ocultar diferencias.       |
| Secuencia y dependencias                     | [Plan progresivo](plan/README.md), [trazabilidad RF/DEC](plan/09-control-y-trazabilidad.md).                                                                 | Actualizar trabajo pendiente y base reutilizable; conservar cortes fechados como históricos.                                                |
| Evidencia de un candidato                    | Registros por incremento en `docs/work`, con enlaces desde este índice y la trazabilidad.                                                                    | Conservar comandos, resultado, ambiente y límites de cada corrida. Los artefactos `.local` pueden no existir en otra copia del repositorio. |
| Cómo trabajar y retomar                      | [AGENTS.md](../AGENTS.md), [guías](agent/README.md), [inicio](agent/00-inicio-y-contexto.md).                                                                | Referenciar contratos y estado; evitar duplicar fórmulas, resultados o autorizaciones.                                                      |
| Arranque y comprobaciones                    | [README](../README.md), `package.json`, `.env.example` y manuales operacionales enlazados.                                                                   | Documentar comandos existentes y preservar separación DEV/TEST/LAB-EVAL y secretos locales.                                                 |

## Lectura para continuar

1. Leer AGENTS.md y este índice; inspeccionar cambios previos y alcance pedido.
2. Consultar arquitectura y el plan del incremento solicitado. Para IMP-06,
   partir de los registros [.01](work/IMP-06-bank-read.md) y
   [.02](work/IMP-06-bank-governance.md), [.03](work/IMP-06-student-detail.md)
   y la tabla de base existente antes de preparar otro incremento dentro del nuevo encargo.
3. Leer únicamente requisitos, decisiones, contratos y guía del área afectada.
4. Abrir el último registro de esa capacidad y sus evidencias antes de decidir
   qué pruebas repetir. La mera presencia de un script no acredita ejecución.

## Límites que deben seguir visibles

- AD-ARQ-001, AD-IA-001 y las resoluciones de DEC-001/002/005 conservan su
  autoridad. Las concreciones técnicas de DEC-004/006/007 se aplican por
  incremento; no resuelven automáticamente módulos futuros.
- El cierre local no prueba Azure OpenAI, Vercel Sandbox productivo, despliegue
  en Azure/Vercel, CI Linux ni aceptación CAPSTONE. La preparación remota tiene
  su [registro independiente](work/IMP-05-remote-validation.md).
- La ayuda conserva `BROWSER_RENDER_EVIDENCE_UNAVAILABLE`: medir respuesta
  API/persistencia no acredita ayuda visible en navegador. UI .08 mide progreso,
  tablero y reglas; su carga cuatro es un Chrome más tres lectores HTTP.
- La intermitencia SQL015, el pico SUBMIT de la primera CI .08 y los timeouts
  de arranque registrados conservan causa no demostrada. El PASS posterior no
  los convierte en defectos corregidos.
- La [matriz .08](work/IMP-05-acceptance-matrix.md) distingue fixtures
  temporales, datos preparados y ejecución real; E20/backfill queda fuera del
  MVP y E23 conserva su cobertura pura específica.

Actualizar este índice cuando cambie el estado demostrado. Los detalles y
resultados históricos permanecen en sus registros; no reescribirlos como si
hubieran contado con capacidades o pruebas desarrolladas después.

La [consolidación documental del 26/10](work/2026-10-26-consolidacion-documental.md)
registra qué se actualizó y cómo se comprobó la preservación del repositorio.
