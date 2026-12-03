# Cuatro entregas con VM preparadas en el Ryzen

El 30/11/2026, **las cuatro entregas de la primera ronda quedaron guardadas en PostgreSQL y confirmadas al cliente en 3,022 s**. El reloj comenzó antes de emitir los cuatro POST al Nest recién iniciado en el Lenovo. Las cuatro VM del Ryzen ya habían completado el arranque. En el [ensayo anterior](IMP-03-latencia-entregas-ryzen.md), el primer grupo con arranque bajo demanda tardó 5,890 s hasta la última respuesta.

## Resultados desde la primera ronda

Los cuatro estudiantes obtuvieron `201 SUCCESS` al primer envío en cada ronda. En la primera ronda, las cuatro confirmaciones llegaron a los **2,984 / 2,988 / 3,022 / 2,982 s** desde el mismo origen, en el orden de los estudiantes. PostgreSQL tenía activados `fsync` y `synchronous_commit`. Recibir el cuerpo completo de las cuatro respuestas después del commit establece una cota superior para el guardado durable.

En esa primera ronda, el intervalo entre el primer y el último envío fue de 0,991 ms. El auditor situó la cuarta marca `COMMIT` del WAL entre 2,997 y 3,008 s al cotejar los relojes de PostgreSQL y del cliente. La confirmación HTTP a los 3,022 s incluye la espera de sincronización de la transacción.

| Ronda | Entregas guardadas | Preparación hasta iniciar los envíos | Desde los envíos hasta el último HTTP 201 | Desde pedir las VM hasta el último HTTP 201 |
| ----: | -----------------: | -----------------------------------: | ----------------------------------------: | ------------------------------------------: |
|     1 |                4/4 |                              3,735 s |                                   3,022 s |                                     6,757 s |
|     2 |                4/4 |                              3,048 s |                                   2,852 s |                                     5,900 s |
|     3 |                4/4 |                              2,940 s |                                   2,765 s |                                     5,705 s |
|     4 |                4/4 |                              2,901 s |                                   2,728 s |                                     5,629 s |
|     5 |                4/4 |                              2,886 s |                                   2,706 s |                                     5,592 s |

Las cuatro VM de la primera ronda estuvieron listas a los 3,710 s de pedirlas. El cliente verificó sus identidades y lanzó los envíos a los 3,735 s. Cada ronda posterior usó cuatro VM nuevas. El umbral de 5 s se cumplió desde los envíos en las cinco rondas. Contando también la preparación, las cinco superaron los 5 s. El ensayo cubrió grupos de cuatro con capacidad preparada y un ejercicio de ocho casos por entrega.

El envío y el registro corresponden a ALZ-RF-010 y su diagnóstico a ALZ-RF-011. La medición con la creación de las VM incluida sigue por encima del objetivo de rendimiento de la demo, RNF-REN-02. [Criterios de ejecución y rendimiento](../../specs/10-calidad-y-pruebas.md).

## Qué se prepara antes del envío

