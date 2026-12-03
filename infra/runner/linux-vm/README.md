# Ejecutor VM local .13

Transporte experimental opt-in para la API local/test; AD-ARQ-001 y el proveedor productivo no cambian. Usa una VM KVM nueva por ejecución completa RUN/SUBMIT y el runner, bundle e imagen `.13` sin modificarlos. Cada caso conserva una cápsula nueva y los límites acumulados originales.

El incremento posterior de navegador/capacidad aprobó 48/48 pruebas Chrome, con p95 visible RUN8/SUBMIT8 de 4761,700/4515,800 ms. El puesto durable por host permite una sola VM simultánea entre réplicas: 24 ofertas produjeron ocho admisiones y 16 rechazos `503 RUNNER_BUSY` sin estado durable. Solo una prueba correlacionada de retiro libera el puesto; no hay cola ni expiración que lo libere por sí sola. La UI conserva la solicitud para reintento manual y distingue respuesta incierta. Véanse el [registro y limitaciones](../../../docs/work/IMP-03-navegador-capacidad-13.md) y la [guía de reproducción](../../../docs/guides/validacion-local-navegador-13.md).

En la campaña HTTP física del 17/11/2026, API/Auth/PostgreSQL reales del Ryzen aprobaron 40/40 normales: 20 RUN8 con p95 de 4597,111313 ms y 20 SUBMIT8 con p95 de 4389,107517 ms. Aprobaron nueve gates con 47 VMs nuevas y un gate adicional de reinicio de API con una VM más, recuperación durable y replay sin reejecución. Perfil caliente, secuencial y loopback; no acredita navegador, concurrencia ni RNF remoto. Véase el [expediente físico](../../../docs/work/IMP-03-api-fisica-13.md).

## Preparación y arranque explícitos

`prepare.py` necesita Python y `debugfs`. Recibe un kit virgen declarado,
verifica su manifiesto externo y las tres bases, copia a una ruta nueva e instala
solo `guest.cjs` y `protocol.cjs`. Verifica por lectura los bytes instalados y el
bundle .13. No arranca VM, monta discos ni exporta un anfitrión vivo.

```sh
python3 -B prepare.py --source-kit /ruta/kit-13 \
  --source-manifest-sha256 HASH_VERIFICADO --out /ruta/nueva/kit-api

# Crear previamente rutas propias con permisos 0700. El socket debe estar
# dentro de una de ellas; no usar directorios o sockets de otros proyectos.
python3 -B broker.py --kit /ruta/nueva/kit-api \
  --manifest-sha256 HASH_NUEVO --state /ruta/privada/state \
  --scratch /dev/shm/directorio-propio --socket /ruta/privada/broker.sock \
  --host-id UUID_CONFIGURADO
```

El broker requiere Linux, `memfd`, `pidfd`, QEMU/KVM y un mismo UID para el
cliente API. El socket queda 0600; comprueba `SO_PEERCRED`. No escucha TCP.
El proceso es local y explícito; estos scripts no instalan servicios.

Para ensayar hasta cuatro huéspedes simultáneos, usar [slots_broker.py](slots_broker.py) con los mismos argumentos y `--slots 4`. El valor predeterminado es uno. El operador configura el mismo cupo de anfitrión en la API. El arranque necesita una CPU lógica y 2 GiB disponibles por huésped, memoria para una copia sellada de las bases y 2 GiB de margen para el anfitrión. Cada admisión vuelve a presupuestar la envolvente completa de las reservas abiertas. Una reserva incierta bloquea el inventario completo hasta acreditar el retiro. Cada huésped conserva su propio guardián, UUID, overlays y plazos.

### Arranque en frío del perfil privado

