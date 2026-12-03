# Ayuda con fuentes en el Lenovo

La interfaz, NestJS, Auth, PostgreSQL, Storage, pgvector y la ejecución de JavaScript funcionan en el Lenovo. La demo ordinaria usa TEST. El perfil `local:ai` usa el recurso Azure OpenAI existente para embeddings, generación y verificación con los documentos ficticios de las tres clases. La API conserva el intento y el resultado antes de pedir ayuda. Azure recibe el código guardado, el contexto permitido del ejercicio y los fragmentos autorizados. [Contrato de contexto](../../specs/08-ia-y-procesamiento.md#entrada-a-generación)

## Elegir el perfil para la presentación

Para recorrer la aplicación y pedir ayuda de prueba sin consumir Azure, usa `npm run local:start` y abre `http://127.0.0.1:3300`. En otra terminal, `npm run local:status` identifica el proyecto DEMO y devuelve `ai: TEST_EXPLICIT`. El estudiante puede entregar, pedir una pista y volver a abrir su intento. Presenta esa pista como respuesta del proveedor de pruebas. [Operación de la demo](operacion-demo-local.md)

Para mostrar una ejecución real ya concluida, usa el comando siguiente en el checkout que conserva el expediente. El informe lee archivos locales, identifica `provider: AZURE` y muestra el consumo registrado. Puedes enseñarlo con los servicios detenidos.

```powershell
npm run local:ai -- report --run d2d7b126-5aa4-4eda-8b0f-e78113aa125a
```

En esa corrida, Chrome mostró 100 respuestas respaldadas de 100 clics en una sesión y otras 100 de 100 con cuatro sesiones. Los p95 fueron 7,68 y 7,73 segundos. La validación con preguntas reservadas recuperó una de las dos fuentes pertinentes y se abstuvo correctamente en el ejemplo sin fuente. La utilidad docente de la ayuda sigue pendiente de revisión. [Resultados y límites del ensayo](../work/entrega-local-ia-2026-12-02.md#resultado-del-protocolo-en-chrome)

Para producir una respuesta nueva con Azure, el operador abre el perfil independiente en `http://127.0.0.1:3460/acceso`. La sesión y los intentos pertenecen a su propia base. `environment` y `prepare` permiten llegar a `PREPARED_NO_INFERENCE` sin consumir inferencia. **Al ejecutar `run` empieza el consumo**, incluso antes de abrir Chrome. Se indexan los documentos y se hacen las consultas de calibración. Después, el propio recorrido solicita ayuda. `serve` permite volver a abrir una corrida calibrada de la que aún queden operaciones aprobadas. Entrar o consultar una respuesta guardada no solicita una nueva inferencia. Una subida de material, un trabajo pendiente o una nueva ayuda admitida sí pueden consumir. El cierre conserva el historial y pone fin a la autorización de esa corrida.

## Preparación

Activa Node con `. ./scripts/use-node.ps1`, usa las dependencias del lockfile, compila la API y sus paquetes, prepara Docker y la imagen indicada por `npm run runner:doctor`. En Windows el perfil comprueba el binding loopback de Supabase. Necesita la CLI que prepara `scripts/prepare-loopback-cli.ps1`, Docker Desktop en modo Linux y Chrome. Los consumidores usan web 3460, API 4460 y operaciones 4461. El proyecto local de Supabase es `alunza-edu-laboratorio-local-ai`, con puertos 26420–26424.

Configura dos archivos locales privados, fuera de Git. En PowerShell guarda sus rutas en `$descriptorIA` y `$credencialIA`. El descriptor público contiene las variables `AI_AUTH_MODE`, `AI_AZURE_BASE_URL`, `AI_EMBEDDING_DEPLOYMENT`, `AI_EMBEDDING_MODEL`, `AI_EMBEDDING_DIMENSIONS`, `AI_CONFIGURATION_ID`, `AI_GENERATION_DEPLOYMENT`, `AI_GENERATION_MODEL`, `AI_GENERATION_CONFIGURATION_ID`, `AI_GENERATION_TOKENIZER`, `AI_VERIFICATION_DEPLOYMENT` y `AI_VERIFICATION_MODEL` como cadenas. La credencial contiene únicamente la propiedad `AI_AZURE_API_KEY`. En este perfil se usan el recurso ya existente en North Central US, GPT-4.1 mini de 14/04/2025 y text-embedding-3-small. El descriptor y las tarifas deben corresponder al recurso efectivo. [Modelos y configuración](demo-azure-requisitos.md#perfil-compatible-con-el-adaptador)

```powershell
$corridaIA = [guid]::NewGuid().ToString()
npm run local:ai -- environment
npm run local:ai -- prepare --run $corridaIA --public-env $descriptorIA
```

La preparación coteja los precios vigentes publicados por Azure Retail y crea intentos ficticios por las rutas docentes y estudiantiles. Para solicitar también la medición de 100 ayudas en serie y 100 con cuatro sesiones, añade `--latency` a `prepare` al crear la corrida. La preparación informa la reserva máxima en millonésimas de dólar y conserva el expediente privado bajo `.local/eval-runs/local-ai-<UUID>/`. Después de obtener una calibración válida, el controlador compila y abre la web con la clave **pública** del Supabase local.

## Comprobación con el recurso real

Para una autorización vigente, usa en `$referenciaIA`, `$responsableIA` y `$finIA` su referencia, responsable y vencimiento ISO con zona horaria. El comando solo admite la ventana válida configurada. Conserva los archivos del candidato durante la prueba. La reserva de cada etapa limita llamadas, tokens y costo. Al autorizar, una transacción suma los cargos previos de las corridas cerradas y las reservas completas de las que siguen abiertas en la base de este perfil. El máximo conjunto es USD 5. Los importes provienen del ledger y las tarifas públicas. La factura corresponde al proveedor.

```powershell
npm run local:ai -- run --run $corridaIA --public-env $descriptorIA --credentials $credencialIA --max-usd 5 --approval-ref $referenciaIA --approved-by $responsableIA --expires-at $finIA
npm run local:ai -- report --run $corridaIA
```

La corrida sube los seis originales por la API, espera cada indexación, comprueba la calibración y activa el artefacto contra su registro de base de datos. La validación usa consultas y fuentes relevantes distintas a las del ajuste. Chrome pide una pista durante la interrupción controlada de la integración, vuelve a pedir el mismo nivel tras recuperarla, abre la fuente original y entrega una solución corregida. El verificador consulta ambos intentos para confirmar que conservan su propio código y diagnóstico. La revisión pedagógica corresponde al docente. La métrica de latencia requiere las dos series completas y mide desde el clic hasta la representación visible de esa misma respuesta.

El perfil Azure local admite hasta cuatro ayudas simultáneas. PostgreSQL reclama cada trabajo con su propio identificador de concesión y reserva la llamada dentro del presupuesto antes de enviarla. El cierre del proceso espera los trabajos reclamados. Tras la prueba funcional, el medidor espera a que termine la ventana de cuota y abre las series de 100 ayudas. El perfil de cuatro sesiones respeta seis admisiones por minuto por estudiante y 60 por organización.

Al repetir la medición, `prepare --latency --reuse-clean-from <UUID-de-corrida-cerrada>` permite reutilizar entregas ficticias de esa corrida que aún no recibieron ninguna solicitud de ayuda. Se comprueban estudiante, organización, clase, enunciado, código y diagnóstico, y cada intento ocupa una sola posición. La API ejecuta las entregas que falten. Todas las ayudas, llamadas de Azure, sesiones de navegador y observaciones de la nueva serie son nuevas. La cantidad exigida sigue siendo 100 por perfil.

Para repetir únicamente la serie individual, añade `--latency-profile serial` a `prepare --latency`. El valor `concurrent` selecciona la serie de cuatro sesiones. Cada réplica tiene un identificador nuevo, 25 intentos y 100 acciones. Su presupuesto de evaluación limita el consumo a 300 llamadas externas. El informe enumera el perfil solicitado y se conserva junto al de la campaña anterior. La preparación no llama al recurso Azure OpenAI.

La opción `--calibration-protocol five-per-training-example-1` en `prepare` selecciona el protocolo prospectivo. Reserva cinco mediciones independientes por cada uno de los seis ejemplos de ajuste y una por cada uno de los tres ejemplos reservados. Para acreditar cobertura, cada repetición de un mismo ejemplo debe recuperar material pertinente. Un fragmento irrelevante admisible en una sola repetición invalida ese umbral. La versión del protocolo y de la política del generador quedan en el manifiesto de la corrida.

## Operación y cierre

Dentro de la ventana y de las operaciones aprobadas, `serve` abre la web y la API del perfil y mantiene vigentes los límites del servidor. El cierre de los consumidores conserva la base local. `report` muestra el estado de la corrida y el consumo registrado. Cuando hay mediciones también indica las respuestas respaldadas, las muestras visibles y el p95 de cada serie. El estado de la métrica se calcula contra las 100 respuestas exigidas por serie. Los archivos `report.json` y `functional-browser.json` conservan el detalle después del cierre.

La autorización de una demostración nueva cubre las entregas, los materiales y las operaciones que aparecen en su manifiesto. Durante la etapa funcional, el estudiante ficticio A1 puede entregar `module.exports.solve = n => n * 2;` en el ejercicio del doble y pedir una explicación sobre ese nuevo intento desde la interfaz. La base comprueba el hash, el estudiante, la actividad, la versión del ejercicio, el diagnóstico y la fecha de admisión. Admite una sola corrección nueva con una explicación y carga cualquier llamada a la misma reserva. El recorrido automático consume esa oportunidad. Los demás códigos pueden ejecutarse y entregarse en la aplicación y sus resultados deterministas se conservan. Para otra demostración de IA se prepara y autoriza una corrida nueva dentro del saldo disponible.

Cada serie de rendimiento reserva cuatro solicitudes para cada uno de 25 intentos. Chrome pide una explicación y después tres pistas. Si una pista termina en `NO_EVIDENCE` o `PROVIDER_UNAVAILABLE`, conserva ese resultado y su tiempo. La siguiente solicitud de ese mismo intento pide el nivel que la interfaz mantiene disponible. Cada clic tiene su propia clave y todos cuentan para el tope de cuatro. El p95 visible incluye las degradaciones observadas. El informe indica cuántas de las 100 respuestas quedaron respaldadas y exige las 100 para acreditar el objetivo de entrega. Una pérdida de autorización, un recibo incierto o una medición sin evidencia verificable interrumpe la serie.

Cuando un intento ya no figura entre los diez más recientes, el operador usa el control de paginación del historial y abre su detalle. La medición empieza con el clic en el botón de ayuda. Termina cuando Chrome puede leer el estado, la explicación y la pista aplicable en la respuesta identificada, dentro de la ventana y tras dos fotogramas. Si una respuesta ya admitida pierde su medición, la clave previa permite recuperar la ayuda guardada. El informe conserva la observación incompleta y excluye ese clic del p95 visible.

```powershell
npm run local:ai -- serve --run $corridaIA --public-env $descriptorIA --credentials $credencialIA
npm run local:ai -- close --run $corridaIA --public-env $descriptorIA
npm run local:ai -- stop-environment
```

Detén `serve` con Ctrl+C antes de usar `close`. Conserva los volúmenes de esta base para mantener la contabilidad acumulada. Una respuesta incierta o un fallo de calibración requiere consultar el registro de la corrida antes de decidir si procede un ensayo nuevo. [Evaluación de ayuda en navegador](evaluacion-ayuda-navegador.md)
