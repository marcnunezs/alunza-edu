# IMP-07.03 · Borrador y recuperación ante fallo de guardado

La prueba cubre la rama de persistencia de ALZ-HU-010-E2 y RNF-CON-01.
Participan el editor de estudiante, la API NestJS, Auth, PostgreSQL, el ejecutor
Docker y la vista de detalle del profesor. La generación, la revisión y los
embeddings usan adaptadores TEST instrumentados en la entrada de cada método.

## Cómo se comprueba

1. Una estudiante abre **Sumar dos números** de la actividad publicada **Primeros
   pasos**. Envía código con un salto de línea y texto acentuado. Un trigger de
   PostgreSQL lanza un error al marcar la reserva como completada. Para entonces
   la transacción ya intentó escribir el intento, el resultado y los eventos.
   Una secuencia registra que el trigger se ejecutó, incluso tras el rollback.
2. Chrome comprueba el error `503 PERSISTENCE_UNAVAILABLE`, edita el código y
   recarga. Comprueba el borrador editado, el historial vacío y el progreso sin
   intentos. Una petición autenticada de ayuda para el identificador de ejecución
   pendiente debe recibir `404 RESOURCE_NOT_FOUND`. Se leen las solicitudes,
   los despachos persistidos y las entradas al proveedor TEST. El progreso se
   consulta con la sesión de la estudiante por la API que usa el producto.
3. El arnés retira el trigger y vence el plazo de esa reserva. El reconciliador
   real confirma la evidencia que ya produjo el ejecutor. La estudiante pulsa
   **Recuperar envío**. Chrome contrasta la clave de idempotencia, el código y
   el identificador de ejecución con los del envío original.
4. Tras la confirmación, la estudiante pide ayuda. El contador debe detectar la
   llamada de embeddings. El profesor abre el intento y verifica el código
   original, el diagnóstico y el avance atribuido a ese intento.

El comando y los requisitos están en la
[guía del laboratorio](../guides/desarrollo-local.md#probar-un-fallo-al-guardar-un-envío).

## Resultado del 26 de noviembre de 2026

Chrome 158.0.8127.37 aprobó el recorrido completo. El fallo se activó una vez.
El borrador conservó la edición posterior al envío incluso después de recargar
y recuperar el intento. El profesor pudo leer el código enviado originalmente
y su diagnóstico `SUCCESS`.

| Observación                                       | Intentos confirmados | Ejercicios completados | Solicitudes de ayuda | Llamadas al proveedor TEST |
| ------------------------------------------------- | -------------------: | ---------------------: | -------------------: | -------------------------: |
| Guardado fallido (503)                            |                    0 |                      0 |                    0 |                          0 |
| Ayuda rechazada para la ejecución pendiente (404) |                    0 |                      0 |                    0 |                          0 |
| Envío recuperado con la misma clave (201)         |                    1 |                      1 |                    0 |                          0 |
| Ayuda solicitada para el intento confirmado (202) |                    1 |                      1 |                    1 |            1 de embeddings |

La ejecución conservó su identificador durante las cuatro lecturas. PostgreSQL
registró un resultado y un evento de cada tipo (`ATTEMPT_SUBMITTED` y
`EXECUTION_COMPLETED`). La generación y la revisión quedaron en cero también
en el control positivo, que se realizó sin materiales publicados.

La evidencia corresponde al árbol de trabajo sobre `a265b95c68d8`, con huella
de fuentes `6557e5d72f5f07ff9120d02bce3061f1704e67826d9fc951aeeea8c325f4aa87`.
El [informe local de esa ejecución](../../.local/reports/imp-07/history/submit-persistence-1795726298688-e2413e58-9ba4-424a-bf18-c62350f47485.json)
contiene los contadores por etapa y los identificadores ficticios. El comando
terminó con código 0 y detuvo el perfil de prueba. La API y Chrome usaron
direcciones de loopback. Durante el ensayo, la CLI de Supabase publicó los
puertos de sus contenedores en las interfaces del host.