El operador prepara cuatro VM Linux nuevas en el Ryzen. Cada una recibe un identificador de arranque, 1 vCPU, 2 GiB de memoria, una base sellada de solo lectura y sus propios discos de escritura. Durante el arranque se comprueban el UUID del huésped, la ausencia de interfaz de red, la imagen de las cápsulas, el ejecutor QuickJS y su inventario de archivos. El broker, las bases en memoria, los guardianes y los cuatro procesos QEMU corren dentro de un único grupo de Linux limitado a 8 GiB, con swap desactivado. [Configuración y arranque del perfil](../../infra/preproduction/RYZEN.md#medición-con-cuatro-vm-preparadas-de-un-solo-uso).

La API Nest del Lenovo arranca en un proceso nuevo. Los estudiantes de prueba inician sesión antes de medir. El cliente recibe los cuatro UUID listos, comprueba la identidad del broker y genera un marcador distinto para cada entrega. La API registra la reserva, confirma el UUID asignado y transmite el código y las pruebas por el canal privado de esa VM. El huésped acepta un solo mensaje de admisión y cierra el puerto de entrada. Cada entrega resuelve el mismo ejercicio de dos casos visibles y seis ocultos. El programa sigue sujeto a 128 MiB, 3 s acumulados y 64 KiB de salida. El guardián cuenta el máximo de 60 s de vida desde la creación y verifica el retiro antes de devolver el resultado.

## Cómo se verifica el guardado

Para cada intento se cotejan el estudiante, el marcador observado, el hash del código, el UUID de la VM y la transacción del intento con su `COMMIT` en el WAL de PostgreSQL. El tiempo hasta la última respuesta utiliza el reloj monotónico del cliente. El tiempo de preparación se mide desde que el cliente pide cuatro puestos hasta el inicio de los POST. El tiempo conjunto incluye la preparación y la espera hasta la cuarta respuesta. El cliente conserva todas las ofertas, incluidas las que reciban un error, y mide por separado cada reposición. [Cliente del ensayo](../../scripts/private-vm-submit.mjs). [Verificación de intentos, retiros y tiempos](../../tests/integration/private-vm-standby-audit.py).

Una repetición con la misma clave de idempotencia devolvió el mismo intento en 61 ms. Tras revocar SSH y reiniciar Nest con el ejecutor desactivado, la API respondió HTTP 200 a las 143 consultas hechas con nuevas sesiones. Los 20 resultados nuevos y los 123 anteriores coincidieron con el contenido guardado. PostgreSQL registró 143 intentos con retiro verificado y cero pendientes.

## Aislamiento y cierre del Ryzen

El inventario físico registró cinco grupos de cuatro VM simultáneas, 20 UUID de arranque distintos y 20 retiros. En la primera ronda transcurrieron 2,604 s entre el comienzo del cuarto envío de código a una VM y el primer retiro del grupo. La vida más larga desde la creación hasta el retiro fue de 5,831 s. Se verificó la retirada de los procesos QEMU, los directorios de escritura y los procesos de supervisión. Las VM tenían 1 vCPU, 2 GiB y ninguna interfaz de red. El conjunto del ejecutor alcanzó 5,39 GiB (5 784 731 648 bytes) en el grupo limitado a 8 GiB, con cero uso de swap y cero eventos por agotamiento de memoria.

El 30/11, hora de Santiago, el acceso al Ryzen comenzó a las 05:32:59. El operador cerró el broker a las 05:38:08. A las 05:38:24 el inventario independiente registró cero procesos de la campaña. Los cuatro canales existentes rechazaron la consulta de comprobación tras la revocación y una autenticación SSH nueva también fue denegada. Se conservaron los siete inventarios anteriores y sus 708 archivos. El perfil sigue disponible para un operador de preproducción privada que prepare cuatro puestos.

## Evidencia conservada

La campaña `e76bc47e-4df5-4826-89fb-de291579ca29` usó el perfil `dedicated-ssh-standby-v1` y el kit `1b84ecd1a3dd4e3bd35fcd49f3295f7160cd45ded61b8792e28e96877bf8b1f3`. Los recibos privados de HTTP, WAL, relectura y apagado están en `.local/ryzen-private-submissions/runs/` bajo ese ID. El resultado consolidado es `verified-standby-window.json`. El inventario físico independiente está en `.local/evidence/ryzen-standby-20261130/independent.json`, con SHA-256 `05fe7a5971c94b755050a003537a663c07764dd4ba3584621b317ad2a469a66a`. El cierre local conservó los volúmenes de base de datos y almacenamiento y dejó detenidos los servicios del ensayo.

Pasaron 1 135 pruebas de la API, 1 343 de preproducción, 53 del entorno Linux y 11 del puente SSH. En una primera ejecución local, cuatro pruebas de preparación de expedientes excedieron el plazo de Jest. La suite de preproducción completa pasó al repetirla con el ensayo apagado y la configuración original. También pasaron las comprobaciones de tipos, ESLint y formato del repositorio.
