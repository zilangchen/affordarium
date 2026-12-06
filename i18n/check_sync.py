#!/usr/bin/env python3
"""Fail when the English and Chinese pages are out of step.

Run before every commit (it is installed as the pre-commit hook with
`python3 i18n/check_sync.py --install`). It rebuilds every <page>.zh.html and
fails if
  * any English text has no Chinese translation yet (see i18n/missing.tsv), or
  * a rebuilt Chinese page differs from the staged one (English was edited but
    the Chinese page was not rebuilt and staged with it), or
  * the rebuilt site search index (search/index.*.json) differs from the staged one.
  * theme/dark.css differs from what theme/build_dark.py makes from the light stylesheets.
Text that should stay as it is (file names, register addresses) is entered in
zh.json with the English text as its translation.
"""
import os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "i18n", "build_zh.py")

if "--install" in sys.argv:
    hook = os.path.join(ROOT, ".git", "hooks", "pre-commit")
    with open(hook, "w") as f:
        f.write("#!/bin/sh\nexec python3 i18n/check_sync.py\n")
    os.chmod(hook, 0o755)
    print("installed", os.path.relpath(hook, ROOT))
    sys.exit(0)

out = subprocess.run([sys.executable, BUILD, "--missing"], cwd=ROOT, capture_output=True, text=True)
print(out.stdout.strip().splitlines()[-1] if out.stdout.strip() else out.stderr)
if out.returncode:
    sys.exit(out.returncode)
missing = os.path.join(ROOT, "i18n", "missing.tsv")
count = sum(1 for _ in open(missing, encoding="utf8")) if os.path.exists(missing) else 0
problems = []
if count:
    problems.append(f"{count} English segments have no Chinese yet: translate them (i18n/missing.tsv), --merge, rebuild")
subprocess.run([sys.executable, os.path.join(ROOT, "search", "build_index.py")], cwd=ROOT, capture_output=True, text=True, check=True)
subprocess.run([sys.executable, os.path.join(ROOT, "i18n", "build_live.py")], cwd=ROOT, capture_output=True, text=True, check=True)
try:  # dark theme is generated from the light stylesheets
    subprocess.run([sys.executable, os.path.join(ROOT, "theme", "build_dark.py")], cwd=ROOT, capture_output=True, text=True, check=True)
except subprocess.CalledProcessError as e:
    problems.append("theme/build_dark.py failed (pip install tinycss2?): " + e.stderr.strip()[-300:])
stale = subprocess.run(["git", "diff", "--name-only", "--", "*.zh.html", "search/index.*.json", "theme/dark.css", "i18n/live.zh.js"], cwd=ROOT, capture_output=True, text=True).stdout.split()
if stale:
    problems.append("Chinese pages or the search index changed on rebuild and are not staged: " + " ".join(stale))
untracked = subprocess.run(["git", "ls-files", "--others", "--exclude-standard", "--", "*.zh.html", "search/index.*.json"], cwd=ROOT, capture_output=True, text=True).stdout.split()
if untracked:
    problems.append("new Chinese pages are not added: " + " ".join(untracked))
if problems:
    print("English and Chinese are out of step:\n  - " + "\n  - ".join(problems))
    sys.exit(1)
print("English and Chinese pages are in step.")
