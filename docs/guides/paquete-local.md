# Alunza en el Lenovo

El ZIP contiene las fuentes con su manifiesto, las guías de estudiante, profesor y administración, cuatro documentos de cierre y la presentación CAPSTONE. La carpeta `Informe` registra los resultados, las versiones ensayadas y los asuntos pendientes. El archivo `SHA256SUMS.txt` identifica los archivos incluidos.

Al generar un ZIP con `scripts/package-local-delivery.py`, la opción `--office-dir` permite leer los cinco documentos de cierre desde otra carpeta. Por defecto se buscan en `Evidencias CAPSTONE/Fase 3/Evidencia de proyecto` del repositorio actual. Los documentos solo se usan al empaquetar. Para iniciar el proyecto desde el repositorio principal, sigue el [arranque local del README](../../README.md).

## Iniciar otra copia local

Extrae el ZIP en una carpeta permanente, por ejemplo `Documentos\Alunza`. Durante los ensayos en carpetas temporales del Lenovo desaparecieron enlaces de npm a los paquetes del proyecto. Si una instalación pierde esos enlaces, ejecuta `npm ci` desde su carpeta `Alunza` para recuperarlos con el lockfile. Desde la raíz donde extrajiste el ZIP, abre PowerShell con Docker Desktop en modo Linux. Verifica la suma del ZIP con `Get-FileHash` y el archivo `.sha256` entregado al lado. Para la primera instalación se necesita acceso a los paquetes de npm, al runtime Node y a las imágenes indicadas por la aplicación si aún faltan en el Lenovo.

```powershell
if (Test-Path -LiteralPath Alunza) { throw 'Usa la carpeta de instalación existente o una carpeta nueva.' }
Copy-Item -LiteralPath candidato/source -Destination Alunza -Recurse
$manifiesto = Get-Content -Raw -LiteralPath candidato/manifest.json | ConvertFrom-Json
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
$env:ALUNZA_REPRODUCTION_INSTANCE = 'paquete'
npm run local:prepare -- --profile reproduction
npm run local:start -- --profile reproduction
```

Espera el mensaje `LOCAL_READY` y abre [Alunza en el Lenovo](http://127.0.0.1:3360). En otra terminal de la misma copia, activa Node y vuelve a definir `$env:ALUNZA_REPRODUCTION_INSTANCE = 'paquete'`. Ejecuta `npm run local:demo:credentials -- --profile reproduction` para ver la contraseña ficticia. Entra como estudiante con `student.a@alunza.test`, como profesor con `teacher.a@alunza.test` o como administrador con `admin.a@alunza.test`.

Para detener la aplicación conservando sus datos, ejecuta `npm run local:stop -- --profile reproduction`. La ruta de instalación identifica los volúmenes de esa copia. Conserva la carpeta para volver a abrir la misma historia. Las copias comparten los puertos de reproducción y pueden utilizarse por turnos.

El perfil de reproducción utiliza ayuda TEST. Para consultar o continuar una campaña de Azure en el Lenovo, usa la copia Git original que conserva el registro acumulado de gasto y las autorizaciones. La guía `candidato/source/docs/guides/ia-azure-local.md` describe ese perfil, la medición y el corte de gasto. Las credenciales y los respaldos privados se conservan bajo control del propietario del Lenovo.
