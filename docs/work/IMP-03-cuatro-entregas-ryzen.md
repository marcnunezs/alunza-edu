# Cuatro entregas simultáneas en el Ryzen

El 29/11/2026 se amplió el perfil privado Lenovo–Ryzen para medir cuatro SUBMIT concurrentes. El criterio por entrega es recibir la confirmación HTTP de un intento guardado en menos de 5000 ms. El criterio de aislamiento exige una VM virgen por entrega, su identidad y retiro comprobados, los límites por huésped y proceso, y que el resultado de cada estudiante corresponda a su código.

## Capacidad

La [migración de PostgreSQL](../../supabase/migrations/20261129192952_practice_local_vm_host_slots.sql) permite fijar entre uno y cuatro puestos por host. Por defecto hay uno. Cada reserva ocupa un puesto durable compartido entre RUN, SUBMIT y las réplicas de la API hasta verificar su retirada. El [broker de varios puestos](../../infra/runner/linux-vm/slots_broker.py) utiliza un inventario con exclusión mutua y el guardián del kit físico `.13` para cada VM. Los huéspedes comparten las imágenes base selladas de solo lectura. Cada uno tiene discos de escritura, identidad y directorio de ejecución propios.

El Ryzen informó 12 CPU lógicas y 14,77 GiB de memoria disponible en la revisión inicial. Cuatro huéspedes requieren 8 GiB de capacidad, además de las bases selladas y un margen de 2 GiB para el anfitrión. El broker vuelve a comprobar la memoria al admitir. El puente reutiliza una conexión SSH autenticada y abre un canal restringido por operación. La [guía de operación](../../infra/preproduction/RYZEN.md) describe la autorización y la revocación.

## Medición

Se conservan las dos pruebas visibles y las seis ocultas del [ensayo anterior de un puesto](IMP-03-preproduccion-lenovo-ryzen.md). El [arnés](../../scripts/private-vm-submit.mjs) toma el tiempo desde antes de enviar el POST hasta el último byte de la respuesta de la API. Las sesiones de estudiante están autenticadas antes de empezar. Se mide cada grupo de cuatro desde un inicio común, incluidos sus rechazos o fallos.

En la primera prueba, una entrega se guardó en 8,85 s y tres recibieron HTTP 503 antes de crear un intento. En ese momento la API importaba el paquete del ejecutor al atender su primera entrega. En un proceso Node recién iniciado, la importación bloqueó el bucle de eventos durante 3,80 s. PostgreSQL registró dos esperas de bloqueo de admisión que alcanzaron su límite y una transacción inactiva vencida. Solo llegó a arrancar una VM. Se conservó ese intento junto con los 18 existentes.

Se trasladó esa importación al arranque de NestJS para el proveedor `local-vm`. La API queda lista después de cargar el ejecutor. La corrección conserva los tiempos de espera, la verificación de identidad y el arranque de una VM nueva por entrega. Las mediciones siguientes corresponden al servicio reiniciado con la corrección y a solicitudes nuevas.

## Resultados de las cinco rondas

Las veinte entregas recibieron HTTP 201 al primer envío. **Ninguna bajó de 5 s.** El mínimo fue 5,300 s, la mediana 5,372 s, el p95 5,674 s y el máximo 5,676 s. La mediana usa el promedio de las dos observaciones centrales y el p95 el rango 19 de 20. La columna del grupo mide hasta la última de sus cuatro respuestas. Los inicios de los cuatro POST estuvieron separados por menos de 1,6 ms en cada ronda.

| Ronda | Envío A (s) | Envío B (s) | Envío C (s) | Envío D (s) | Grupo completo (s) |
| ----: | ----------: | ----------: | ----------: | ----------: | -----------------: |
|     1 |       5,668 |       5,676 |       5,674 |       5,670 |              5,677 |
|     2 |       5,352 |       5,329 |       5,336 |       5,348 |              5,352 |
|     3 |       5,385 |       5,386 |       5,378 |       5,387 |              5,387 |
|     4 |       5,386 |       5,312 |       5,366 |       5,382 |              5,386 |
|     5 |       5,301 |       5,300 |       5,358 |       5,358 |              5,359 |

La mediana para completar el grupo fue 5,386 s. Como referencia, en la prueba anterior con un único puesto, el grupo que se reintentó por turnos terminó a los 30,43 s.

