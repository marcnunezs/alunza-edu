# Entorno local y recorridos de los tres roles — 24/11/2026

## Alcance autorizado

Estabilizar el entorno local y verificar estudiante, profesor y administrador,
sin desplegar, conservando cambios y datos existentes. Se mantienen AD-ARQ-001,
AD-IA-001, los 27 RF y los límites del ejecutor. La IA del perfil nuevo es TEST
explícita; no se invocan proveedores externos.

Se reutilizan los escenarios RF/HU/CU/PT de acceso e identidad (001, 020–022),
contenido (002–008, 023–025), práctica y ayuda (009–014), progreso y seguimiento
(015–019, 026) y auditoría (027). El foco Cypress comprende 55 casos existentes;
no sustituye los 108 escenarios originales ni el cierre integral de IMP-07.

## Implementación

- Perfiles persistente DEMO y desechable LOCAL VERIFICATION con proyectos Docker,
  workspaces, firma, runtime y builds propios. Se conserva TEST histórico.
- Controlador versionado con preparación sin reset, seed inicial, estado,
  arranque, parada por propietario, recuperación de lock y diagnóstico saneado.
- Selector `--local-roles`, comando `local:verify` y comprobación de historia
  conectada `local:check`, con relectura tras reinicio.
- [Guía reproducible](../guides/desarrollo-local.md).

La revisión independiente encontró y corrigió el conflicto entre flags de build
E2E/verificación y la falta de diagnóstico y recuperación de propietario. Las
identidades y puertos se validan antes de operar; los comandos nuevos no
conciliaron ni retiraron el lock histórico de la demo del 20/11.

## Evidencia inicial

Docker estaba detenido. Tras iniciarlo, se identificaron los contenedores que
arrancaron automáticamente. Se registraron hashes de 49 archivos protegidos,
220 tablas entre DEV/TEST/LAB-EVAL y 22 volúmenes, en
`.local/local-stabilization-20261124/before.json`. Se detuvo exclusivamente el
stack TEST histórico para liberar los puertos compartidos, sin borrar volúmenes.

`local:doctor` y `runner:doctor` aprobaron con Node 24.21.0, Supabase CLI 2.101.0,
Docker 29.7.2 y Compose 5.3.1. El runner comprobó límites de proceso, capacidades
y limpieza; no hubo llamadas remotas.

## Verificación del candidato

- Preparación, build DEMO y arranque real: aprobados; API y web saludables.
- Lint y typecheck del repositorio: aprobados.
- Scripts/operación: `test:preproduction`, 65 suites y 1.272 pruebas aprobadas.
  Aislamiento histórico: 31 pruebas aprobadas. Los focos nuevos se verificaron
  también por separado; sus conteos no se suman como cobertura adicional.
- Artefactos públicos: 45 comprobados por build, DEMO y LOCAL VERIFICATION,
  sin credenciales privadas ni firma. El escaneo de verificación rechazó una
  invocación sin `ALUNZA_TEST_PROFILE`; aprobado al explicitar su perfil.
- Historia HTTP conectada: 13 comprobaciones aprobadas, cuatro intentos
  persistidos, seis materiales, ayuda TEST con fuente, señal real revisada,
  progreso 1/1 y auditoría/CSV. Conservó 2 organizaciones, 3 clases y 10 ejercicios.
- Formato global: una advertencia en `infra/runner/README.md`, archivo con
  cambios previos ajeno a este incremento. No se reformateó para ocultarla.

El primer preflight del smoke rechazó el binding wildcard de Docker antes de
mutar dominio. Se corrigió el reconocimiento de las interfaces locales,
manteniendo contenedor y puerto exactos; el informe declara que no verifica el
firewall. La revisión detectó además la caducidad de CSV a 24 horas: la relectura
ahora comprueba el rechazo por vencimiento y su auditoría, sin renovar exports.

La primera corrida de navegador aprobó 54/55 casos, sin pendientes ni omitidos.
El único fallo, `IMP03-09`, esperaba «creará un intento distinto», mientras que
la interfaz existente informa «creará una solicitud distinta». Se actualizó
únicamente esa expectativa, conservando las comprobaciones de claves de
idempotencia, dos intentos distintos, código enviado y respuestas fuera de orden.
El informe y diagnóstico fallidos se conservaron en
`.local/local-stabilization-20261124/e2e-first-run/`.

La comparación posterior confirmó hashes idénticos en los 49 archivos
protegidos y las 220 tablas de dominio/Storage de DEV, TEST y LAB-EVAL, sin
volúmenes anteriores ausentes. La lectura de TEST requirió arrancar y volver a
detener sólo su contenedor de base de datos; no se reconstruyó su contenido.
El registro está en `.local/local-stabilization-20261124/after.json`.

La segunda corrida de navegador aprobó **55/55 casos en nueve specs**, con cero
fallos, pendientes u omitidos, en Chrome 157.0.8103.80 y Cypress 16.0.0. Duración
del navegador: 405.383 ms. El inventario está completo y el SHA-256 de fuentes
coincide antes/después:
`7851540141590ad5c02f78faab5d41b9a905eb5dc36b0549b4f0b67d9ca39132`.
Informe: `.local/reports/imp-00-05/e2e-local-roles.json`.

La preparación repetida terminó `PREPARED` con `seededNow: false`, sin volver a
cargar fixtures. Tras detener/reiniciar Supabase, API y web, el perfil DEMO
terminó `READY`; `local:check -- --read-only` aprobó sus seis controles. Conservó
los mismos cuatro intentos, ayuda/fuente, señal revisada, progreso y auditoría,
sin nuevas mutaciones de dominio. La relectura renueva sesiones Auth y escribe
reportes locales. Se deja la demo activa en `http://127.0.0.1:3300`, con parada
disponible mediante `npm run local:stop`.

El incremento local queda verificado. El resumen de preservación está en
`.local/local-stabilization-20261124/preservation.json`; los informes HTTP
fechados y el snapshot durable están en `.local/evidence/local-demo/`.
No se atribuye aceptación integral, docente, Azure, Sandbox productivo ni CI
completa. La evidencia privada está bajo `.local/evidence/local-demo` y
`.local/local-stabilization-20261124`.
