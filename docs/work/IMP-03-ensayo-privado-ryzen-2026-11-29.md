# Ejecución y retiro de una VM en el Ryzen

El 29/11/2026, el responsable de producto autorizó hasta 30 minutos para un ensayo en la LAN, con datos ficticios y un espacio propio en el Ryzen. Se usó el kit físico `.13` identificado en el [expediente del equipo](IMP-03-destino-privado-ryzen.md). La cuenta del laboratorio inició un broker temporal con socket Unix privado y directorios de inventario y trabajo exclusivos del ensayo.

## Qué se observó

| Comprobación        | Resultado                                                                                                                                                                                                 |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entrada y resultado | Un RUN de JavaScript con una prueba visible, sumar 2 y 3 y obtener 5. Resultado `SUCCESS`.                                                                                                                |
| Ejecución           | El broker inició una VM. El recibo registra 1 vCPU, 2 GiB y red deshabilitada en el huésped. El grupo del proceso estudiantil informó `memory.max=134217728` y `memory.swap.max=0`.                       |
| Duración            | La petición al broker tardó 2,542 s. El programa estudiantil consumió 87,635 ms del presupuesto de 3 s. El cliente inició el ensayo a las 08:32:09 y terminó a las 08:32:20, hora de Santiago.            |
| Relectura y retiro  | La lectura posterior devolvió el mismo resultado. El recibo de retiro fue `RETIRED`, con QEMU y discos temporales ausentes. El inventario final contabilizó una VM creada, cero activas y cero inciertas. |
| Datos anteriores    | Antes y después coincidieron las huellas de los 708 archivos del inventario histórico, incluidos 179 registros y 176 recibos de guardián. El socket y el directorio de trabajo temporal se retiraron.     |

## Verificación desde Lenovo

El [recibo privado del ensayo](../../.local/evidence/ryzen-private-smoke-20261129-1130/receipt.json) tiene SHA-256 `78cb21694525d9df15b74d506884e3dd8e75329a4dbcb48e1332ca1f996ef11b`. Se cotejaron los bytes recibidos, el hash de la entrada autorizada y la respuesta posterior del broker. Se aplicaron `validateVmExecution(startResponse, input, resource)` y `validateCleanup(cleanup, resource)` de la [API de Alunza](../../apps/api/src/practice/local-vm-contract.ts). Ambos validadores aceptaron la identidad de la ejecución, el resultado y la prueba de retiro.

## Comprobación posterior al vencimiento

A las 08:34:06 de Santiago, 48,756 s después de vencer el plazo de la VM, una lectura independiente confirmó el estado terminal `CLOSED` y el mismo resultado que recibió el cliente. El recuento de QEMU y procesos auxiliares fue cero. El socket y el directorio temporal ya se habían retirado. Las huellas de las tres imágenes base y los 708 archivos históricos coincidieron con las del inicio. La [auditoría independiente](../../.local/evidence/ryzen-private-smoke-20261129-1130/independent.json) tiene SHA-256 `fad11a10158920e040d7c878763ddef8e5dc840bbdb4938bbaaf9a608b354fc2`.

El primer verificador buscó el estado de cierre en el registro de inicio. Se corrigió para consultar el registro terminal y se repitió únicamente la lectura. El inventario del ensayo registró un solo arranque de VM.

## Alcance del resultado

La medición corresponde a una petición directa al broker del Ryzen en la LAN. El [ensayo posterior con la API del Lenovo](IMP-03-preproduccion-lenovo-ryzen.md) cubre el canal autenticado, SUBMIT con persistencia y solicitudes simultáneas. El [plan del Ryzen](../../infra/preproduction/linux-vm-ryzen.draft.json) conserva el alcance del candidato.
