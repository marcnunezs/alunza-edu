# Trazabilidad de los 27 requisitos de Alunza en local

Cada columna corresponde al escenario E1, E2, E3 o E4 de la historia con el mismo número que el requisito. Por ejemplo, la cuarta celda de RF-001 identifica ALZ-HU-001-E4. El [catálogo de escenarios](../../specs/03-flujos-y-criterios-de-aceptacion.md) contiene sus precondiciones y resultados esperados.

Los [resultados por escenario](escenarios-locales-verificados.md) relacionan cada comprobación HTTP, Cypress y pgTAP con sus recibos de diciembre. Las celdas indican qué observó cada corrida y permiten distinguir una comprobación pendiente de una que falló.

«Cubierto al corte» conserva la clasificación de la matriz IMP-07. «Caso reforzado» remite a la nueva aserción HTTP, SQL o de navegador. «Azure» requiere evidencia del proveedor real. «Ejecutor local» requiere la prueba aplicable en Docker y deja el componente remoto fuera del alcance. Los resultados por versión, incluidos fallos, se consultan en el [anexo funcional](cierre-local-verificacion-funcional.md) y en el [acta de entrega](entrega-local-2026-12-02.md).

| Requisito  | Acción prevista                                                                                                   | E1                | E2                | E3                | E4                |
| ---------- | ----------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------- | ----------------- | ----------------- |
| ALZ-RF-001 | Administrador, profesor y estudiante: autenticarse y operar según rol, estado, organización y clase               | Cubierto al corte | Cubierto al corte | Cubierto al corte | Caso reforzado    |
| ALZ-RF-002 | Profesor: crear y actualizar una clase con datos básicos y mecanismo de incorporación                             | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-003 | Estudiante: incorporarse a clase mediante código o invitación válida                                              | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-004 | Profesor: crear, editar y consultar ejercicios con enunciado, plantilla, dificultad, conceptos, pruebas y límites | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-005 | Profesor: componer actividad con ejercicios ordenados y controlar DRAFT, PUBLISHED y CLOSED                       | Cubierto al corte | Cubierto al corte | Caso reforzado    | Cubierto al corte |
| ALZ-RF-006 | Profesor: cargar material oficial y extraer, fragmentar, indexar y asociar metadatos a clase/actividad            | Azure             | Caso reforzado    | Cubierto al corte | Cubierto al corte |
| ALZ-RF-007 | Estudiante: consultar actividades publicadas y su avance                                                          | Cubierto al corte | Cubierto al corte | Cubierto al corte | Caso reforzado    |
| ALZ-RF-008 | Estudiante: abrir un ejercicio y visualizar enunciado, conceptos, plantilla y pruebas visibles                    | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-009 | Estudiante: ejecutar JavaScript en un entorno controlado                                                          | Ejecutor local    | Cubierto al corte | Cubierto al corte | Ejecutor local    |
| ALZ-RF-010 | Estudiante: enviar solución y registrar intento con código, fecha, eventos y resultado técnico                    | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-011 | Sistema/estudiante: presentar diagnóstico técnico determinista del intento                                        | Cubierto al corte | Caso reforzado    | Caso reforzado    | Cubierto al corte |
| ALZ-RF-012 | Estudiante: solicitar pistas progresivas vinculadas al intento                                                    | Azure             | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-013 | Sistema/estudiante: generar retroalimentación contextual con evidencia técnica y RAG autorizado                   | Azure             | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-014 | Estudiante: reintentar ejercicio sin perder historia                                                              | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-015 | Estudiante: consultar progreso explicable por actividad y concepto                                                | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-016 | Profesor: visualizar tablero interno con actividad, avance, fallas, conceptos y señales                           | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-017 | Profesor: consultar detalle de estudiante con intentos, resultados y evidencia de progreso                        | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-018 | Sistema/profesor: generar y revisar señales explicables de inactividad, error repetido y estancamiento            | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-019 | Profesor: marcar una señal como revisada                                                                          | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-020 | Administrador: crear, actualizar y archivar organizaciones dentro del ámbito autorizado                           | Caso reforzado    | Cubierto al corte | Cubierto al corte | Caso reforzado    |
| ALZ-RF-021 | Administrador: invitar, activar/deshabilitar usuarios y asignar roles autorizados                                 | Cubierto al corte | Caso reforzado    | Cubierto al corte | Cubierto al corte |
| ALZ-RF-022 | Administrador: mantener cursos/clases y asignar profesores de la misma organización                               | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-023 | Administrador: crear, editar y archivar conceptos                                                                 | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-024 | Administrador: gobernar propiedad, versión, visibilidad y archivado del banco reutilizable                        | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-025 | Administrador: gobernar fuentes, visibilidad, indexación y aislamiento de material RAG                            | SQL y Azure       | Cubierto al corte | Cubierto al corte | Caso reforzado    |
| ALZ-RF-026 | Administrador: configurar, versionar y activar reglas deterministas                                               | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |
| ALZ-RF-027 | Administrador: consultar auditoría y exportar registros operativos autorizados en CSV                             | Cubierto al corte | Cubierto al corte | Cubierto al corte | Cubierto al corte |

La revocación, la lectura entre organizaciones, la idempotencia y la persistencia de intentos se comprueban con las mismas cuentas y operaciones que utiliza la aplicación. Los seis recorridos integrales vinculan estos requisitos a una historia de estudiante, profesor o administración.
