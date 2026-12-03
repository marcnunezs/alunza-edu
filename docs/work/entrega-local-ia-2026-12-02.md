# Ayuda con documentos en el Lenovo

La web, la API, Supabase, el almacenamiento y Docker se ejecutaron en el Lenovo. Las llamadas de inferencia utilizaron el recurso Azure OpenAI existente, seis documentos ficticios y código estudiantil de prueba. El operador fue el agente de desarrollo. La autorización de la conversación del 02/12/2026 limita el consumo adicional total a USD 5. El registro de la aplicación calcula los importes con la tarifa pública comprobada el mismo día.

La presentación sin consumo usa DEMO en el puerto 3300, cuyo estado informa `TEST_EXPLICIT`. La evidencia Azure de esta acta procede del perfil independiente del puerto 3460. En una instalación nueva la primera inferencia ocurre durante la indexación de documentos, antes del primer clic de ayuda. Con el expediente conservado, el operador puede consultar el informe de Azure sin iniciar servicios ni generar otra respuesta. [Selección y comprobación del proveedor](../guides/ia-azure-local.md#elegir-el-perfil-para-la-presentación)

## Primera medición

La corrida `8023ce7a-1ce7-4687-b0c6-a8760b1485b8` utilizó el candidato `9a2498d7ff0751b68a1d6bc476e4849399bbabd6ee9eebf65ffcc982c267069d` y la consulta `help-query-4`. Seis materiales de A1, A2 y B1 completaron su indexación en PostgreSQL, incluidos los PDF originales. Cinco consultas de ajuste y tres de validación recibieron un vector real cada una. Las clases, temas y archivos del ajuste y de la validación eran disjuntos.

El validador cerró la corrida sin activar el umbral. Entre las muestras de ajuste, la pregunta sobre un límite condicional quedó a una distancia coseno de 0,3756 del manual de funciones y 0,5233 del de condiciones. La pregunta sobre un recorrido quedó más cerca del documento de pruebas (0,5178) que del documento de recorridos (0,5708). La consulta omitía el enunciado público cuando podía analizar la sintaxis y anteponía el tema de funciones a todos esos casos.

Al reconstruir la selección sobre los candidatos almacenados, el mejor umbral admisible en ajuste era 0,3692306251. Cubría uno de tres positivos y admitía cero fragmentos irrelevantes en ajuste. En validación cubría cero de dos positivos y admitía un fragmento irrelevante. La segunda ronda utiliza el enunciado público y tres ejercicios de validación nuevos.

| Registro de la primera corrida    | Valor comprobado |
| --------------------------------- | ---------------- |
| Índices de material listos        | 6 de 6           |
| Llamadas completadas / inciertas  | 14 / 0           |
| Entrada / salida                  | 1.919 / 0 tokens |
| Llamadas de generación / revisión | 0 / 0            |
| Consumo según recibos             | USD 0,000046     |
| Reserva máxima de esta corrida    | USD 0,047868     |

La carpeta privada `.local/eval-runs/local-ai-8023ce7a-1ce7-4687-b0c6-a8760b1485b8/` conserva el reporte y el resumen de la corrida. La web compilada del perfil respondió HTTP 200 en `/acceso`. La calibración impidió llegar a la pista en navegador con este candidato.

## Segunda medición

La corrida `b2d4ac40-96f2-49a9-9d04-e456385d628d`, candidato `7f26749485375ba04973b4447e36ffcb0aaac1a95009d6ba7708ada5ddcc9e58`, usó `help-query-5`. Cada profesor publicó una versión íntegra del mismo archivo sobre su origen existente. Se comprobó la recuperación con las seis versiones vigentes y se conservaron las versiones anteriores. El ajuste aprobó tres de tres positivos, sin fragmentos irrelevantes, con umbral 0,4357906425. La validación con tres ejemplos nuevos aceptó uno de dos positivos, pero la consulta con comillas sin cerrar admitió también un documento de parámetros. El validador detuvo la campaña.

Los 14 recibos de esta segunda corrida corresponden a embeddings con 2.157 tokens de entrada, cero de salida, USD 0,000050 y cero llamadas inciertas. El acumulado de las dos rondas fue USD 0,000096. Los artefactos se conservan en `.local/eval-runs/local-ai-b2d4ac40-96f2-49a9-9d04-e456385d628d/`.

## Calibración y recorrido en Chrome

La corrida `052a6561-8e04-489a-b11a-e69f2c200c49` usó el candidato `165ca5ab5f437275a7357cdbe1d7a2c5c09e8b1fdabeff6ed26278fc4917c64d` y la consulta `help-query-6`. La ruta para código que no se puede analizar conserva el enunciado, el diagnóstico determinista y el código autorizado. Se añadió un ejemplo negativo de sintaxis al ajuste. La validación incluyó tres ejercicios nuevos. El umbral medido fue 0,4357906425. La consulta sobre el parámetro y el valor que espera el llamador recuperó evidencia pertinente. La del objeto mal cerrado se abstuvo. El cálculo de interés compuesto también se abstuvo. Hubo cero fragmentos irrelevantes admitidos y se cubrió uno de dos casos positivos de esta muestra.

En Chrome 158.0.8127.91 el estudiante ficticio A1 abrió su intento `df05d924-8ed2-4795-b8d2-e581d9df7f4f`. Con la integración Azure interrumpida recibió `PROVIDER_UNAVAILABLE`. Se comprobó el código guardado y su diagnóstico `RUNTIME_ERROR`. Al restaurar la configuración, el mismo estudiante recibió una pista de nivel 1 con estado `SUPPORTED`. Descargó `a1-funciones.pdf` a través de la referencia autorizada, con HTTP 200 y `Cache-Control: no-store`, y abrió el PDF en una pestaña de Chrome. El archivo descargado coincidió con el original por SHA-256.

Desde el editor entregó una solución corregida. El intento `93f053ae-dd9f-4624-85e8-018e794263a7` obtuvo `SUCCESS`. El anterior conservó su código y su resultado. La explicación del nuevo intento también devolvió `SUPPORTED`; la autorización para ese código ficticio se aplicó al pedir la explicación desde la interfaz.

La primera ejecución del verificador de navegador intentó cortar la integración mientras se cargaba el panel. El verificador que observó el recorrido completo esperó las capacidades visibles y volvió a abrir la actividad al regresar del PDF. El expediente separa el SHA del verificador de navegador (`40e34aea0395039c007a359e0d209b246dff66f79eb4adb57a92934f4074a0ab`) del SHA del producto autorizado. La compilación web reutilizada compartía fuentes, workspace de contratos, lockfile y configuración pública con el candidato.

El registro de esta corrida contiene 17 llamadas de embeddings, dos de generación y dos de verificación, todas completadas. Registró 6.467 tokens de entrada y 568 de salida, con costo de USD 0,002564. El total observado de las tres corridas fue USD 0,002660. La evidencia de navegación, procedencia y recibos está en `.local/eval-runs/local-ai-052a6561-8e04-489a-b11a-e69f2c200c49/external-browser/`. La revisión pedagógica docente permanece pendiente.

## Primera medición de rendimiento

La corrida `df0e943b-4cde-45eb-a866-c3a57089db59`, candidato `f68b28da52e78f272190bdf5a1f37f96daee7e6fb27c4b83bccf1863d0442db5`, preparó los 60 intentos locales. Se publicaron las seis fuentes y la validación independiente volvió a aceptar una de dos preguntas con evidencia y ninguna cita irrelevante. El verificador versionado completó en Chrome las cuatro comprobaciones funcionales, incluida la explicación del intento corregido.

La cuarta acción de la serie encontró el límite de seis admisiones por estudiante en un minuto. La ventana incluía tres solicitudes del recorrido funcional. Chrome registró el HTTP 429. Pasada la ventana, el mismo estudiante reintentó la misma clave y el navegador confirmó la respuesta respaldada en 13.990,8 ms. La correlación de la observación nativa con el contenido y sus identificadores pasó el verificador. El expediente conserva el rechazo original y el nuevo clic en `resume-after-quota/`. La reanudación por API reconoció el mismo identificador de solicitud.

De las seis ayudas de la serie, cinco fueron respaldadas y una terminó en `PROVIDER_UNAVAILABLE`. En la sexta, el generador respondió HTTP 200 con una referencia que el contrato rechazó como `REFERENCE_NOT_ALLOWED`. Solo había un fragmento autorizado. La serie se detuvo y la meta de 100 ayudas respaldadas por perfil quedó pendiente. El cierre contabilizó 38 llamadas, 18.519 tokens de entrada, 2.309 de salida y USD 0,009919. Las cuatro corridas acumularon USD 0,012579, con cero cargos inciertos.

La política de solicitud `help-generation-request-3` fija los identificadores y el localizador de cada fuente autorizada en la salida estructurada. La revisión también queda limitada a las referencias admitidas del candidato. Se mantienen la validación posterior y las comprobaciones semánticas del revisor. La regresión automatizada cubre una fuente y dos fuentes con localizadores diferentes. La siguiente medición espera a que termine la ventana de cuota de la prueba funcional antes de abrir sus carriles. [Salidas estructuradas de Azure OpenAI](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/structured-outputs)

## Prueba del esquema de citas y tiempos con carga concurrente del equipo

La corrida `8d867d31-d377-4123-9210-71a42da49276` usó el candidato `e3dce81d5e2fd368f53aa93d7b21adc4aca5a8400f1bf4e48609baf659a70553`. Azure indexó los seis documentos, completó las nueve consultas de calibración y validación y procesó las dos ayudas funcionales con el esquema de citas acotado. Chrome mostró una pista respaldada tras la interrupción, abrió el PDF, entregó la corrección y mostró su explicación respaldada.

La serie comenzó en una ventana de cuota libre y con la aplicación caliente. Otras pruebas de Docker y de navegador se ejecutaban en la misma laptop. Estas son las tres observaciones efectivas, en milisegundos. El tiempo en Azure suma los intervalos de las tres llamadas registrados en la base. El tiempo de servidor abarca la admisión y la persistencia de la ayuda. El visible abarca el clic y el contenido pintado en Chrome.

| Acción      | Estado               | Azure | Servidor | Visible |
| ----------- | -------------------- | ----: | -------: | ------: |
| Explicación | SUPPORTED            | 5.083 |    8.218 |  13.153 |
| Pista 1     | SUPPORTED            | 4.662 |    9.239 |  10.348 |
| Pista 2     | PROVIDER_UNAVAILABLE | 5.103 |   17.632 |  25.442 |

La última solicitud alcanzó el plazo interno de 15 s. Las tres llamadas externas devolvieron HTTP 200. Se observaron 1.780 ms desde la admisión hasta el despacho inicial, 4.905 ms entre llamadas y 5.844 ms entre la respuesta externa final y la persistencia del resultado degradado. El intervalo del navegador superó al del servidor en 7.810 ms. La serie se detuvo en su tercer clic. El perfil concurrente aún no había comenzado.

Las cinco corridas dejaron 117 recibos y USD 0,019511 de consumo calculado con las tarifas de los manifiestos. PostgreSQL confirmó los cinco cierres con cero recibos inciertos. El comprobante acumulado está en `.local/eval-runs/local-ai-delivery-20261202-ledger.json` y el desglose de las tres solicitudes en `.local/eval-runs/local-ai-8d867d31-d377-4123-9210-71a42da49276/request-latency-breakdown.json`. La validación local de los contextos guardados tardó 6,38 ms de mediana y 9,50 ms de p95 en 36 repeticiones con el tokenizador caliente.

Para repetir la campaña en una ventana exclusiva se habilitaron hasta cuatro trabajos de ayuda simultáneos en el perfil Azure local. Las cuatro solicitudes autorizadas por intento conservan cualquier degradación visible. Después de una pista degradada, el navegador vuelve a pedir el nivel que continúa disponible. Una prueba con 100 observaciones, 93 respaldadas y siete degradadas produjo un p95 de 16.000 ms y un resultado `FAIL`. La muestra y esos tiempos son de prueba automatizada. Pasaron las 114 pruebas focalizadas del cliente, latencia, evidencia del navegador y perfil local. La medición real en ventana exclusiva sigue pendiente.

## Ensayo en ventana exclusiva del Lenovo

La corrida `fd1feb9a-10b2-4084-9ad0-2ff9406c537c` usó el candidato `143c4ba189672e68feec86df23923511b4e1c955d26269143f51d6585386ad75`. Para preparar sus 60 intentos se reutilizaron 49 entregas ficticias sin solicitudes de ayuda previas y se ejecutaron 11 nuevas. La corrección enviada desde Chrome generó un intento adicional. Los 12 nuevos se ejecutaron con la imagen Docker `sha256:f654873ad5efdc2eb05f97f029a0bf046d25ca6aa74b70cdb433528d1d7acc33`. Las 49 entregas reutilizadas conservan la huella `sha256:99d10926b38fb77cb4ad2f5b99f94905b597ed5649402279937ae1e25ac3c191`. El comprobante `runner-origin-with-browser.json` relaciona cada intento con su ejecución original.

Azure indexó los seis documentos. Las seis consultas de ajuste dieron un umbral de distancia coseno de 0,435790642466086. En las tres consultas independientes de validación se aceptó una de las dos con material pertinente y hubo cero aceptaciones incorrectas. En Chrome, la pista durante la interrupción mostró `PROVIDER_UNAVAILABLE`. Al recuperar la conexión, el mismo estudiante obtuvo la pista uno respaldada, abrió el PDF original y entregó la corrección. La nueva entrega tuvo diagnóstico `SUCCESS` y explicación respaldada. El diagnóstico del primer intento siguió siendo `RUNTIME_ERROR`.

El historial del estudiante presenta diez intentos por página. El operador de Chrome abrió la segunda página para alcanzar una entrega antigua. También esperó a que el botón se estabilizara bajo el puntero antes del clic. Se comprobó ese recorrido en las seis cuentas ficticias, interceptando sus seis solicitudes antes de la red. Ninguna de las dos acciones de navegación fallidas había creado una solicitud en la base. Se preservaron las observaciones originales y se reanudaron con las mismas claves.

La novena solicitud de la serie individual sí produjo una explicación respaldada. El navegador recibió el contenido y las identidades coincidieron. En el primer encuadre de lectura falló la comprobación de visibilidad. El registro conserva 8.801,7 ms hasta ese encuadre y lo marca incompleto. Al reabrir la respuesta persistida, se pudieron leer los 374 caracteres. El tiempo de esa segunda lectura quedó fuera de las mediciones. A partir de la acción siguiente el navegador espera que la respuesta permanezca efectivamente visible tras dos fotogramas, con el cronómetro en marcha.

Una explicación de esa serie terminó en `PROVIDER_UNAVAILABLE` tras un clic de 4.376,9 ms. El recibo de generación registró HTTP 200, 1.000 tokens de entrada y 172 de salida. El validador de la aplicación detectó `DIAGNOSIS_MISMATCH` y mantuvo intacto el diagnóstico del intento. No llegó a la fase de revisión. La política posterior `help-generation-request-4` limita el campo `diagnosis_code` del esquema de generación al diagnóstico ya persistido y mantiene la validación posterior. La corrida que detectó el defecto utilizó la política 3.

| Perfil          | Acciones | Respaldadas | Sin evidencia | Proveedor no disponible | Observaciones visibles | p95 visible | Objetivo documental |
| --------------- | -------: | ----------: | ------------: | ----------------------: | ---------------------: | ----------: | ------------------- |
| Una sesión      |      100 |          97 |             2 |                       1 |                     99 |  7.412,0 ms | Incompleto          |
| Cuatro sesiones |      100 |          98 |             1 |                       1 |                    100 |  8.626,2 ms | Incumplido          |

La distribución individual usa las 99 lecturas verificadas. El perfil de cuatro sesiones incluye cada degradación visible. La meta exige 100 acciones respaldadas por perfil, 100 observaciones verificadas y p95 inferior a 12.000 ms. Se retuvieron dos acciones previas que no llegaron a ser admitidas y el clic admitido de geometría incompleta. El comprobante `browser-200-summary.json` documenta ese tratamiento. La sexta corrida registró 614 llamadas con consumo determinado, 484.878 tokens de entrada, 59.148 de salida y USD 0,278945. Las seis corridas cerradas sumaron 731 llamadas y USD 0,298456, con cero cargos inciertos.

Para una consulta de retorno se compararon las huellas de entrada y configuración, el fragmento, su versión y el vector persistido. En 69 acciones el vector coincidió con el medido durante el ajuste y la distancia fue 0,435790642466086, exactamente en el umbral. Otras tres dieron dos vectores diferentes para esa misma entrada y fragmento, con distancias 0,435840887696434 y 0,435864676726875. La aplicación se abstuvo en los tres casos. El registro saneado conserva esas huellas en `embedding-variation.json`.

## Protocolo prospectivo de repetición

Antes de realizar nuevas inferencias se fijó `five-per-training-example-1`. Los seis ejemplos de ajuste de la corrida anterior conservan sus etiquetas. Cada ejemplo, incluidos los tres negativos, genera cinco consultas idénticas, con recibos de Azure independientes. Para contar un positivo, en las cinco observaciones debe existir una referencia pertinente dentro del umbral. Un fragmento irrelevante dentro del umbral en cualquiera de las observaciones descarta ese umbral. Se conserva el menor umbral observado que maximiza los ejemplos cubiertos. El denominador de ajuste sigue siendo seis.

El primer registro prospectivo asignó el caso de prueba de identidad a `a2-pruebas.pdf`, la lista con delimitador incompleto a `b1-errores.md` y el de permutaciones a ninguna fuente. PostgreSQL rechazó la autorización `c2d83b07-6e30-4ccf-bb30-97dd3d7e6b38`. El estudiante del primer caso pertenecía a A2 y podía leer los dos documentos que también veía el ejemplo de ajuste de esa clase. El registro local conserva `CALIBRATION_HOLDOUT_CONTAMINATED`, cero autorizaciones persistidas, cero llamadas y USD 0 para este intento.

Antes de consultar el proveedor se registró el sustituto `d2d7b126-5aa4-4eda-8b0f-e78113aa125a`. El ajuste utiliza los cuatro documentos de A1 y A2. Los tres ejemplos de validación, incluido el negativo, pertenecen a B1 y solo pueden recuperar sus dos documentos. El nuevo caso sobre cupos por llamada corresponde a `b1-parametros.txt`; los otros dos conservan sus enunciados, soluciones y etiquetas. El manifiesto prospectivo tiene huella `b572bee56fbbf1a95f82d4969af9c4ef824c49989a14390bf66d1c31c3ee7d04`. [Conjunto reservado](../../fixtures/ai/local-calibration-holdout.mjs)

El manifiesto prospectivo prevé 33 observaciones de calibración y 200 acciones nuevas en Chrome. Para ambos perfiles reserva un máximo de 663 llamadas y USD 2,149518. Sumando los seis cierres, su máximo acumulado sería USD 2,447974 dentro del límite de USD 5. El cálculo usa las tarifas comprobadas para la campaña; la autorización comprueba de nuevo el saldo y los precios antes de comenzar. La revisión docente sigue pendiente.

## Resultado del protocolo en Chrome

La corrida `d2d7b126-5aa4-4eda-8b0f-e78113aa125a` completó ambas series el 02/12 a las 16:30:35 UTC. El candidato `319096117c06ebc5fe632a530281d7c7e23ac7ad7e2e161e5e30f9bc9e7bb57a` usó la política `help-generation-request-4`. Antes de autorizarlo se comprobaron los 33 intentos guardados, las fuentes legibles y las versiones vigentes de los seis documentos. Los cuatro archivos y fragmentos de ajuste y los dos de validación tenían identificadores y hashes disjuntos. También eran distintos los ejercicios y grupos entre los dos conjuntos. La comprobación cubrió cada ejemplo negativo.

Azure indexó los seis originales y produjo 33 recibos de calibración con 33 identificadores externos distintos. En las cinco consultas de cada ejemplo positivo de ajuste se encontró al menos un fragmento pertinente. Los tres ejemplos negativos —temperatura, divisor y literal incompleto— conservaron sus cinco observaciones cada uno. El menor umbral con cobertura de tres de tres positivos y cero fragmentos irrelevantes fue 0,435864676726875. Sobre las tres preguntas reservadas, `cupos-por-llamada` recuperó su fuente, `lista-interrumpida` se abstuvo pese a disponer de una fuente pertinente y `permutaciones-de-asientos` se abstuvo como correspondía. La cobertura positiva independiente fue 1/2, con cero aceptaciones falsas.

El estudiante ficticio vio `PROVIDER_UNAVAILABLE` durante la interrupción controlada. Al recuperar el servicio, pidió el mismo nivel de pista, obtuvo `SUPPORTED` y abrió `a1-funciones.pdf` en Chrome con HTTP 200. Desde el editor envió una nueva solución, obtuvo `SUCCESS` y recibió una explicación respaldada. El intento anterior conservó `RUNTIME_ERROR`. El banco reutilizó 48 intentos del cuarto expediente que nunca habían solicitado ayuda. La imagen `sha256:f654873ad5efdc2eb05f97f029a0bf046d25ca6aa74b70cdb433528d1d7acc33` ejecutó los otros 36 intentos del banco y la corrección del navegador. Cada una de las 200 acciones de ayuda produjo una nueva solicitud.

| Sesiones simultáneas | Clics | `SUPPORTED` | Degradadas | Lecturas visibles | p50 visible | p95 visible | Meta de p95 < 12 s |
| -------------------: | ----: | ----------: | ---------: | ----------------: | ----------: | ----------: | ------------------ |
|                    1 |   100 |         100 |          0 |               100 |  6.454,9 ms |  7.676,1 ms | Cumplida           |
|                    4 |   100 |         100 |          0 |               100 |  6.507,9 ms |  7.725,2 ms | Cumplida           |

La séptima autorización cerró con 645 llamadas, 498.463 tokens de entrada, 61.635 de salida y USD 0,287403 según las tarifas registradas. PostgreSQL confirmó los siete cierres, 1.376 llamadas, USD 0,585859 acumulados y cero cargos inciertos. A las 16:31:38 UTC se comprobaron la parada del perfil, sus ocho puertos libres y la conservación de los volúmenes de la base y de Storage. La pregunta reservada sin recuperación y la revisión pedagógica pendiente delimitan lo que esta evidencia permite concluir sobre preguntas nuevas.

En el expediente local de la séptima corrida, `browser-200-summary.json` identifica cada clic por hash, `functional-browser.json` registra el recorrido y `calibration-outcome.json` incluye las 33 observaciones. En `.local/eval-runs/` se conservan `local-ai-delivery-20261202-ledger-7.json`, `local-ai-delivery-20261202-profile-stopped.json` y `local-ai-delivery-20261202-prospective-rejection.json`. [Consulta del informe desde la guía de operación](../guides/ia-azure-local.md#elegir-el-perfil-para-la-presentación)
