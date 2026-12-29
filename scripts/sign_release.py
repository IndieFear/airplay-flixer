"""Sign the app-only ZIP and appcast locally before publishing a GitHub release."""
import json
from pathlib import Path
import plistlib
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import sparkle_sdk as sparkle

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'


def appcast(version, minimum, archive, signature):
    rss = ET.Element('rss', {'version': '2.0', 'xmlns:sparkle': 'http://www.andymatuschak.org/xml-namespaces/sparkle'})
    channel = ET.SubElement(rss, 'channel')
    ET.SubElement(channel, 'title').text = 'Airplay Flixer'
    ET.SubElement(channel, 'link').text = sparkle.RELEASES
    ET.SubElement(channel, 'sparkle:bundleIdentifier').text = sparkle.ACCOUNT
    item = ET.SubElement(channel, 'item')
    ET.SubElement(item, 'title').text = f'Airplay Flixer {version}'
    ET.SubElement(item, 'sparkle:version').text = sparkle.build_number(version)
    ET.SubElement(item, 'sparkle:shortVersionString').text = version
    ET.SubElement(item, 'sparkle:minimumSystemVersion').text = minimum
    ET.SubElement(item, 'link').text = f'{sparkle.RELEASES}/tag/v{version}'
    ET.SubElement(item, 'enclosure', {
        'url': f'{sparkle.RELEASES}/download/v{version}/{archive.name}',
        'length': str(archive.stat().st_size), 'type': 'application/octet-stream',
        'sparkle:edSignature': signature,
    })
    ET.indent(rss)
    return ET.tostring(rss, encoding='utf-8', xml_declaration=True)


def main():
    version = json.loads((ROOT / 'extension/manifest.json').read_text())['version']
    archive = DIST / f'Airplay-Flixer-{version}-update.zip'
    with ZipFile(archive) as package:
        info = plistlib.loads(package.read('Airplay Flixer.app/Contents/Info.plist'))
    for field, expected in {
        'CFBundleIdentifier': sparkle.ACCOUNT, 'CFBundleShortVersionString': version,
        'CFBundleVersion': sparkle.build_number(version), 'SUPublicEDKey': sparkle.PUBLIC_KEY,
        'SUFeedURL': sparkle.FEED, 'SURequireSignedFeed': True, 'SURequireFeedBundleIdentifier': True,
        'SUVerifyUpdateBeforeExtraction': True,
    }.items():
        if info.get(field) != expected:
            raise SystemExit(f'Unexpected {field}. Rebuild before signing.')
    with tempfile.TemporaryDirectory() as tmp:
        tools = sparkle.extract_sdk(Path(tmp) / 'sdk') / 'bin'
        account = ['--account', sparkle.ACCOUNT]
        public = subprocess.check_output([tools / 'generate_keys', *account, '-p'], text=True).strip()
        if public != sparkle.PUBLIC_KEY:
            raise SystemExit('Wrong Sparkle key in Keychain.')
        sign = [tools / 'sign_update', *account]
        signature = subprocess.check_output([*sign, '-p', archive], text=True).strip()
        subprocess.run([*sign, '--verify', archive, signature], check=True)
        feed = Path(tmp) / 'appcast.xml'
        feed.write_bytes(appcast(version, info['LSMinimumSystemVersion'], archive, signature))
        subprocess.run([*sign, feed], check=True)
        subprocess.run([*sign, '--verify', feed], check=True)
        (DIST / feed.name).write_bytes(feed.read_bytes())
        print(f'Verified {archive.name} and {feed.name} for v{version}')


if __name__ == '__main__':
    main()
