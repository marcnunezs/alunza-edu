# Latencia de cuatro entregas guardadas en el Ryzen

El criterio se mide desde un instante común, anterior a los cuatro envíos, hasta el último byte de la cuarta respuesta HTTP 201. Para aprobar una ronda, las cuatro entregas deben terminar en menos de 5000 ms, guardarse a nombre de sus estudiantes y pasar las ocho pruebas del ejercicio. Se comprueban sus identificadores, el contenido guardado y el retiro de cada VM. En la [medición anterior](IMP-03-cuatro-entregas-ryzen.md), las cinco rondas tardaron entre 5,352 y 5,677 s.

## Cambios y método

El puente Lenovo–Ryzen mantiene cuatro canales SSH ordinarios bajo la clave restringida y el permiso temporal del ensayo. Cada canal realiza una operación a la vez y coteja un identificador de respuesta nuevo en cada llamada. El receptor valida el permiso al recibir cada petición. El guardián y los discos de escritura siguen siendo exclusivos de la VM asignada al intento. [Procedimiento de transporte](../../infra/preproduction/RYZEN.md).

El perfil de arranque directo fija el firmware qboot por SHA-256. En el huésped, systemd pone en marcha el motor de contenedores dentro del mismo límite de 1 vCPU y 2 GiB mientras el supervisor verifica el paquete del ejecutor. El supervisor usa el socket privado del motor para comprobar la disponibilidad y la ausencia de contenedores antes y después de las pruebas. El kernel, el paquete de ejecución QuickJS `.13` y la imagen de las cápsulas proceden del kit verificado. Nest solo admite la combinación de imagen, manifiesto y supervisor asignada a cada perfil. [Perfiles admitidos por la API](../../apps/api/src/practice/dedicated-vm-kits.json).

El ejercicio conserva dos casos visibles y seis ocultos. Cada solución tiene un marcador que permite cotejar su salida con el código guardado. El cronómetro incluye la admisión, la ejecución, la comprobación de retiro y la respuesta de la API tras el guardado. Se conservan también las duraciones individuales para poder distinguir el tiempo de una entrega del tiempo del grupo.

El cliente guarda su tiempo monotónico hasta el último byte. Para fechar el guardado se consulta el registro de transacciones de PostgreSQL y se cruza el `xmin` de cada intento con el LSN y la hora de su `COMMIT`. La columna del último guardado utiliza el reloj de pared del cliente y del servidor de datos, con resolución de milisegundos. La columna HTTP procede de un solo reloj monotónico y la API responde después del commit. En los recibos WAL de las primeras campañas, el booleano `allFourSavedBelow5000Ms` usa la cuarta respuesta. Las tablas usan las dos columnas numéricas por separado. [Cliente de la campaña](../../scripts/private-vm-submit.mjs). [Lector de transacciones](../../tests/integration/private-vm-commit-times.mjs).

## Primera ronda de diagnóstico

En la campaña `b0c3932c-0e78-4fb7-bc2b-d29f75ddad70`, PostgreSQL admitió las cuatro solicitudes en puestos distintos. Dos devolvieron HTTP 503 y dos devolvieron HTTP 201 con diagnóstico `UNKNOWN`. Tras la conciliación, los cuatro intentos quedaron guardados como fallos. Tres no llegaron a arrancar VM y una alcanzó el plazo de 30 s. Esta ronda tuvo cero entregas correctas.

Se identificaron dos problemas. En siete medidas, el reloj del Ryzen estaba entre 34 y 46 ms detrás del reloj de la API. La API ahora descuenta 250 ms de los plazos externos que transmite al broker remoto y conserva los límites originales en la base. Si el recurso carece de identidad confirmada, la API reserva ese margen dentro del plazo de limpieza para que el Ryzen pueda observar su estado después de la reserva. PostgreSQL sigue comprobando la fecha y la identidad del comprobante. Por otra parte, el nuevo firmware requería la opción de máquina `smbios-entry-point-type=32` para que Linux expusiera el fabricante y el UUID por DMI. Se verificó que el huésped leyera el mismo UUID que QEMU con esta opción.

## Medición intermedia

La campaña `b3a9f9ee-2580-41dc-b7c8-d80b929a6306` produjo 20 resultados `SUCCESS` en 20 VM y cuatro respuestas HTTP 201 al primer envío por ronda. Quince entregas y tres rondas completas quedaron por debajo de 5 s. El identificador de la transacción que insertó cada intento se cotejó con su registro de `COMMIT` en el WAL de PostgreSQL. Los tiempos desde el inicio común de cada ronda fueron los siguientes.

