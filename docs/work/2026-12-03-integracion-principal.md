# Integración y arranque del repositorio principal

El 3 de diciembre de 2026 se trasladaron al repositorio `alunza-edu` las fuentes de la entrega local y los tutoriales por rol que estaban en el árbol de trabajo del laboratorio. La comparación partió del commit `dd7982d` del principal y del laboratorio en `a265b95` con sus cambios de trabajo. Incorporó 147 archivos nuevos y actualizó 159. Se conservaron los 51 archivos técnicos y documentales exclusivos del principal, incluidos los comprobantes históricos y la exportación SQL de octubre.

## Instalación en el Lenovo

`npm run principal -- prepare` y `npm run principal -- start` seleccionan una instancia de reproducción identificada por la ruta del checkout. En esta instalación, la web responde en `http://127.0.0.1:3360`, la API en `http://127.0.0.1:4360` y el acceso a Supabase en `http://127.0.0.1:23421`. Las pruebas de la integración inicial que siguen utilizaron el perfil TEST. La activación posterior de Azure en esta misma instalación se describe en la [guía del principal](../guides/desarrollo-local.md#tutor-con-azure-en-la-aplicación-principal). Los resultados de las campañas con Azure se conservan en el [acta de diciembre](entrega-local-2026-12-02.md).

Con Node 24.21.0 y npm 11.19.0, `npm ci` instaló 917 paquetes del lockfile. Los cinco enlaces de npm a los workspaces se resolvieron dentro del principal. Se instaló el ejecutable de Supabase para loopback tras cotejar su SHA-256 con la huella fijada en el empaquetador. El perfil creó sus credenciales y volúmenes y aplicó 32 migraciones.

La primera compilación encontró referencias a rutas eliminadas en los tipos que Next.js había generado el 23 de octubre. Las cachés anteriores `apps/web/.next` y `apps/web/.next-e2e` se conservaron en `.local/migracion-principal-20261203/cache-web-octubre`. La segunda preparación compiló la API y la web, aprovechó la base inicializada y terminó en `PREPARED`.

## Pruebas ejecutadas desde el principal

| Comprobación                                      | Resultado                                                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inicio y salud                                    | El controlador alcanzó `LOCAL_READY`. La pantalla de acceso y la disponibilidad de la API respondieron HTTP 200.                                                                                                       |
| Ejecutor Docker                                   | El diagnóstico verificó la imagen, los límites de CPU y memoria, la ejecución de prueba y la retirada de la cápsula.                                                                                                   |
| Recorrido de estudiante, profesor y administrador | `npm run principal -- check` pasó 13 controles. Se probaron publicación, ejecución de JavaScript, cuatro intentos persistidos, ayuda con fuente, revisión de señal, exportación de auditoría y denegaciones de acceso. |
| Navegación y accesibilidad                        | En Chrome 158 pasaron los tres casos de Cypress. Los tres roles se comprobaron con teclado y en seis vistas, a anchos de 1280 y 320 píxeles.                                                                           |
| Tutoriales por rol                                | En Chrome pasaron los diez casos del tutorial, incluidos el cambio de organización, el acceso revocado y el modo de lectura. Se usó el servidor de prueba de los tutoriales en 3387 con sesiones de prueba.            |
| Persistencia tras reiniciar                       | Después de detener y volver a arrancar los servicios, `npm run principal -- read` pasó seis controles y recuperó los cuatro intentos, la ayuda, la revisión docente y la auditoría.                                    |
| Artefactos públicos                               | Se revisaron 45 artefactos del build para comprobar que las credenciales privadas y claves de firma de esta instalación no aparecieran en los archivos servidos al navegador.                                          |
| Tipos, lint y arquitectura                        | Pasaron el control de tipos de los workspaces y Cypress, ESLint y la revisión de 243 archivos y 926 relaciones entre los cinco paquetes.                                                                               |

La primera ejecución de la suite detectó que seis capturas enlazadas desde los informes de IMP-02 e IMP-03 faltaban en el paquete de fuentes. Se incorporaron sus rutas y huellas SHA-256 al empaquetador. La prueba de empaquetado en el principal verificó 1.233 archivos de fuentes y cotejó las huellas de 1.245 entradas del ZIP, incluidos los cinco documentos de la entrega leídos del laboratorio mediante `--office-dir`.

Después de la corrección, `npm test` completó las 224 suites y pasaron los 4.072 casos. La API aportó 1.138 casos, la web 151, los contratos 238, el ejecutor 677, el módulo de ayuda 449 y la preproducción 1.419. La suite del empaquetador cubrió la restauración exacta de las capturas y el rechazo de una imagen alterada.

El control global de formato conservó los ocho avisos de archivos históricos que ya constaban en [la sincronización de noviembre](2026-11-22-sincronizacion-principal.md). El control de cobertura histórica terminó con cero errores y señaló 33 comprobantes opcionales que no están disponibles en el principal. Los perfiles de integración que comparten puertos con la demo activa del laboratorio quedaron fuera de esta corrida.

La comparación de `Evidencias CAPSTONE` abarcó los nombres, las huellas SHA-256 de sus 80 archivos, sus 17 subcarpetas, los tiempos de modificación y el estado de la carpeta en Git. La comprobación no encontró diferencias. Los comandos para operar esta instalación están en la [guía de desarrollo local](../guides/desarrollo-local.md).

## Tutor de Azure en el puerto 3360

En el ejercicio **Sumar dos números**, el historial inicial contenía la misma frase genérica del generador de prueba para una pista y una explicación. La interfaz mostraba inmediatamente debajo el texto del profesor. Tras habilitar Azure se reindexaron los seis originales ficticios. La primera consulta recuperó **Funciones y retorno** en primer lugar, pero la distancia quedó fuera del umbral calibrado. El sistema registró la abstención y solo cobró la consulta de búsqueda.

Las versiones de suma y doble de A1 y B1 tienen ahora un vínculo explícito con su lección sobre retornos. El tutor considera ese vínculo junto con la posición y el contenido del fragmento recuperado, el código entregado y el diagnóstico. Se conserva el umbral de las campañas previas. La generación y la revisión trabajan con el código y la evidencia recuperada. Este ensayo comprueba los casos descritos y deja la valoración de la utilidad pedagógica al profesor.

En **Recorrido local · tres roles**, se obtuvo una explicación nueva para la entrega correcta que ya tenía una explicación simulada. El tutor explicó cómo el llamador recibe el valor de la suma y citó la primera página de **Funciones y retorno**. La respuesta simulada siguió accesible y una segunda petición devolvió la misma explicación real con cero llamadas adicionales. En un intento que calculaba la suma sin devolverla, Chrome mostró la explicación y la primera pista, permitió desplegar el fragmento y descargó el PDF original. La comprobación cotejó su SHA-256 y los recibos de recuperación, generación y revisión.

La comprobación final con la política `help-es-3` explicó que `a + b;` se evalúa y que la función termina con `undefined`. La primera pista preguntó «¿Qué valor devuelve la función actualmente cuando la llamas?». Ambas ayudas citaron la página 1. Las 26 llamadas registradas en el principal, incluidas la indexación y las consultas que terminaron en abstención, sumaron USD 0,009117 según los tokens y las tarifas verificadas. Con USD 0,590201 en los registros previos del mismo recurso, el acumulado fue USD 0,599318 frente al máximo autorizado de USD 5. En ese corte todas las llamadas tenían recibo completo.

## PDF nuevo en una actividad nueva

El 3 de diciembre, con la demo del puerto 3360 y Azure OpenAI, el profesor de A1 creó **Paridad en parejas** y eligió **Identificar un número par** del banco. Desde **Materiales** subió la ficha inédita **Paridad en parejas: el resto y el cociente**, autorizó el uso de su contenido ficticio y comprobó que estaba lista antes de publicar. La actividad y el PDF entraron por la interfaz habitual. [Actividad publicada en el Lenovo](http://127.0.0.1:3360/actividades/bdf59ed4-3a09-4033-9fe5-23d9685fc4a2)

Un estudiante matriculado en A1 entregó `return n / 2 === 0` y obtuvo `FAILED_TEST`. La explicación aplicó al código la distinción entre cociente y resto de la ficha. La primera pista le pidió comparar los resultados de `n / 2` y `n % 2` para distintas entradas. Ambas respuestas citaron la página 1. Desde ambas citas, Chrome descargó el original con SHA-256 `edcebd0c85d29133e9610d9692ca37dd7f95d92934ddfb612e86f8e5c18000f9`. Un estudiante de A2 que intentó abrir la actividad, el archivo y la referencia recibió HTTP 404 en los tres casos. La pista fue específica para el intento, aunque adelantó el operador de resto en el primer nivel. [Ejercicio e historial del estudiante inscrito](http://127.0.0.1:3360/actividades/bdf59ed4-3a09-4033-9fe5-23d9685fc4a2/ejercicios/a2ece384-309c-4355-97e9-f713d7e2bbb9)

La búsqueda semántica recuperó el fragmento del nuevo PDF para ambas ayudas. Las distancias coseno registradas fueron 0,420192 para la explicación y 0,420224 para la pista, ambas por debajo del umbral calibrado de 0,435865.

Desde **Copiar al editor para reintentar**, el mismo estudiante corrigió la comparación y envió el intento `37365fa8-d6a9-46a6-9526-8d1ba399910c`, que obtuvo `SUCCESS`. El historial conservó el intento inicial `85419e6b-47f8-402b-814a-b88ca9c25732` con las dos ayudas leídas. El reintento no generó llamadas adicionales a Azure.

Los siete recibos de Azure corresponden a la indexación del PDF y a la búsqueda, generación y revisión de cada ayuda. El coste registrado fue de USD 0,003433. En el principal quedaron 33 recibos completos por USD 0,012550. Sumados los USD 0,590201 anteriores del mismo recurso, el acumulado fue de USD 0,602751 frente al máximo de USD 5. Las 47 aserciones de base de datos del flujo nuevo incluyen el aislamiento entre actividades y la retirada de la autorización al reemplazar una versión. [Pruebas de autorización y recuperación](../../supabase/tests/030_principal_activity_pdf_consent.test.sql)

## Tres niveles de pista en Paridad en parejas

La petición de corregir la progresión se probó con la misma ficha de A1 y con entregas ficticias nuevas que comparaban `n / 2` con cero. La explicación de cada pista y la pregunta son texto generado y se evalúan juntas al revisar cuánto revelan. El alumno puede abrir por separado el pasaje original del profesor.

La primera revisión (`help-es-4`) produjo los tres niveles en el intento `a9ae93ec-ca04-4cd1-91c1-62fdf87556c5`. Aunque la primera pista omitió el símbolo, pidió sustituir el cociente por lo que sobra y comparar con cero. La segunda mostró el operador alternativo. Estas dos respuestas motivaron la revisión `help-es-5`. Los nueve recibos de la prueba intermedia sumaron USD 0,004980.

En el intento `4d5dce8d-103a-49c5-a066-d54c196e6ea5`, la versión 5 pidió una predicción para 4 y después preguntó por la expresión del alumno con 8. El nivel 3 sugirió probar la operación por separado, pero su explicación afirmó que dividir por dos cuenta parejas completas. Por ejemplo, en JavaScript `9 / 2` devuelve `4.5`. La versión 6 centra la explicación del nivel 3 en una observación del intento y comprueba la interpretación de la operación y lo que queda por decidir al alumno. Los nueve recibos de la segunda prueba sumaron USD 0,004591.

En Chrome, con la versión 6, el estudiante ficticio `student.a2@alunza.test` abrió **Ver intento #5** (`f1af09bc-200e-40a0-89ce-2bb2c6062b5a`) en A1. La primera generación quedó rechazada por el control de contenido y se mostró el aviso de ayuda temporalmente no disponible. El estudiante volvió a pedir la pista 1 sobre el mismo intento. Tras abrir cada pista, pudo solicitar la siguiente. [Ejercicio e historial en la demo](http://127.0.0.1:3360/actividades/bdf59ed4-3a09-4033-9fe5-23d9685fc4a2/ejercicios/a2ece384-309c-4355-97e9-f713d7e2bbb9)

| Nivel | Qué hizo la pista en ese intento                                                                                                                                                                         |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Pidió comparar el resultado esperado para 4 con el que daría el código. La observación y la pregunta dejaron al alumno descubrir la operación alternativa. El fragmento original del PDF estaba plegado. |
| 2     | Señaló la división que el estudiante había escrito y preguntó qué valor produce `n / 2` para 8 y qué se puede deducir de ese valor.                                                                      |
| 3     | Propuso calcular `n % 2` por separado para 8 y 9. El alumno debía obtener los dos resultados e interpretar qué relación tenían con la paridad.                                                           |

Las tres citas enlazaron la página 1 de la ficha docente y las tres descargas coincidieron con el original por SHA-256. Volver a enviar la misma solicitud recuperó cada pista guardada. Después de leer la tercera, la interfaz deshabilitó la siguiente solicitud y la API rechazó una cuarta con HTTP 422.

La última ronda costó USD 0,005474, incluidos USD 0,000798 de la generación rechazada y su búsqueda. Las tres rondas sumaron **USD 0,015045**. El principal quedó con 62 recibos completos y USD 0,027595 de consumo registrado. Con el histórico del mismo recurso, el acumulado fue **USD 0,617796 de USD 5**.
