# Entregas desde la API privada del Lenovo al Ryzen

El 29/11/2026 el responsable eligió la preproducción privada Lenovo–Ryzen para probar el envío de ejercicios y medir solicitudes simultáneas. La consulta de lectura a la suscripción de estudiante encontró cero Container Apps y cero entornos administrados. La campaña utilizó recursos locales y datos ficticios. Las comprobaciones corresponden a RF-009/010/011 y RNF-REN-02.

## Recorrido y criterio de verificación

Una cuenta de estudiante inicia sesión en Supabase Auth. La API Nest del Lenovo, ejecutada en Linux con `ENVIRONMENT=preproduction`, valida la sesión, admite el SUBMIT y envía la ejecución al broker del Ryzen por SSH. La clave de servicio tiene origen, caducidad y comando restringidos. Cada ejecución usa una VM KVM del kit `.13`. El resultado vuelve a Nest, que comprueba la identidad, el diagnóstico y el retiro antes de exponer el intento.

El cliente mide desde antes del POST hasta el último byte HTTP. Cada entrega usa dos pruebas visibles y seis ocultas. Para las respuestas 201 se cotejan el intento, el código por su huella, el resultado privado, los eventos `ATTEMPT_SUBMITTED` y `EXECUTION_COMPLETED`, y el GET autenticado de ese mismo intento. Para cada 503 se acredita `RUNNER_BUSY`, `Retry-After: 1` y ausencia de clave de operación, intento y VM nuevos. La primera entrega se reenvía con su misma clave de idempotencia.

Hay un solo puesto de ejecución por anfitrión. Cada ola ofrece cuatro solicitudes de estudiantes distintos a la vez y registra las cuatro respuestas. En la última, el arnés reintenta por turnos las tres rechazadas con su clave original, respeta `Retry-After` y mide desde el inicio común. Ese tiempo de grupo incluye las esperas y las comprobaciones del cliente. El producto indica que se puede reintentar.

## Primera campaña

El [informe de la primera campaña](../../.local/ryzen-private-submissions/runs/90fe0823-19f2-4a97-a490-0c756179233c/summary.json) registra nueve entregas confirmadas y nueve retiros. En las cinco olas, la API admitió una de cada cuatro solicitudes. En el registro HTTP en disco faltaron tres latencias individuales de rechazo por escrituras concurrentes desde WSL a NTFS. Se conservan los archivos originales. La [auditoría independiente del Ryzen](../../.local/evidence/ryzen-private-channel-20261129/independent.json) comprobó nueve VMs creadas y retiradas y una simultánea como máximo, con los 708 archivos históricos conservados. El cliente confirmó que la clave revocada ya no daba acceso.

## Medición con el registro corregido

La segunda campaña transcurrió entre las 08:58:59 y las 09:00:12, hora de Santiago. Usó una nueva identidad SSH, un inventario nuevo y la misma API compilada (148 archivos, SHA-256 `37fa6e6d00ac20f69305bee8cdbb699c95f747a9e2789b930cbe97c9fb471e56`). Se grabó una evidencia exclusiva por respuesta y se cotejó con el archivo consolidado. Las 25 respuestas coinciden. Las filas y huellas anteriores permanecieron intactas. [Informe completo](../../.local/ryzen-private-submissions/runs/a1c5f7c2-49d4-4331-9006-33c97a2404e8/summary.json).

| Solicitudes                                               | Muestra | Mediana | p95 observado |
| --------------------------------------------------------- | ------: | ------: | ------------: |
| SUBMIT aceptado al llegar cuatro a la vez                 |       5 | 6,430 s |       6,587 s |
| SUBMIT rechazado con `503 RUNNER_BUSY` en las mismas olas |      15 | 0,563 s |       0,645 s |

La primera entrega de la campaña tardó 10,436 s. Su repetición con la misma clave tardó 0,635 s y devolvió el mismo intento. En cada ola los cuatro POST comenzaron en un intervalo inferior a 1,8 ms. Al reintentar las tres solicitudes ocupadas de la última ola se obtuvieron cuatro entregas guardadas, a 6,431 s, 14,380 s, 22,453 s y 30,428 s desde el inicio común.

Las cinco entregas admitidas bajo concurrencia superaron el objetivo de 5 s de RNF-REN-02. Con cinco muestras el p95 empírico de rango más próximo coincide con el máximo. Se midió la respuesta HTTP de la API privada con un solo huésped simultáneo. La aceptación de G6 incluye otros perfiles, RUN y más muestras. [Registro de las respuestas HTTP](../../.local/ryzen-private-submissions/runs/a1c5f7c2-49d4-4331-9006-33c97a2404e8/http.jsonl), [persistencia por solicitud](../../.local/ryzen-private-submissions/runs/a1c5f7c2-49d4-4331-9006-33c97a2404e8/durable.jsonl) y [recálculo independiente](../../.local/ryzen-private-submissions/runs/a1c5f7c2-49d4-4331-9006-33c97a2404e8/crosscheck.json).

## Persistencia tras reinicio y cierre del canal

Tras revocar las dos identidades SSH, se inició un nuevo proceso de la API con las admisiones desactivadas. Con sesiones nuevas de estudiante se recuperaron las 18 entregas mediante GET, todas con 200, los mismos identificadores y las mismas huellas del resultado. Una conexión nueva a PostgreSQL verificó un resultado y dos eventos por intento. [Relectura de la primera cohorte](../../.local/ryzen-private-submissions/runs/90fe0823-19f2-4a97-a490-0c756179233c/post-restart-readback-f5127226-afc1-41ee-8d61-46fd1fd7f3eb.json) y [relectura de la segunda](../../.local/ryzen-private-submissions/runs/a1c5f7c2-49d4-4331-9006-33c97a2404e8/post-restart-readback-59d1477c-1278-47b7-9c94-7f9933dcd591.json).

La [auditoría de los dos inventarios](../../.local/evidence/ryzen-private-channel-20261129/combined.json) cotejó 18 identidades de VM distintas y un máximo de una simultánea. Cada huésped informó 1 vCPU, 2 GiB y red desactivada; el grupo estudiantil, 128 MiB y cero swap. En el Ryzen quedaron cero VMs y cero procesos del ejecutor. La última ventana cerró a las 09:00:31. El archivo de claves autorizadas original, las imágenes base y el inventario histórico conservaron sus huellas. Desde el Lenovo se confirmó el rechazo de ambas claves y se retiraron las identidades efímeras. [Prueba de revocación del primer canal](../../.local/ryzen-private-submissions/runs/90fe0823-19f2-4a97-a490-0c756179233c/transport-verification.json) y [prueba del segundo](../../.local/ryzen-private-submissions/runs/a1c5f7c2-49d4-4331-9006-33c97a2404e8/transport-verification.json).

## Reproducción

Al cierre del Lenovo se detuvieron Nest, el puente y los contenedores del perfil. Los tres puertos del ensayo rechazaron conexión y se conservaron los volúmenes de PostgreSQL y Storage. [Recibo de cierre del Lenovo](../../.local/ryzen-private-submissions/shutdown-receipt.json).

La [guía del canal privado](../../infra/preproduction/RYZEN.md) detalla la configuración y la retirada. El [arnés de envíos y medición](../../scripts/private-vm-submit.mjs) utiliza la API de dominio y registra las observaciones de persistencia de manera privada. El [expediente del Ryzen](IMP-03-destino-privado-ryzen.md) identifica el hardware y las bases del kit. El [ensayo anterior de un RUN](IMP-03-ensayo-privado-ryzen-2026-11-29.md) midió una llamada directa al broker.
