# Integración y arranque del repositorio principal

El 3 de diciembre de 2026 se trasladaron al repositorio `alunza-edu` las fuentes de la entrega local y los tutoriales por rol que estaban en el árbol de trabajo del laboratorio. La comparación partió del commit `dd7982d` del principal y del laboratorio en `a265b95` con sus cambios de trabajo. Incorporó 147 archivos nuevos y actualizó 159. Se conservaron los 51 archivos técnicos y documentales exclusivos del principal, incluidos los comprobantes históricos y la exportación SQL de octubre.

## Instalación en el Lenovo

`npm run principal -- prepare` y `npm run principal -- start` seleccionan una instancia de reproducción identificada por la ruta del checkout. En esta instalación, la web responde en `http://127.0.0.1:3360`, la API en `http://127.0.0.1:4360` y el acceso a Supabase en `http://127.0.0.1:23421`. La ayuda utiliza el perfil TEST. Los resultados de las campañas con Azure se conservan en el [acta de diciembre](entrega-local-2026-12-02.md).

Con Node 24.21.0 y npm 11.19.0, `npm ci` instaló 917 paquetes del lockfile. Los cinco enlaces de npm a los workspaces se resolvieron dentro del principal. Se instaló el ejecutable de Supabase para loopback tras cotejar su SHA-256 con la huella fijada en el empaquetador. El perfil creó sus credenciales y volúmenes y aplicó 32 migraciones.

La primera compilación encontró referencias a rutas eliminadas en los tipos que Next.js había generado el 23 de octubre. Las cachés anteriores `apps/web/.next` y `apps/web/.next-e2e` se conservaron en `.local/migracion-principal-20261203/cache-web-octubre`. La segunda preparación compiló la API y la web, aprovechó la base inicializada y terminó en `PREPARED`.

## Pruebas ejecutadas desde el principal

| Comprobación                                      | Resultado                                                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inicio y salud                                    | El controlador alcanzó `LOCAL_READY`. La pantalla de acceso y la disponibilidad de la API respondieron HTTP 200.                                                                                                       |
| Ejecutor Docker                                   | El diagnóstico verificó la imagen, los límites de CPU y memoria, la ejecución de prueba y la retirada de la cápsula.                                                                                                   |
| Recorrido de estudiante, profesor y administrador | `npm run principal -- check` pasó 13 controles. Se probaron publicación, ejecución de JavaScript, cuatro intentos persistidos, ayuda con fuente, revisión de señal, exportación de auditoría y denegaciones de acceso. |
| Navegación y accesibilidad                        | En Chrome 158 pasaron los tres casos de Cypress. Los tres roles se comprobaron con teclado y en seis vistas, a anchos de 1280 y 320 píxeles.                                                                           |
| Tutoriales por rol                                | En Chrome pasaron los diez casos del tutorial, incluidos el cambio de organización, el acceso revocado y el modo de lectura. Se usó el servidor de prueba de los tutoriales en 3387 con sesiones de prueba.            |
| Persistencia tras reiniciar                       | Después de detener y volver a arrancar los servicios, `npm run principal -- read` pasó seis controles y recuperó los cuatro intentos, la ayuda, la revisión docente y la auditoría.                                    |
| Artefactos públicos                               | Se revisaron 45 artefactos del build para comprobar que las credenciales privadas y claves de firma de esta instalación no aparecieran en los archivos servidos al navegador.                                          |
| Tipos, lint y arquitectura                        | Pasaron el control de tipos de los workspaces y Cypress, ESLint y la revisión de 243 archivos y 926 relaciones entre los cinco paquetes.                                                                               |

La primera ejecución de la suite detectó que seis capturas enlazadas desde los informes de IMP-02 e IMP-03 faltaban en el paquete de fuentes. Se incorporaron sus rutas y huellas SHA-256 al empaquetador. La prueba de empaquetado en el principal verificó 1.233 archivos de fuentes y cotejó las huellas de 1.245 entradas del ZIP, incluidos los cinco documentos de la entrega leídos del laboratorio mediante `--office-dir`.

Después de la corrección, `npm test` completó las 224 suites y pasaron los 4.072 casos. La API aportó 1.138 casos, la web 151, los contratos 238, el ejecutor 677, el módulo de ayuda 449 y la preproducción 1.419. La suite del empaquetador cubrió la restauración exacta de las capturas y el rechazo de una imagen alterada.

El control global de formato conservó los ocho avisos de archivos históricos que ya constaban en [la sincronización de noviembre](2026-11-22-sincronizacion-principal.md). El control de cobertura histórica terminó con cero errores y señaló 33 comprobantes opcionales que no están disponibles en el principal. Los perfiles de integración que comparten puertos con la demo activa del laboratorio quedaron fuera de esta corrida.

La comparación de `Evidencias CAPSTONE` abarcó los nombres, las huellas SHA-256 de sus 80 archivos, sus 17 subcarpetas, los tiempos de modificación y el estado de la carpeta en Git. La comprobación no encontró diferencias. Los comandos para operar esta instalación están en la [guía de desarrollo local](../guides/desarrollo-local.md).
