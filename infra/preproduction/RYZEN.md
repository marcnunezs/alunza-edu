# Conexión privada de la API al ejecutor del Ryzen

El proceso Nest se ejecuta en un equipo Linux de la LAN. Su adaptador `local-vm` abre un socket Unix del mismo usuario. El [puente de la API](ryzen-ssh-bridge.py) envía cada operación por SSH con una identidad Ed25519 dedicada. En el Ryzen, un [comando forzado](../runner/linux-vm/ssh-relay.py) habla con el socket privado de un único broker. El huésped recibe las entradas del ejercicio y permanece sin red.

## Preparar una ventana

1. Reservar una carpeta de inventario, socket y trabajo propios en el Ryzen. Usar el [kit verificado y el comando de arranque del broker](../runner/linux-vm/README.md#preparación-y-arranque-explícitos). El identificador de host debe ser estable para las réplicas de la API que comparten ese servicio. Comprobar la memoria disponible y el inventario antes de iniciar la campaña.
2. En el Linux de la API, generar una clave Ed25519 de servicio en almacenamiento privado de su usuario. Instalar la parte pública en el Ryzen con `restrict`, caducidad y comando fijo como en el ejemplo siguiente. Sustituir las rutas, vencimiento UTC, máximo de ejecuciones e identidad pública por los valores del ensayo. Conservar las demás entradas de acceso. La cuenta del laboratorio lanza el broker y el comando forzado bajo el mismo UID.

   ```text
   restrict,from="<IP-origen-LAN>",expiry-time="<AAAAMMDDHHMMSSZ>",command="/usr/bin/python3 -I -B /ruta/privada/ssh-relay.py --socket /ruta/estado/broker.sock --ledger /ruta/estado/ssh-starts.db --expires <epoch-UTC> --maximum <máximo>" ssh-ed25519 <clave-pública>
   ```

3. Copiar en un archivo `known_hosts` dedicado la clave Ed25519 de host previamente verificada por el operador. El nombre o IP y el puerto deben coincidir con el destino. El directorio del socket debe ser real, propiedad del UID de Nest y privado (0700). La clave y el archivo de host deben ser regulares de ese UID, con acceso solo del propietario (0600). Las restricciones del cliente y del servidor están descritas en los manuales de [ssh_config](https://man.openbsd.org/ssh_config) y [sshd](https://man.openbsd.org/sshd).
4. Arrancar el puente en el Linux de la API con el mismo usuario que Nest. Mantener el proceso supervisado durante la ventana.

   ```sh
   python3 -B infra/preproduction/ryzen-ssh-bridge.py \
     --socket /ruta/privada/broker.sock \
     --identity /ruta/privada/identidad \
     --known-hosts /ruta/privada/known_hosts \
     --destination alunza@IP-PRIVADA
   ```

5. Configurar la API con `ENVIRONMENT=preproduction`, `PRACTICE_RUNNER_PROVIDER=local-vm` y `PRACTICE_RUNNER_ENABLED=true`. Para el kit de arranque rápido usar `PRACTICE_VM_PREPRODUCTION_PROFILE=dedicated-ssh-fastboot-v1`. El kit anterior corresponde a `dedicated-ssh-v1`. Fijar `PRACTICE_LOCAL_VM_SOCKET` al socket del puente, `PRACTICE_LOCAL_VM_HOST_ID` al host del broker y las huellas `PRACTICE_LOCAL_VM_KIT_MANIFEST_SHA256`, `PRACTICE_LOCAL_VM_GUEST_SHA256` y `PRACTICE_LOCAL_VM_IMAGE` a la combinación exacta del [descriptor de kits admitidos](../../apps/api/src/practice/dedicated-vm-kits.json). Usar una base y una instancia de Auth dedicadas al ensayo con datos ficticios. Verificar con `/inspect` la identidad del kit y el estado `READY` antes de admitir.

El perfil exige un `RELEASE_ID` de 40 dígitos hexadecimales. API, origen web autorizado, Auth y PostgreSQL utilizan cuatro puertos distintos en `127.0.0.1`. La conexión SQL usa el rol `alunza_app`. El emisor y el JWKS proceden del mismo servicio Auth. Los trabajadores de invitaciones, materiales, ayuda y señales permanecen apagados en esta ventana. Las cuotas por actor y por organización se comprueban al arrancar. [Validación del perfil de preproducción privada](../../apps/api/src/practice/local-vm-config.ts).

### Reutilizar la conexión SSH durante una ventana

En el Ryzen, crear un archivo regular `channel.lease` con modo 0600 dentro del directorio privado del socket. Añadir al comando forzado de la clave la opción `--lease-file /ruta/estado/channel.lease`. El receptor comprueba ese permiso y la hora de vencimiento en cada canal. Tras autorizar la clave, arrancar el puente del Lenovo con `--multiplex`. El proceso crea una conexión SSH autenticada y abre un canal independiente por operación. La API sigue abriendo su socket Unix privado. Los envíos concurrentes pueden usar esa conexión sin repetir la autenticación SSH para cada paso. [Multiplexación en OpenSSH](https://man.openbsd.org/ssh_config#ControlMaster).

Para revocar el servicio, retirar primero el permiso de la ventana y comprobar que `/inspect` a través del puente abierto es rechazado. Retirar después la entrada exacta de la clave, detener el puente y comprobar el rechazo de una conexión SSH nueva con esa identidad. El proceso principal de SSH está ligado a la vida del puente. Cada ventana mantiene su propio socket de control.

Para mantener cuatro canales listos entre operaciones, añadir `--persistent` al comando forzado del Ryzen junto con `--lease-file`, y `--multiplex --persistent-channels 4` al puente del Lenovo. Cada canal acepta una petición a la vez, comprueba el permiso también después de recibirla y devuelve el identificador aleatorio de esa petición. El puente descarta el canal si se pierde una respuesta o difiere el identificador. Los canales en espera solo contienen el transporte entre anfitriones. Las VM se arrancan al despachar el intento. Si los cuatro canales están ocupados, una consulta adicional puede usar un canal individual de la misma conexión autenticada. El número de sesiones SSH simultáneas se rige por [MaxSessions de OpenSSH](https://man.openbsd.org/sshd_config#MaxSessions).

### Activar cuatro puestos en este destino

Para este perfil del Ryzen, usar [slots_broker.py](../runner/linux-vm/slots_broker.py) con los argumentos del broker original y `--slots 4`. Mantener la identidad estable de host y un único inventario activo compartido por todos sus trabajadores. Al recuperar un servicio se reconcilia su inventario existente antes de despachar. El broker conserva bases selladas compartidas, discos de escritura independientes y un guardián por VM. Comprueba el número de CPU disponibles y la memoria para las bases, los huéspedes y la reserva del anfitrión.

La [migración de capacidad](../../supabase/migrations/20261129192952_practice_local_vm_host_slots.sql) debe estar aplicada en la base privada de la API. Si el perfil ya existía, reanudarlo con `resume`, mantener Nest detenido y ejecutar `node tests/integration/private-vm-profile.mjs migrate-slots "$BROKER_HOST_ID"` desde la raíz. El comando valida el volumen y la migración antes de aplicarla y permite reanudar una actualización interrumpida. Los perfiles nuevos incluyen la migración desde su creación.

Con el rol de operación y el UUID de host verificado, el ajuste persistente se aplica desde `psql` (variable `host_id`). El rol de la aplicación carece de acceso de escritura a esos cupos.

```sql
INSERT INTO app_private.local_vm_host_capacity (host_id, max_slots)
VALUES (:'host_id'::uuid, 4)
ON CONFLICT (host_id) DO UPDATE SET max_slots = EXCLUDED.max_slots;
```

Un host sin configuración conserva un puesto. Al reducir la capacidad, PostgreSQL protege los puestos superiores pendientes de retiro. Para repetir la medición, usar `run-four` en el [arnés de entregas](../../scripts/private-vm-submit.mjs), con la ruta del socket, el UUID del host y, si hay historial, el ID de la campaña anterior. El comando registra cinco olas de cuatro estudiantes.

## Medir y retirar

El broker original del candidato `.13` tiene un puesto y el perfil multicupo admite hasta cuatro. Cada puesto queda reservado hasta verificar el retiro de la VM. Para medir solicitudes simultáneas, registrar el tiempo de cada POST hasta el último byte, su código HTTP y el número real de admisiones. El rechazo `503 RUNNER_BUSY` sucede antes de crear un intento. Tras un SUBMIT aceptado, cotejar el identificador que devolvió la API con el historial y con las filas persistidas. Repetir la misma clave de idempotencia debe devolver el intento anterior y conservar el contador de VMs.

El [perfil privado de Auth y PostgreSQL](../../tests/integration/private-vm-profile.mjs) publica ambos servicios únicamente en loopback y conserva los volúmenes al detenerse. El [cliente de la campaña](../../scripts/private-vm-submit.mjs) puede arrancar la API, inspeccionar el canal y ejecutar los grupos de cuatro estudiantes. Se conservaron los resultados del [ensayo de un puesto](../../docs/work/IMP-03-preproduccion-lenovo-ryzen.md) y del [ensayo de cuatro puestos](../../docs/work/IMP-03-cuatro-entregas-ryzen.md).

Para la primera instalación del perfil de pruebas usar `node tests/integration/private-vm-profile.mjs new`. Para una instalación conservada usar `node tests/integration/private-vm-profile.mjs resume`; `verify` comprueba las interfaces y `stop` detiene solo esos servicios. Ejecutar estas órdenes desde la raíz del proyecto con acceso al Docker del laboratorio. Los comandos de la API se ejecutan en el Linux que posee el socket.

Con el perfil preparado, el socket del puente activo y los paquetes compilados, ejecutar en Linux con Node 24. En un terminal se mantiene `serve` y en otro se ejecutan `inspect` y `run`. `BROKER_SOCKET` es la ruta absoluta del socket y `BROKER_HOST_ID` la identidad configurada al iniciar el broker. El último comando admite como cuarto argumento el ID del informe anterior cuando el perfil ya conserva resultados.

Para repetir la campaña del kit de arranque rápido, ejecutar
`export ALUNZA_VM_DEDICATED_PROFILE=dedicated-ssh-fastboot-v1` en ambos
terminales antes de lanzar el cliente. El valor predeterminado del cliente es
`dedicated-ssh-v1`, que corresponde al kit anterior.

```sh
node scripts/private-vm-submit.mjs serve "$BROKER_SOCKET" "$BROKER_HOST_ID"
node scripts/private-vm-submit.mjs inspect "$BROKER_SOCKET" "$BROKER_HOST_ID"
node scripts/private-vm-submit.mjs run "$BROKER_SOCKET" "$BROKER_HOST_ID"
```

Para un perfil con historial, asignar a `CAMPAIGN_ID` el identificador de la última campaña conciliada. En la ventana de cuatro puestos, con `serve` activo, el siguiente comando registra tiempos y verifica la persistencia de cada envío.

```sh
node scripts/private-vm-submit.mjs run-four "$BROKER_SOCKET" "$BROKER_HOST_ID" "$CAMPAIGN_ID"
```

Para medir el guardado, asignar a `CAMPAIGN_ID` el identificador de la campaña recién terminada.
Con su PostgreSQL aún activo, ejecutar la siguiente orden desde el equipo con
acceso al contenedor privado. El [lector del WAL](../../tests/integration/private-vm-commit-times.mjs)
coteja las transacciones de los intentos con sus registros de `COMMIT`, dentro
de las posiciones del WAL capturadas por el cliente de la campaña. Conservar
también la medición monotónica hasta la última respuesta HTTP del grupo.

```sh
node tests/integration/private-vm-commit-times.mjs "$CAMPAIGN_ID"
```

### Medición con cuatro VM preparadas de un solo uso

El perfil `dedicated-ssh-standby-v1` requiere el manifiesto, huésped e imagen
exactos del descriptor admitido por Nest. La API usa los mismos cinco comandos
privados del puente SSH. La preparación y el retiro de un grupo completo
corresponden al operador del Ryzen a través del socket local del broker.

Desde `infra/runner/linux-vm`, derivar un directorio nuevo para el kit y otro
para el broker a partir del [kit V3 y su runtime originales](../runner/linux-vm/README.md).
El constructor comprueba los hashes de origen y relee los archivos escritos.
El instalador coteja los cinco módulos de V3 y los módulos nuevos con sus copias.

```sh
python3 -I -B standby/prepare.py --source "$KIT_V3" --out "$KIT_STANDBY"
python3 -I -B standby/install_runtime.py --source "$RUNTIME_V3" --out "$RUNTIME_STANDBY"
```

El [lanzador del Ryzen](../runner/linux-vm/standby/bounded_host.py) inicia el
broker en una unidad temporal de systemd de su usuario. Antes de cargar las
bases selladas comprueba los valores efectivos de `memory.max` (8 GiB) y
`memory.swap.max` (cero). Los guardianes y los cuatro procesos QEMU heredan
ese grupo. Cada huésped se configura con 1 vCPU, 2 GiB y sin NIC. La lectura
de `memory.peak` debe hacerse antes de cerrar la unidad. [Ámbitos transitorios
de systemd](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html).
[Control de memoria de Linux](https://www.kernel.org/doc/html/latest/admin-guide/cgroup-v2.html).

Para la campaña, volver a la raíz del repositorio en los dos terminales,
definir `ALUNZA_VM_DEDICATED_PROFILE=dedicated-ssh-standby-v1`
y arrancar Nest con `serve`. El cliente `run-standby`
usa un directorio privado de coordinación nuevo y el ID del historial
precedente. Autentica a los estudiantes, solicita al operador cuatro puestos y
comprueba que los cuatro UUID listos pertenezcan al grupo y a la generación
actual. Solo entonces genera el código de prueba y envía cuatro POST desde un
origen de tiempo común. La reposición se solicita tras verificar el retiro del
grupo anterior. Conservar tanto los tiempos de los envíos como el intervalo
que incluye la espera de preparación.

```sh
export ALUNZA_VM_DEDICATED_PROFILE=dedicated-ssh-standby-v1
export ALUNZA_VM_STANDBY_SIGNAL_DIR="$DIRECTORIO_PRIVADO_DE_LA_CAMPANA"
node scripts/private-vm-submit.mjs run-standby "$BROKER_SOCKET" "$BROKER_HOST_ID" "$CAMPAIGN_ID_ANTERIOR"
```

El [guardián](../runner/linux-vm/standby/standby_guardian.py) arranca cada VM
desde una base de solo lectura y discos de escritura exclusivos. Antes de
admitirla, el huésped verifica el motor, la imagen y el paquete del ejecutor.
El código y las pruebas se entregan una sola vez, por un puerto virtio
privado, después de que la API registre y confirme la identidad. El TTL
externo de 60 s cuenta desde la creación de la VM y sigue corriendo durante
la espera. Al cerrar, cotejar los UUID, los límites del host y los retiros con
el WAL y la lectura de los intentos tras reiniciar la API. [Verificador
de una campaña](../../tests/integration/private-vm-standby-audit.py).

Tras el cierre, detener `serve`, iniciar `serve-read` en su lugar y asignar a `CAMPAIGN_ID` el identificador recién medido. Ejecutar `reread-history` para verificar todo el historial, o `reread` para verificar únicamente la campaña indicada. La API sirve los intentos guardados con las admisiones apagadas y el canal SSH revocado.

```sh
node scripts/private-vm-submit.mjs reread-history "$BROKER_SOCKET" "$BROKER_HOST_ID" "$CAMPAIGN_ID"
```

Al terminar, detener nuevos envíos, comprobar los recibos de retiro y el inventario, cerrar la API y el puente y revocar la línea exacta de la clave del ensayo. Verificar la revocación, la ausencia de procesos y sockets de esa ventana y la integridad del inventario previo. Conservar por separado la base de datos de prueba y los recibos privados según la política de la instalación.

Las pruebas del transporte se pueden repetir en Linux con Python 3 desde la raíz del proyecto. Cubren el ciclo de vida del socket, las denegaciones y el límite atómico de arranques del comando forzado.

```sh
python3 -B tests/preproduction/test_ryzen_ssh_bridge.py -v
python3 -B -m unittest discover -s tests/runner/linux-vm -p test_ssh_relay.py -v
```
