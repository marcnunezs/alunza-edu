# IMP-07.03 · Cierre de actividad y admisión del envío

El escenario ALZ-HU-010-E2 distingue el cierre antes de la admisión y el cierre
después de la admisión según DEC-002. Cada prueba usa una actividad publicada
distinta del perfil local `alunza-edu-laboratorio-submit`. Las cuentas de
estudiante y profesor tienen sesiones independientes.

| Caso            | Qué hace la prueba                                                                                                                                                                                       | Qué debe quedar                                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOSE-BEFORE`  | La estudiante conserva abierto el diálogo de confirmación. El profesor cierra por la API con su propia sesión y la estudiante confirma.                                                                  | Rechazo `409 ACTIVITY_CLOSED`, borrador recuperado en modo de solo lectura y cero intentos o avance en ambas vistas.                                                                |
| `CLOSE-AFTER`   | La API admite el envío. Una barrera de prueba observa la reserva ya confirmada en PostgreSQL y deja continuar la ejecución tras el cierre del profesor. Chrome repite la petición con la clave original. | Un mismo intento, código y resultado en la respuesta inicial, la repetición y el historial. El progreso del estudiante y el que consulta el profesor se basan en ese único intento. |
| `INVALID-INPUT` | La estudiante introduce un borrador de 65.537 bytes UTF-8. Se comprueba la validación del formulario y se envía el mismo contenido por la API autenticada.                                               | El formulario evita el envío, la API responde `413 CODE_TOO_LARGE` y el texto sigue editable al recargar. La actividad permanece abierta, sin admisión, intento ni avance.          |

La barrera solo sincroniza el cierre con una reserva real en el entorno TEST.
Las marcas de admisión, cierre y persistencia son de PostgreSQL. El contador
registra por separado cada entrada a los adaptadores TEST de embeddings,
generación y revisión.

[Comando y requisitos del laboratorio](../guides/desarrollo-local.md#probar-el-cierre-de-una-actividad-durante-un-envío).

## Resultado del 27 de noviembre de 2026

Chrome 158.0.8127.37 aprobó los tres casos. En `CLOSE-BEFORE` PostgreSQL
registró el cierre a las 09:59:14.090 UTC. Las marcas de admisión y guardado
quedaron vacías y ambas vistas mostraron cero intentos. En `CLOSE-AFTER`
PostgreSQL registró los tres instantes.

| Hecho               | Hora UTC     |
| ------------------- | ------------ |
| Admisión            | 09:59:19.261 |
| Cierre del profesor | 09:59:19.347 |
| Intento guardado    | 09:59:21.392 |

La repetición conservó el intento `1033b721-e796-48d8-981a-cf75f1f4e8a3`, su
código y el diagnóstico `SUCCESS`. Hubo un solo resultado y un evento de cada
tipo, `ATTEMPT_SUBMITTED` y `EXECUTION_COMPLETED`. En `INVALID-INPUT` el
formulario emitió cero peticiones de envío. La API rechazó el mismo contenido
y el editor recuperó el texto completo tras recargar. En los tres casos hubo
cero llamadas al proveedor TEST.

El candidato tiene la huella de fuentes
`45597503d35c14bd733c24dd8a538df7bad2929cc2d37c1f0d7d801bb2bb270e`.
Durante la primera verificación Cypress perdió el informe al cambiar de
archivo de pruebas. La corrida aprobada ejecutó cada archivo en un proceso
de Chrome independiente, contra la misma base. El perfil local terminó con
código 0 y sus servicios se detuvieron.
[Informe de la corrida aprobada](../../.local/reports/imp-07/history/submit-admission-1795773579364-1fed9ab1-7af4-440f-ac37-f1d85cc0958a.json).

La prueba de recuperación del envío también pasó en Chrome con las mismas
fuentes. El borrador sobrevivió al error de guardado y a la recarga. La
solicitud de ayuda previa a la recuperación registró cero llamadas al
proveedor TEST. Reintentar con la clave original dejó un intento y un
ejercicio completado. Solo una solicitud explícita de ayuda posterior al
guardado produjo una llamada al adaptador de embeddings.
[Informe de recuperación](../../.local/reports/imp-07/history/submit-persistence-1795773742087-14fe9b74-5b91-4407-ab44-9acb29bf270c.json).