| Ronda | Último COMMIT (s) | Cuarta respuesta (s) |
| ----: | ----------------: | -------------------: |
|     1 |             5,291 |                5,301 |
|     2 |             4,932 |                4,954 |
|     3 |             4,972 |                4,979 |
|     4 |             4,950 |                4,964 |
|     5 |             5,005 |                5,012 |

El primer POST de la API tenía un coste adicional antes de admitir el intento. En una prueba aislada de Express sobre el mismo WSL, cargar el decodificador de cuerpo JSON al recibir la primera petición ocupó 335 ms. Inicializar el decodificador UTF-8 al arrancar la API redujo esa primera lectura a 3 ms en el ensayo comparativo. La ruta de entregas conserva el mismo parser, las validaciones de entrada y sus límites de tamaño.

Con la precarga de UTF-8 y el kit `cold-devtmpfs-engine-qboot-v2`, la campaña `2c82baa3-4121-479f-83ac-c5240ed94ee2` volvió a guardar 20 resultados `SUCCESS`. Dos rondas consiguieron los cuatro `COMMIT` antes de 5 s. Una ronda también recibió las cuatro respuestas dentro del plazo. El WAL y los últimos bytes de cada ronda arrojaron estas cifras.

| Ronda | Último COMMIT (s) | Cuarta respuesta (s) |
| ----: | ----------------: | -------------------: |
|     1 |             4,965 |                5,010 |
|     2 |             5,009 |                5,018 |
|     3 |             5,026 |                5,041 |
|     4 |             5,036 |                5,052 |
|     5 |             4,971 |                4,982 |

## Consola paravirtual y paquete del ejecutor verificado

El kit `cold-virtio-sealed-runner-qboot-v3` entrega los recibos por una consola virtio. El proceso QEMU recibe entrada de `/dev/null`. El constructor extrae los archivos del ejecutor en la imagen base y verifica su inventario. Cada huésped vuelve a comprobar el inventario y los hashes de los 271 archivos antes de ejecutar el código. El kernel, la cápsula y los límites estudiantiles siguen siendo los del perfil probado. [Preparación del kit](../../infra/runner/linux-vm/cold-profile/prepare.py).

La campaña `4673ceb1-742f-4366-9f34-fa91c67ef46d` empezó con un proceso Nest nuevo y cero VM. Se midieron los primeros cuatro envíos y otras cuatro rondas idénticas. Los cuatro clientes iniciaron sus POST con una separación máxima de 1,1 ms dentro de cada ronda. Desde el instante común anterior al primer POST se obtuvieron estos tiempos.

| Ronda | Último COMMIT (s) | Cuarta respuesta (s) |
| ----: | ----------------: | -------------------: |
|     1 |             5,879 |                5,890 |
|     2 |             4,919 |                4,957 |
|     3 |             4,894 |                4,909 |
|     4 |             4,896 |                4,912 |
|     5 |             4,937 |                4,949 |

Cuatro de cinco rondas cumplieron ambas medidas. Dieciséis de veinte clientes recibieron su respuesta antes de 5 s. La mediana individual fue 4,912 s y el p95 observado, 5,888 s. En la primera ronda, el tramo físico observado desde la identidad del proceso QEMU hasta su recibo terminal duró 5,427–5,492 s. En la segunda, ese tramo duró 4,603–4,674 s. [Mediciones HTTP y tiempos físicos por entrega](../../.local/ryzen-private-submissions/runs/4673ceb1-742f-4366-9f34-fa91c67ef46d/independent-four.json). [Marcas de COMMIT en PostgreSQL](../../.local/ryzen-private-submissions/runs/4673ceb1-742f-4366-9f34-fa91c67ef46d/wal-commits.json).

Se guardaron los 20 intentos al primer envío con sus resultados de dos pruebas visibles y seis ocultas. Las 20 VM tuvieron UUID y discos de escritura distintos. En las cinco rondas se observaron cuatro procesos QEMU simultáneos, con 1 vCPU, 2 GiB y sin NIC. Se verificaron los límites de 128 MiB, 3 s acumulados y 64 KiB de salida, además del retiro de procesos y discos. Una repetición con la misma clave devolvió el intento original en 49 ms. Tras cerrar el canal y reiniciar la API se pudieron leer los 103 intentos acumulados, incluidos los 20 nuevos. [Auditoría del Ryzen](../../.local/evidence/ryzen-latency-channel3-20261129/independent.json). [Lectura después del reinicio](../../.local/ryzen-private-submissions/runs/4673ceb1-742f-4366-9f34-fa91c67ef46d/post-restart-history-68e82fb0-c7a9-411c-9e95-5bc9250a7703.json).

## Ensayo de afinidad de CPU

