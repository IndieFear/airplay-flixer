"""Fetch the pinned Sparkle binary distribution for builds and release signing."""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile

VERSION = '2.11.1'
SHA256 = 'd1ab0b72bb04127d1bc3c530a65521a69399149c772d18937e4b5a18a73ade98'
ACCOUNT = 'com.airplay-flixer.app'
PUBLIC_KEY = 't/06wFCuGt8GSB6QDgs17txZMoD0snAIlrMCOCVDd7I='
RELEASES = 'https://github.com/IndieFear/airplay-flixer/releases'
FEED = RELEASES + '/latest/download/appcast.xml'


def extract_sdk(destination):
    name = f'Sparkle-{VERSION}.tar.xz'
    url = f'https://github.com/sparkle-project/Sparkle/releases/download/{VERSION}/{name}'
    archive = Path(os.environ.get('SPARKLE_ARCHIVE', Path.home() / 'Library/Caches/AirplayFlixer' / name))
    if not archive.exists():
        archive.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=archive.parent) as tmp:
            download = Path(tmp) / name
            subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', download, url], check=True)
            download.replace(archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
        raise SystemExit(f'Sparkle checksum mismatch. Check {archive} before rebuilding.')
    destination.mkdir()
    subprocess.run(['/usr/bin/tar', '-xf', archive, '-C', destination], check=True)
    return destination


def build_number(version):
    major, minor, patch = map(int, version.split('.'))
    if not (0 <= minor < 1000 and 0 <= patch < 1000 and major >= 0):
        raise ValueError('Invalid release version')
    return str(major * 1000000 + minor * 1000 + patch)