## Aislamiento y tiempos del ejecutor

En las cinco rondas se observaron simultáneamente cuatro procesos QEMU en el Ryzen. Se cruzaron el PID y la hora de arranque de cada proceso con el UUID del huésped, los recibos del ejecutor, el intento persistido y la respuesta HTTP. Las 20 entregas tuvieron 20 arranques distintos y ocuparon los puestos 1 a 4 en cada ronda. Cada programa imprimió su marcador exclusivo en ambas pruebas visibles. El cotejo verificó el código guardado, el estudiante y el resultado de cada intento. Las seis pruebas ocultas pasaron en cada VM.

Cada huésped tenía 1 vCPU, 2 GiB de RAM y la red deshabilitada. El código del estudiante se ejecutó con 128 MiB, sin swap, con 3 s acumulados de presupuesto y hasta 64 KiB de salida. Se comprobó el retiro de cada proceso y disco de escritura. La autenticación SSH reutilizada por la API se confinó al anfitrión. Los huéspedes carecían de interfaz de red.

| Tramo observado                                                                      | Mediana (s) | p95 (s) |
| ------------------------------------------------------------------------------------ | ----------: | ------: |
| Solicitud HTTP completa, incluido el guardado                                        |       5,372 |   5,674 |
| Desde la identificación de QEMU hasta el recibo de retiro                            |       4,644 |   4,707 |
| Ejecución de las ocho pruebas dentro del huésped, incluida su preparación y limpieza |       2,270 |   2,298 |
| Tiempo del programa del estudiante                                                   |       0,781 |   0,800 |

Son intervalos anidados. Por entrega, la parte del intervalo QEMU que quedó fuera del ciclo de pruebas del huésped tuvo una mediana de 2,372 s. Repetir un POST con la misma clave devolvió el intento original en 145 ms y conservó los contadores de intentos y VMs.

PostgreSQL confirmó la admisión concurrente en una prueba independiente con cinco sesiones y solicitudes mezcladas de RUN y SUBMIT. Cuatro ocuparon puestos y la quinta recibió `RUNNER_BUSY`. Una repetición con la misma clave conservó su identidad. Las 148 aserciones de las suites SQL 025 a 027 pasaron en PostgreSQL 17. También pasaron 34 pruebas del ejecutor y receptor en Linux y nueve del puente SSH en WSL.

## Persistencia y cierre

Tras cerrar SSH, se reinició NestJS con la ejecución deshabilitada. Con sesiones nuevas se releyeron por HTTP los 39 intentos del perfil. Los códigos y resultados coincidieron con sus hashes. El total incluye las 18 entregas anteriores, una de la primera prueba y las 20 de la medición corregida.

El Ryzen verificó el retiro de las 21 VM que arrancó durante esta ventana. Al retirar el permiso del canal, el puente abierto rechazó una consulta. Tras revocar la clave, una conexión SSH nueva también fue rechazada. La auditoría encontró cero máquinas activas, cero procesos del ejecutor, los discos de escritura retirados y las bases selladas intactas. El perfil privado del Lenovo conservó cuatro puestos asignados al UUID de este Ryzen. La consulta desde una conexión nueva confirmó un solo host configurado y cero retiros pendientes.

La ventana terminó a las 16:43 del 29/11/2026 (Santiago). Se detuvieron NestJS y los contenedores del perfil y se conservaron los volúmenes de base de datos y almacenamiento. Los puertos de API, Auth y PostgreSQL rechazaron conexiones tras el apagado. Pasaron las 1127 pruebas de la API y las 1341 de preproducción, además de los controles de tipos, lint y formato.

## Evidencia reproducible

La campaña `4a457890-1ddf-4e6b-831c-5bc5bb43d188` se ejecutó sobre el bundle de API `e08b87deadf59168a7be9f169cc16c5babf7bac874c863ed34bd037686d0edfc`. El registro privado `http.jsonl` tiene SHA-256 `345664e2646898d84231d5610dd47441a8175328baa7aac26945efdb4d6d5935`. La auditoría independiente del Ryzen `independent.json` tiene SHA-256 `0608b1ef8f0250ac614e7b3f27e4a77443a834fa012f334d36964ee55dbc05df`. Se pueden repetir los envíos con la [guía del perfil privado](../../infra/preproduction/RYZEN.md).
