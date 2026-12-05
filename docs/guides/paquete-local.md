# Instalar y mostrar Alunza en Windows

El ZIP contiene el código, las migraciones, los datos ficticios, el auxiliar de Supabase para Windows y los documentos de CAPSTONE. `SHA256SUMS.txt` identifica cada archivo. La carpeta `candidato` conserva las fuentes selladas y su manifiesto. `Informe/indice.md` lleva a las actas.

## Primera instalación

Usa Windows con PowerShell, Git y Docker Desktop en modo contenedores Linux. La primera instalación puede descargar Node, dependencias de npm e imágenes públicas. Comprueba el SHA-256 del ZIP con `Get-FileHash` y la suma entregada junto al paquete. Extrae el ZIP en una carpeta permanente. Desde esa carpeta ejecuta lo siguiente.

```powershell
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath Alunza) { throw 'Usa la instalación existente o elige otra carpeta.' }
Copy-Item -LiteralPath candidato/source -Destination Alunza -Recurse
$manifiesto = Get-Content -LiteralPath candidato/manifest.json -Raw | ConvertFrom-Json
foreach ($archivo in $manifiesto.inventory) {
    $destino = Join-Path Alunza $archivo.path
    if ((Get-FileHash -LiteralPath $destino -Algorithm SHA256).Hash -ne $archivo.sha256) {
        throw "La copia instalada no coincide en $($archivo.path)"
    }
}
Set-Location -LiteralPath Alunza
. ./scripts/use-node.ps1
$huella = (Get-Content ../candidato/manifest.sha256 -Raw).Trim()
node scripts/runner-candidate.mjs verify --candidate ../candidato --expect $huella
if ($LASTEXITCODE -ne 0) { throw 'El manifiesto o las fuentes no coinciden.' }
Copy-Item -LiteralPath ../Windows/supabase-loopback.exe -Destination .tools/
npm ci --no-audit --no-fund
npm run runner:prepare
$env:ALUNZA_DESKTOP_ENVELOPE = '1'
npm run runner:doctor
```

## Arranque y tres roles

En una instalación independiente puedes usar `npm run principal -- prepare` y `npm run principal -- start`. Abrirá la web en el puerto 3360 y la API en el 4360. Para convivir con otro principal activo, selecciona la siguiente instancia **en cada terminal de esa misma copia**, antes de preparar, arrancar o consultar los datos. Esta opción utiliza web 3370, API 4370 y Supabase 27420–27424.

```powershell
$env:ALUNZA_REPRODUCTION_INSTANCE = 'paquete-paralelo'
npm run principal -- prepare
npm run principal -- start
```

Espera `LOCAL_READY`. Desde otra terminal en `Alunza`, activa Node con `. ./scripts/use-node.ps1` y repite la selección de instancia. Ejecuta los comandos siguientes para consultar las credenciales locales y preparar los casos ficticios con el proveedor TEST.

```powershell
npm run principal -- status
npm run principal -- credentials
npm run principal -- check
npm run principal -- demo-tablero
npm run principal -- demo-paridad
```

El servicio indica la URL y `TEST_EXPLICIT`. Entra desde `/acceso`. Las cuentas usan la contraseña de esta instalación que muestra `credentials`. En `Inicio`, abre «Iniciar tutorial» para recorrer los pasos del rol.

| Cuenta ficticia          | Recorrido                                                                                                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `student.a2@alunza.test` | En Programación I · A1 abre «Paridad en parejas» y «Identificar un número par». El historial conserva el intento fallido, su pista TEST y la corrección. El comando `demo-paridad` también imprime el enlace directo de esta instalación. |
| `teacher.a@alunza.test`  | En A1 abre la actividad y su PDF. Desde el tablero consulta los intentos, el progreso y las señales ficticias creadas por `demo-tablero`.                                                                                                 |
| `admin.a@alunza.test`    | Entra al área de administración de su organización, revisa las reglas y la configuración disponibles.                                                                                                                                     |

En una segunda sesión, `npm run principal -- read` comprueba la historia del recorrido. Para comprobar también el tablero y Paridad en modo de lectura ejecuta `npm run principal -- demo-tablero --read-only` y `npm run principal -- demo-paridad --read-only`. Los comandos conservan los identificadores creados en la copia. Para detener y volver a iniciar en otra ocasión usa `npm run principal -- stop` y `npm run principal -- start`. La ruta de la instalación identifica sus volúmenes y su red de Docker.

## Azure con el recurso del operador

El arranque del ZIP usa el proveedor de pruebas. Los ejemplos históricos de Azure del ejercicio están en `fixtures/demo/scenarios/paridad-azure.json`, junto al PDF ficticio cuya huella identifica el archivo. La aplicación conserva por separado las respuestas que vaya generando cada instalación.

Para activar inferencias reales hace falta un recurso Azure OpenAI propio con sus despliegues de embeddings, generación y revisión, el descriptor público, una clave privada y una corrida de calibración completada para ese recurso y el corpus. El operador custodia la credencial y los libros de gasto fuera del ZIP.

1. Utiliza el directorio de laboratorio que lleva los libros de gasto de ese recurso. Si es una instalación propia nueva creada desde este paquete, ejecuta `git init` en `Alunza` para que la evaluación pueda inventariar las fuentes. El cálculo incluye los archivos no seguidos que pasan las reglas de exclusión de Git. Para una cuenta que ya tiene consumos conserva sus libros de gasto existentes.
2. En una instalación nueva prepara su libro de evaluación mediante `npm run eval:environment` según `docs/guides/ia-azure-local.md` y los scripts de evaluación. La misma guía explica cómo preparar y autorizar una corrida con `npm run local:ai`, comprobar la calibración y registrar el gasto. El subcomando `run` envía datos ficticios al recurso configurado y genera consumo.
3. Azure utiliza la instancia principal dedicada de la instalación del operador (web 3360, API 4360 y base 23422). En ese equipo, con los puertos libres, abre una terminal sin la selección `paquete-paralelo` y ejecuta `npm run principal -- prepare`. Cada instancia tiene su propia base. Con el principal detenido y con una calibración completada y vigente, sigue `docs/guides/desarrollo-local.md`, apartado «Tutor con Azure en la aplicación principal». `ai-enable` comprueba el corpus y el registro de gasto antes de asignar presupuesto. Ejecuta el arranque, la indexación de los materiales y la prueba de ayuda documentados allí. El estado deberá indicar `AZURE`.

```powershell
npm run principal -- ai-enable --ledger-workspace $carpetaLaboratorio --public-env $descriptorIA --credentials $credencialIA --calibration-run $corridaCalibrada
npm run principal -- start
# En otra terminal de esta instalación
npm run principal -- status
npm run principal -- ai-index
npm run principal -- ai-check
```

La demostración de Paridad de este paquete crea su historia TEST. Para ensayar una nueva actividad con Azure, el profesor puede cargar su PDF ficticio para esa actividad y marcar su uso con el tutor siguiendo la guía de usuario. La validación y la generación de ayuda sobre el intento usan entonces la configuración y el presupuesto del operador.
