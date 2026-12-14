"""Index only visitor-facing files already tracked in this site."""
from pathlib import Path
import json
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SECTIONS = {
    "vehicle-v5": "design", "fabrication": "design", "hardware-guide": "design",
    "data": "field", "field-replay": "field", "evidence": "field",
    "simulation": "simulation", "simulation-results": "simulation", "experiments": "simulation",
    "vision": "vision", "vision-method": "vision"
}
FORMATS = {".glb", ".step", ".stp", ".zip", ".dxf", ".pdf", ".csv", ".json", ".md"}


def category(path):
    if path.name == "last-delivery.csv":
        return "simulation"
    if len(path.parts) == 1 and path.suffix in {".css", ".js", ".py"}:
        return "web"
    if path.suffix in {".mp4", ".vtt"}:
        return "media"
    if path.suffix.lower() in FORMATS:
        return SECTIONS.get(path.parts[0])
    return None


def main():
    names = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split(chr(0))
    records = []
    for name in names:
        if not name:
            continue
        path = Path(name)
        group = category(path)
        if group:
            file = ROOT / path
            if file.is_symlink() or not file.is_file():
                raise ValueError(name)
            records.append([name, file.stat().st_size, group])
    data = json.dumps({"files": records}, ensure_ascii=False, indent=2)
    (ROOT / "data/repository.js").write_text("window.r6Repository=" + data + ";\n", encoding="utf8")


if __name__ == "__main__":
    main()
