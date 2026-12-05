"""Bundle a verified source candidate, its Windows helper and the local manuals."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DOCUMENTS = ROOT / "Evidencias CAPSTONE/Fase 3/Evidencia de proyecto"
OFFICE = (
    "Informe Cierre del Proyecto.docx",
    "Manual de usuario.docx",
    "Plan de Pruebas.docx",
    "Verificación de Alcances.docx",
)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("label")
    parser.add_argument("manifest_sha256")
    parser.add_argument(
        "--office-dir", type=Path, default=DOCUMENTS,
        help="Carpeta de solo lectura con los cinco documentos de la entrega local.",
    )
    args = parser.parse_args()
    if not re.fullmatch("[a-z0-9][a-z0-9-]{0,79}", args.label):
        parser.error("Etiqueta de candidato inválida.")
    if not re.fullmatch("[0-9a-f]{64}", args.manifest_sha256):
        parser.error("Se requiere el SHA-256 del manifiesto.")

    office_dir = args.office_dir.resolve()
    presentations = (
        "Alunza_Fase3_708V_PPT.pptx",
        "Alunza_Fase3_708V_Local_2026-12-02.pptx",
    )
    presentation = next((name for name in presentations if (office_dir / name).is_file()), presentations[0])
    office_files = (presentation, *OFFICE)
    missing = [name for name in office_files if not (office_dir / name).is_file()]
    if missing:
        parser.error(
            f"Faltan documentos en {office_dir}: {', '.join(missing)}. "
            "Indique la carpeta de la entrega con --office-dir."
        )

    candidate = ROOT / ".local/candidates" / args.label
    subprocess.run(
        ["node", "scripts/runner-candidate.mjs", "verify", "--candidate",
         str(candidate), "--expect", args.manifest_sha256],
        cwd=ROOT, check=True,
    )
    manifest = json.loads((candidate / "manifest.json").read_text("utf-8"))
    files = {f"candidato/source/{row['path']}": candidate / "source" / row["path"]
             for row in manifest["inventory"]}
    for name in ("manifest.json", "manifest.sha256"):
        files["candidato/" + name] = candidate / name
    for name in office_files:
        files["CAPSTONE/" + name] = office_dir / name
    files["LEEME.md"] = candidate / "source/docs/guides/paquete-local.md"
    files["Windows/supabase-loopback.exe"] = ROOT / ".tools/supabase-loopback.exe"
    licenses = ROOT / ".tools/loopback-cli-build"
    files["Windows/LICENCIA-Supabase.txt"] = licenses / (
        "cli-b2f10f0169954f5d5ee4f03b49442666532f82fd/apps/cli-go/LICENSE"
    )
    files["Windows/LICENCIA-Go.txt"] = licenses / "go/LICENSE"
    checksums = {name: digest(path) for name, path in files.items()}
    if checksums["Windows/supabase-loopback.exe"] != "8fca69a0c11599d7c0b406e5b66c8f6d05a4e59cad5456b9bb245d3bf6762461":
        raise ValueError("La CLI no coincide con el ejecutable probado en la entrega.")

    output = ROOT / ".local/entregas"
    output.mkdir(parents=True, exist_ok=True)
    bundle = output / (args.label + ".zip")
    if bundle.exists():
        raise FileExistsError(bundle)
    with tempfile.TemporaryDirectory(dir=output) as temporary:
        staging = Path(temporary) / bundle.name
        # The index points into the sealed source tree so relative links in
        # individual reports still resolve against their original directories.
        reports = [
            ("Acta técnica", "entrega-local-2026-12-02.md"),
            ("Requisitos y escenarios", "trazabilidad-entrega-local.md"),
            ("Resultados por escenario", "escenarios-locales-verificados.md"),
            ("Pruebas funcionales", "cierre-local-verificacion-funcional.md"),
            ("Pruebas reales de Azure", "entrega-local-ia-2026-12-02.md"),
            ("Reproducción y accesibilidad", "entrega-accesibilidad-reproduccion-2026-12-02.md"),
            ("Mediciones y huellas de los comprobantes", "comprobantes-entrega-local.json"),
        ]
        for title, name in [
            ("Integración del tutor en la aplicación principal", "2026-12-03-integracion-principal.md"),
            ("Auditoría y demostración del instituto", "2026-12-04-demo-instituto.md"),
        ]:
            if f"candidato/source/docs/work/{name}" in files:
                reports.insert(0, (title, name))
        index = Path(temporary) / "indice.md"
        lines = ["# Resultados de Alunza en el Lenovo", ""]
        for title, name in reports:
            target = f"candidato/source/docs/work/{name}"
            if target not in files:
                raise FileNotFoundError(target)
            lines.append(f"- [{title}](../{target})")
        index.write_text("\n".join(lines) + "\n", encoding="utf-8")
        files["Informe/indice.md"] = index
        checksums["Informe/indice.md"] = digest(index)
        with zipfile.ZipFile(staging, "x", zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
            for name, path in sorted(files.items()):
                archive.write(path, name)
            archive.writestr("SHA256SUMS.txt", "".join(
                f"{value}  {name}\n" for name, value in sorted(checksums.items())
            ))
        with zipfile.ZipFile(staging) as archive:
            if sorted(archive.namelist()) != sorted([*checksums, "SHA256SUMS.txt"]):
                raise ValueError("El inventario del ZIP no coincide.")
            for name, expected in checksums.items():
                with archive.open(name) as stream:
                    if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                        raise ValueError(f"No coincide el contenido del ZIP: {name}")
        checksum = digest(staging)
        checksum_file = staging.with_suffix(".zip.sha256")
        checksum_file.write_text(f"{checksum}  {bundle.name}\n", encoding="ascii")
        # A competing build cannot replace an already published candidate.
        os.link(staging, bundle)
        os.replace(checksum_file, bundle.with_suffix(".zip.sha256"))
    print(json.dumps({"zip": str(bundle), "sha256": checksum, "files": len(checksums)}))


if __name__ == "__main__":
    main()