En la campaña `7ec4db3e-dba2-4da2-bbd2-5bffaaab9812`, cada guardián asignó la vCPU del huésped a un núcleo físico distinto del Ryzen. El hilo se identifica por QMP y se fija antes de permitir que corra el huésped. La prueba usó el mismo kit, la misma carga y otro proceso Nest nuevo. Los 20 intentos quedaron guardados y recibieron HTTP 201. Seis respuestas individuales llegaron en menos de 5 s. Ninguna ronda cumplió el plazo para las cuatro entregas.

| Ronda | Último COMMIT (s) | Cuarta respuesta (s) |
| ----: | ----------------: | -------------------: |
|     1 |             5,379 |                5,389 |
|     2 |             5,150 |                5,168 |
|     3 |             5,152 |                5,162 |
|     4 |             5,055 |                5,068 |
|     5 |             5,054 |                5,090 |

PostgreSQL tenía `fsync=on` y `synchronous_commit=on`. Se tomaron 11 muestras para comparar el reloj de la base con el del cliente en WSL. La consulta de menor latencia tardó 0,879 ms y situó la diferencia entre −0,601 y +1,399 ms, incluida la precisión del reloj del cliente. [Recibo de relojes y configuración](../../.local/ryzen-private-submissions/runs/7ec4db3e-dba2-4da2-bbd2-5bffaaab9812/postgres-clock.json). [COMMIT y respuestas del ensayo de afinidad](../../.local/ryzen-private-submissions/runs/7ec4db3e-dba2-4da2-bbd2-5bffaaab9812/wal-commits.json).

La variante de consola virtio con asignación de CPU a cargo de Linux consiguió el mayor número de rondas completas bajo el umbral. El primer grupo tras habilitar el servicio y el p95 global siguen por encima del objetivo. La afinidad de CPU queda como opción de ensayo.

La auditoría del último ensayo identificó simultáneamente cuatro hilos de vCPU en núcleos físicos distintos en cada ronda. Cotejó los 20 retiros con el inventario y comprobó que el Ryzen quedó sin procesos ni discos de escritura de la campaña. Se revocó el permiso temporal, se retiró la clave y se comprobó que el puente ya no podía operar. [Auditoría física](../../.local/evidence/ryzen-latency-cores4-20261129/independent.json). [Revocación del canal](../../.local/ryzen-private-submissions/runs/7ec4db3e-dba2-4da2-bbd2-5bffaaab9812/transport-verification.json).

## Persistencia al cierre

Con la API reiniciada, el ejecutor desactivado y sesiones de estudiante nuevas se recuperaron los 123 intentos del perfil privado. Son los 39 anteriores, los cuatro fallos del diagnóstico inicial y 80 entregas correctas de las cuatro configuraciones medidas. El cotejo verificó el contenido y la identidad de cada registro. Los cuatro reenvíos con clave repetida recuperaron sus respectivos intentos originales. La base conservó cuatro puestos para el Ryzen y cero limpiezas pendientes. [Historial recuperado](../../.local/ryzen-private-submissions/runs/7ec4db3e-dba2-4da2-bbd2-5bffaaab9812/post-restart-history-56d00225-e728-4932-9bac-e9c57fdc8344.json). [Estado de la base al cierre](../../.local/ryzen-private-submissions/runs/7ec4db3e-dba2-4da2-bbd2-5bffaaab9812/db-retained.json).

El perfil de arranque rápido queda disponible por selección explícita. La prueba terminó con la API, el puente y los contenedores privados detenidos y los volúmenes de PostgreSQL y Storage conservados. Los puertos de la API, Auth y PostgreSQL rechazaron las conexiones de comprobación. [Recibo del cierre](../../.local/ryzen-private-submissions/runs/7ec4db3e-dba2-4da2-bbd2-5bffaaab9812/shutdown-receipt.json). [Reproducción de los dos lanzadores en el Lenovo](../../.local/evidence/ryzen-latency-cores4-20261129/offline-reproduction.json).

## Comprobaciones del código

Pasaron las 1134 pruebas unitarias de la API, las 1341 de preproducción, las 42 pruebas Linux del ejecutor y las 11 del puente. También pasaron las comprobaciones de tipos, lint y formato. El empaquetador incluye la unidad systemd del motor privado. En la prueba de plazos del adaptador Docker, ambos vencimientos se calculan desde una única lectura del reloj para reproducir el intervalo exacto de 10 s entre ellos. Las dos suites Jest finales se ejecutaron en serie con sus límites de tiempo habituales. [Suite API](../../.local/evidence/ryzen-latency-cores4-20261129/api-serial.log). [Suite de preproducción](../../.local/evidence/ryzen-latency-cores4-20261129/preprod-serial.log).
