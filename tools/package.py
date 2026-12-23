"""Build a deterministic folder-install ZIP from approved plugin sources."""
from pathlib import Path
from hashlib import sha256
import json
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
source = root / 'plugin'
manifest = json.loads((source / 'orca-plugin.json').read_text(encoding='utf8'))
out = root / 'release'
out.mkdir(exist_ok=True)
target = out / f"{manifest['id']}-{manifest['version']}.zip"
paths = ['orca-plugin.json', 'tsconfig.json', 'worker/main.mjs', 'runtime/provider.cjs',
         'runtime/NOTICE.txt', 'src/panel.tsx', 'src/Skydive.tsx', 'src/panel.test.tsx', 'src/protocol.ts',
         'src/panel.check.ts', 'worker/skydive.mjs', 'scripts/native-codex/Connect-Skydive.ps1',
         'scripts/native-codex/SkydiveSession.cs', 'scripts/native-codex/SkydiveWindow.cs',
         'Open-Codex.cmd', 'scripts/native-codex/open.ps1', 'scripts/native-codex/activate.py',
         'scripts/native-codex/desktop.ps1', 'scripts/native-codex/verify.ps1', 'README.md']
files = {manifest['id'] + '/' + name: source / name for name in paths}
with ZipFile(target, 'w') as archive:
    for name, path in sorted(files.items()):
        if not path.is_file() or path.is_symlink() or root not in path.resolve().parents:
            raise ValueError(name)
        info = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        archive.writestr(info, path.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(target, 'r') as archive:
    for name, path in files.items():
        if archive.read(name) != path.read_bytes():
            raise ValueError(name)
digest = sha256(target.read_bytes()).hexdigest()
checks = [f'{sha256(p.read_bytes()).hexdigest()}  {p.name}\n'
          for p in sorted(out.glob('codex-desktop-bridge-*.zip'))]
(out / 'SHA256SUMS').write_text(''.join(checks), encoding='ascii', newline='\n')
print(target.name, digest)