El [preparador del perfil](cold-profile/prepare.py) deriva una raíz del kit físico `.13` en un directorio nuevo. Con `--early-devtmpfs`, el huésped inicia su motor Docker privado tan pronto como aparece el disco NVMe. El montaje exige un dispositivo de bloques y un sistema de archivos ext4. El supervisor y el motor permanecen dentro del mismo slice. Cada entrega inicia un único huésped desde cero y conserva la verificación del UUID DMI, el manifiesto del runner y el retiro de cada cápsula.

```sh
python3 -B cold-profile/prepare.py --source /ruta/kit-api-13 --out /ruta/nueva/kit \
  --early-devtmpfs --runtime-out /ruta/nueva/linux-vm
python3 -B /ruta/nueva/linux-vm/slots_broker.py --kit /ruta/nueva/kit \
  --manifest-sha256 SHA_VERIFICADO --state /ruta/privada/state \
  --scratch /dev/shm/directorio-propio --socket /ruta/privada/broker.sock \
  --host-id UUID_CONFIGURADO --slots 4
```

El [launcher del guardián](cold-profile/firmware_broker.py) verifica la ROM de qboot instalada por el sistema y solicita el punto de entrada SMBIOS de 32 bits. La API fija la huella del manifiesto y del huésped correspondientes al kit autorizado. Para volver a usar una versión medida, conservar y verificar los bytes del manifiesto y las tres bases. La escritura offline de una nueva raíz ext4 puede incorporar marcas de tiempo y producir otra huella. [Firmware qboot](https://github.com/bonzini/qboot)

El perfil `cold-virtio-sealed-runner-qboot-v3` también instala los 271 archivos del runner en la raíz sellada. El instalador comprueba sus rutas, tipo, tamaño y SHA-256 contra el inventario y verifica los archivos por lectura de la imagen. Cada huésped vuelve a verificar el archivo comprimido, el manifiesto y todo el árbol antes de ejecutar. El [launcher virtio](cold-profile/virtio_broker.py) usa qboot y conecta la salida del supervisor a `/dev/hvc0`. QEMU recibe `/dev/null` como entrada. El perfil Docker de las cápsulas conserva sus dispositivos estándar y sus montajes privados.

Desde este directorio, el siguiente comando deriva una copia con `debugfs` y el kit padre físico.

```sh
python3 -B cold-profile/prepare.py --source /ruta/kit-api-13 --out /ruta/nueva/kit \
  --virtio-receipts --runtime-out /ruta/nueva/linux-vm
```

El Ryzen conserva los bytes de la revisión V3 en `~/laboratorio/ppv-lat-2911-16eedc31/kit`. Su directorio hermano `linux-vm` contiene el broker multicupo, los lanzadores de QEMU, el protocolo y el guardián. Esta comprobación se ejecuta desde el directorio del kit antes de reutilizar la copia en un ámbito autorizado.

```sh
python3 -I -B - <<'PY'
import hashlib, json
from pathlib import Path

raw = Path('guest-manifest.json').read_bytes()
assert hashlib.sha256(raw).hexdigest() == '9cf2a1bc3740a5ccdb3841f6e7781a6c1681f783224f73f73b898db5a7b16426'
manifest = json.loads(raw)
assert set(manifest['files']) == {'kernel', 'root.img', 'docker-store.img'}
for name, entry in manifest['files'].items():
    item = Path(name)
    with item.open('rb') as stream:
        assert item.stat().st_size == entry['bytes']
        assert hashlib.file_digest(stream, 'sha256').hexdigest() == entry['sha256']
PY
```

El arranque habitual de V3 usa el `slots_broker.py` del directorio `linux-vm` generado por `--virtio-receipts`, con las opciones del ejemplo de cuatro huéspedes y el SHA-256 del manifiesto verificado. El planificador del anfitrión asigna los procesadores a sus vCPU.

Para ensayar afinidad con el mismo kit V3, el [instalador de afinidad](cold-profile/pin_runtime.py) verifica las fuentes del lanzador y genera un directorio nuevo. Se requieren al menos seis núcleos físicos accesibles. El guardián reserva para su vCPU uno de cuatro núcleos físicos distintos del mismo inventario. Comprueba por QMP la identidad del huésped detenido y su único hilo vCPU, fija la afinidad de ese hilo y la relee antes de reanudar. Los primeros dos núcleos quedan fuera del conjunto de asignación. Cada reserva verifica la identidad y el retiro de su usuario anterior. Los servicios del anfitrión conservan sus propias afinidades.

```sh
set -eu
sha256sum -c - <<'DIGESTS'
3de300b0a5f5594319ed275a5a5c89c3228628fae17a415f912fc4caf1d5dc6e  cold-profile/pin_runtime.py
1d14fae683050405e9e2f00d2065f33f4e2a052b4f5359c095bcd2872f2db208  cold-profile/cpu_placement.py
DIGESTS
python3 -B cold-profile/pin_runtime.py --source /ruta/nueva/linux-vm --out /ruta/nueva/linux-vm-nucleos
cd /ruta/nueva/linux-vm-nucleos
sha256sum -c - <<'DIGESTS'
ba7ced8173c29f2a3a020e07cd369a5d8b5a579999233fe5b5b0caab4a239c5e  broker_base.py
1d14fae683050405e9e2f00d2065f33f4e2a052b4f5359c095bcd2872f2db208  cpu_placement.py
d865ce1ed3249ded4c8215605e63f515ce870475015db6e8ec1a0e59046047d6  broker.py
DIGESTS
```

Para ese ensayo se arranca el `slots_broker.py` del directorio nuevo, con las mismas opciones y un inventario específico. El Ryzen conserva esa revisión en `~/laboratorio/ppv-lat-2911-8cf4a913/linux-vm`. Los archivos `run-<UUID>.placement.json` registran PID, TID, CPU lógica, paquete y núcleo de cada huésped.

El 29/11/2026, las 20 entregas del kit V3 sin afinidad pasaron sus ocho casos. El último acuse HTTP de cada cuarteto llegó a los 5890,25 / 4956,80 / 4909,24 / 4912,09 / 4948,98 ms, en orden de ejecución. La primera ola superó los cinco segundos. Con la afinidad experimental, los cinco últimos acuses superaron el umbral y llegaron entre 5068,10 y 5389,32 ms. La afinidad queda como opción de ensayo.

### Cuatro VM vírgenes de un solo uso

El perfil `standby-single-use-virtio-v1` adelanta el arranque del sistema y del motor Docker. Cada VM nace con UUID, guardián, discos de escritura y puerto de admisión propios. El límite de 60 s cuenta desde la creación. El operador prepara el kit, verifica sus huellas y crea un ámbito privado conforme a la [guía de campaña del Ryzen](../../preproduction/RYZEN.md).

```sh
python3 -I -B /ruta/campaña/linux-vm/bounded_host.py \
  --receipt /ruta/campaña/memory-scope.json -- \
  /usr/bin/python3 -B /ruta/campaña/linux-vm/standby_host.py \
  --kit /ruta/campaña/kit --manifest-sha256 "$KIT_SHA256" \
  --state /ruta/campaña/state --scratch /dev/shm/directorio-propio \
  --socket /ruta/campaña/broker.sock --host-id "$HOST_ID" \
  --slots 4 --maximum 20 --expires "$EXPIRES_EPOCH"
```

El broker empieza con cero VM. En el socket Unix local, `POST /pool/prime` con `{campaignId,wave}` prepara cuatro cuando la API y los alumnos están listos. `POST /pool` con `{}` devuelve los UUID, los estados y los instantes de preparación. Una repetición de la misma ronda devuelve los UUID originales. La siguiente requiere el retiro de sus cuatro predecesoras. Al medir se registra también la espera por la preparación de cada grupo.

`/prepare` reserva un UUID en el inventario durable. `/start` guarda `STARTING` antes de entregar el único frame al huésped por `org.alunza.admission.v1`. El guardián coteja la reserva, el digest y las huellas iniciales. Al cierre, `POST /pool/drain` con `{}` retira también las VM que nunca recibieron datos. El operador comprueba `RETIRED` para cada UUID, lee `memory.peak` y `memory.events` del cgroup antes de detener el broker y verifica la revocación del canal. Estas tres rutas de administración solo se invocan por el socket local.

Al arrancar copia kernel/raíz/store a `memfd`, añade los sellos
`F_SEAL_WRITE|F_SEAL_GROW|F_SEAL_SHRINK|F_SEAL_SEAL` y verifica SHA256 sobre las
copias ya selladas. Cada admisión revalida sellos y tamaño. QEMU y `qemu-img`
heredan únicamente los descriptores necesarios y usan `/proc/self/fd/N` como
base; sus overlays son nuevos. Cambiar el archivo fuente después no cambia la
base sellada. Esto consume memoria adicional del anfitrión; no cambia los
2048 MiB ni la vCPU del huésped. El tiempo de inicio del broker se registra
separadamente del recorrido por petición; un broker frío aún no está disponible.

## Protocolo privado

HTTP POST sobre UDS, JSON estricto, cuerpo máximo 2 MiB, respuesta máximo 1 MiB.
No credenciales de API/BD/SSH entran al huésped. Los errores son códigos fijos.

| Ruta        | Solicitud / respuesta                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| `/inspect`  | `{}` → `{available,context}`                                                                               |
| `/prepare`  | `{executionId,creationId,context,normalDeadlineMs,cleanupDeadlineMs,inputSha256}` → `{resourceId,context}` |
| `/start`    | `{executionId,creationId,resourceId,context,inputJson}` → `{result,resource,cleanupVerified,vmEvidence}`   |
| `/status`   | `{executionId,creationId,resourceId,context}` → `{state,resource,cleanupVerified,result}`                  |
| `/cleanup`  | Misma identidad; `resourceId:null` permitido → `{cleanupVerified,resource,proof}`                          |
| `/snapshot` | `{}` → `{schemaVersion,context,records,totals}` sin código ni tests                                        |

`context` tiene exactamente `provider:'local-vm'`, `image`, `runnerVersion`,
`hostId`, `kitManifestSha256`, `brokerVersion:'local-vm-broker-v1'`, `guestSha256`,
`brokerGeneration`. `resource` contiene executionId/creationId/resourceId/context.
`resourceId` es la UUID de la VM. `inputSha256` corresponde al UTF-8 exacto de
`inputJson=JSON.stringify(ExecutionInput)`; no hay canonicalización entre lenguajes.
El JSON interior admite hasta 1572864 bytes. El código sigue limitado a 65536.

`prepare` no crea VM ni recibe código. La API debe registrar el recurso y
revalidar su lease antes de `start`. El estado STARTING se sincroniza a disco
antes de entregar el payload; ninguna repetición, reconexión o recuperación
vuelve a ejecutar ese executionId. `cleanup` previo a `prepare` deja una marca
CLOSED durable que bloquea una admisión tardía. La recuperación acepta un
contexto de generación anterior para retirar, nunca para ejecutar.

El resultado conserva `evidence.provider='docker'`: describe las cápsulas
internas. `vmEvidence` añade bootId/executionId/creationId, hostId/generación,
kit/image/runnerVersion, QMP `{vcpus:1,memoryBytes:2147483648,network:false}`,
envelope observado de siete campos, `capsulesClean`, `qemuReaped`,
`overlaysAbsent`. El cliente Node debe validar su schema completo antes de
persistir y proyectar; este resultado privado no es un DTO público.

## Acceso privado desde otro anfitrión

Para un ensayo autorizado, el [comando forzado SSH](ssh-relay.py) entrega una petición al socket del broker. La clave efímera del cliente debe fijar en el servidor la restricción `restrict`, la red u origen permitido, la expiración y el comando forzado con el socket e inventario exclusivos de esa campaña. El cliente verifica la clave de host previamente fijada y solicita el comando literal `alunza-broker-v1`. El receptor comprueba el propietario del directorio y del socket, sus permisos 0700 y 0600, y el tamaño del mensaje.

Si el cliente reutiliza una conexión SSH autenticada, añadir `--lease-file /ruta/privada/channel.lease` al comando forzado. Crear ese archivo en el directorio del socket con modo 0600 y el mismo propietario. Cada canal lo verifica al abrirse y después de leer el mensaje. Para revocar el acceso, retirar primero ese archivo, probar que `/inspect` falla sobre la conexión compartida y retirar la clave para impedir nuevas autenticaciones.

Se admiten `/inspect`, `/prepare`, `/start`, `/status` y `/cleanup`. En `/prepare` el receptor reserva de forma atómica cada par de ejecución y creación en el archivo privado `ssh-starts.db`. Un reintento con el mismo par conserva el cupo. Una oferta consume cupo incluso si se pierde o se rechaza la respuesta del broker. El inicio exige una reserva previa. El operador fija el máximo de ofertas (`--maximum`) y el vencimiento (`--expires`, segundos Unix). Al agotar el cupo o al quedar 60 s o menos, la inspección informa capacidad ocupada y conserva el contexto y los estados inciertos. Las consultas y el retiro siguen disponibles hasta el vencimiento. Al terminar, retirar la clave efímera y comprobar que ya no autentica. Las pruebas del contrato se encuentran en [test_ssh_relay.py](../../../tests/runner/linux-vm/test_ssh_relay.py).

## Retiro y recuperación

El guardian es un proceso separado y conserva el bloqueo y las bases aunque
muera el broker. Convierte una vez los plazos absolutos a reloj monotónico:
30 s operación, 40 s limpieza, 60 s TTL externo. Un watchdog independiente
observa su pidfd; QEMU además usa `PDEATHSIG=SIGKILL`. El guardian captura el
resultado, termina/recolecta QEMU y retira únicamente su directorio antes de
devolverlo. La evidencia mantiene el tiempo real, incluso si supera 3000 ms.

Un resultado parcial/fallido no se convierte en éxito durante recuperación.
Se retiran procesos únicamente con PID/start-time/boot-id o UUID y cwd propios;
si no se demuestra retiro, la siguiente admisión queda bloqueada. Las marcas
durables no se eliminan automáticamente. Los archivos de estado pueden incluir
resultados privados; deben permanecer bajo permisos 0700/0600 y no publicarse.
El stderr técnico de QEMU se limita a 32 KiB en un archivo privado, separado de
la respuesta HTTP y de logs generales.

## Comprobaciones locales

```sh
python3 -B -m unittest discover -s tests/runner/linux-vm -p 'test_*.py' -v
node --test tests/runner/linux-vm.test.cjs
```

Las pruebas Linux usan memfd/pidfd/UDS reales y procesos inertes propios; no
ejecutan QEMU, Docker ni programas estudiantiles en el anfitrión. Las bases memfd ya arrancaron con QEMU 8.2.2 del Ryzen: RUN8/SUBMIT8, cinco
adversariales y recuperación del broker pasaron, según el
[expediente físico](../../../docs/work/IMP-03-api-fisica-13.md). El recorrido
HTTP con Auth/persistencia, replay, conflicto, pérdida de respuesta, recuperación
y limpieza también está verificado allí; el [incremento posterior](../../../docs/work/IMP-03-navegador-capacidad-13.md)
añade navegador y capacidad compartida entre dos API.
La medición de API debe incluir hasta el último byte HTTP, sin excluir errores
ni sustituirla por `completeMs` del guardian.

Fundamento de los mecanismos: [memfd y sellos](https://man7.org/linux/man-pages/man2/memfd_create.2.html),
[herencia explícita de descriptores](https://docs.python.org/3/library/subprocess.html),
[bases qcow2](https://www.qemu.org/docs/master/system/qemu-block-drivers.html).
