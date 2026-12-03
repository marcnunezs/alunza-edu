# Recuperación de la demo local

El 26 de noviembre se consolidaron las fuentes que sustentaban la demo del
24 de noviembre en el commit local `6da01821a2c9`. La huella inicial de 874
fuentes coincidió con la registrada en aquel ensayo. Se utilizó el mismo árbol
de trabajo. Los archivos Office y los adjuntos del usuario quedaron fuera de los
commits técnicos.

El laboratorio es la única copia utilizada para desarrollar y ejecutar Alunza.
Por decisión del usuario, el repositorio principal hermano permanece en su ruta
con su historial y sus cambios pendientes de CAPSTONE.

## Resultado del 26 de noviembre

**Restauración aprobada** sobre el commit `2c8239a4a55e`, con la misma huella
de 882 fuentes en el respaldo y durante todo el ensayo. El respaldo privado
`0de0aecb19de` es el que se conserva de este incremento. El informe de la
corrida es `.local/evidence/local-recovery/restore-87d76dc2695d.json`.

| Comprobación                | Resultado observado                                                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base y archivos restaurados | Coincidieron 87 tablas y la huella de Storage. La copia contiene seis objetos. Se verificaron WAL, integridad de archivos y tiempos de modificación de Storage al extraer.               |
| Estudiante y profesor       | Chrome 158 mostró el avance 1/1 y los cuatro intentos identificados en el respaldo. La API también confirmó la ayuda, los bytes del documento citado y la revisión original de la señal. |
| Administración              | Chrome mostró el evento original de generación del CSV. La API conservó la auditoría y rechazó con 410 la consulta al CSV vencido.                                                       |
| Permisos                    | Cinco lecturas indebidas devolvieron 404, incluida la descarga de la fuente por un docente de otra organización.                                                                         |
| Preservación del origen     | La comparación independiente cubrió 109 tablas del origen, incluidos Auth y migraciones, 52 archivos protegidos y los nombres de los 26 volúmenes existentes. Cero diferencias.          |
| Cierre                      | Cero contenedores, redes, volúmenes o slots de replicación del ensayo. La web y la API de la demo original estaban detenidas antes y después.                                            |

El ensayo de restauración duró 2 min 22 s en este equipo. Los resultados de
conservación completos están en `.local/evidence/local-recovery/original-before.json`
y `original-after.json`. Los identificadores de sesión y las credenciales
permanecen fuera del registro versionado.

Pasaron tipos, lint, formato y las 67 suites de `test:preproduction` con 1.289 pruebas
en la corrida final. Una ejecución previa, simultánea con otras comprobaciones,
registró cuatro timeouts. La repetición en serie mantuvo sus plazos y aserciones.
Lint y formato ahora excluyen los builds generados de DEMO y LOCAL VERIFICATION.

## Qué comprueba el ensayo

El [procedimiento de respaldo y restauración](../guides/desarrollo-local.md#restaurar-la-demo-desde-un-respaldo)
ejercita la parte local de SEC-12 e IMP-07.07. El respaldo físico conserva el
clúster PostgreSQL, el intervalo de WAL necesario, los archivos de Storage y las
referencias de la historia. El manifiesto privado identifica el commit, la huella
de fuentes, las imágenes y las sumas de los archivos. Se requieren las imágenes
locales de los cinco servicios. El respaldo contiene credenciales de la demo.

El verificador abre volúmenes nuevos, comprueba el WAL y compara con el respaldo
las filas de dominio, las cuentas e identidades de Auth, los metadatos de Storage
y sus archivos. Hace esta comparación antes de iniciar NestJS. Las sesiones de
Auth creadas por el ensayo y el mantenimiento normal de respuestas y CSV
vencidos ocurren después en la copia. El informe registra los controles por API,
los resultados de Chrome por rol, la retirada de los recursos temporales y la
comparación del origen cuando se selecciona `--compare-demo`.

## Incidencias observadas

- La configuración de acceso de DEMO rechazó la conexión de replicación física
  del primer intento. La copia online usa las funciones de respaldo de PostgreSQL
  a través de una sesión SQL autorizada, con retención temporal de WAL. Los
  archivos privados del primer intento incompleto se retiraron.
- Comparar la copia después de arrancar NestJS detectó cambios. En el ensayo se
  observó la caducidad normal de la exportación y su evento de auditoría. La
  comparación completa quedó en el punto de restauración, antes del arranque
  de la aplicación. La API comprueba después la lectura del registro durable y
  la respuesta 410 para el CSV vencido.
- Chrome encontró más de un evento para la misma exportación. La verificación
  administrativa filtra por acción e identificador y coteja la fila visible
  con el evento de generación devuelto por la API.
- El controlador original estaba detenido con una marca de propietario antigua.
  `local:recover` comprobó que ese proceso ya no existía y archivó su marca.
  La base y Storage de DEMO continuaron en ejecución.
- Una inspección inicial de Docker mostró la clave TLS de Kong de DEMO en la
  salida local de la herramienta. El informe de verificación y los commits
  técnicos excluyen ese valor. La receta necesaria para recuperar Kong se
  conserva dentro del respaldo privado con acceso restringido.

Los manifiestos y los informes detallados se conservan en las rutas privadas de
la guía. El alcance corresponde a la demo en este equipo, con los proveedores
externos desactivados y lecturas de ayuda ya persistida.
