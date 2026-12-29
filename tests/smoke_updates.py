"""Run Sparkle against the signed feed without installing or launching the real app."""
import http.server
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
SOURCE = DIST / 'Airplay Flixer.app/Contents'


class Feed(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'application/xml')
        self.end_headers()
        self.wfile.write(self.server.feed)


def probe(folder, server):
    bundle = folder / 'Probe.app'
    contents = bundle / 'Contents'
    frameworks = contents / 'Frameworks'
    shutil.copytree(SOURCE / 'Frameworks', frameworks, symlinks=True)
    info = plistlib.loads((SOURCE / 'Info.plist').read_bytes())
    build = info['CFBundleVersion']
    info['SUFeedURL'] = f'http://127.0.0.1:{server.server_port}/appcast.xml'
    info['NSAppTransportSecurity'] = {'NSAllowsLocalNetworking': True}
    binary = contents / 'MacOS' / info['CFBundleExecutable']
    binary.parent.mkdir()
    subprocess.run(['swiftc', '-F', frameworks, '-framework', 'Sparkle', '-Xlinker', '-rpath',
                    '-Xlinker', '@executable_path/../Frameworks', ROOT / 'tests/UpdateProbe.swift',
                    '-o', binary], check=True)
    signed = (DIST / 'appcast.xml').read_bytes()
    older = str(int(build) - 1)
    tampered = signed.replace(b'Airplay Flixer', b'Airplay FlixEr')
    for version, feed, expected in [(older, signed, 0), (build, signed, 2), (older, tampered, 3)]:
        server.feed = feed
        info['CFBundleVersion'] = version
        (contents / 'Info.plist').write_bytes(plistlib.dumps(info))
        subprocess.run(['codesign', '--force', '--sign', '-', bundle], check=True)
        result = subprocess.run([binary, build], timeout=25)
        if result.returncode != expected:
            raise SystemExit(f'Sparkle returned {result.returncode}, expected {expected}')
    print('Sparkle upgrade detection, current build and tamper rejection OK')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp, http.server.HTTPServer(('127.0.0.1', 0), Feed) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            probe(Path(tmp), server)
        finally:
            server.shutdown()
