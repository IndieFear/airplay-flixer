"""Local VLC receiver for a disposable unpacked Chrome test extension."""
import asyncio
import json
import re
import secrets
import shutil
import signal
import sys
import subprocess
import tempfile
from pathlib import Path

import aiohttp
from aiohttp import web

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'companion'))
from airplay_flixer.media import MediaSession
from airplay_flixer.opensubtitles import OpenSubtitles
from airplay_flixer.subdl import SubDL

VLC = '/Applications/VLC.app/Contents/MacOS/VLC'
DEST = ROOT / 'dist' / 'VLC Test'


def extension(base, token):
    # Separate extension identity and random per-run capability. Never package this copy.
    shutil.copytree(ROOT / 'extension', DEST, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns('* 2.*', '.DS_Store'))
    manifest = json.loads((DEST / 'manifest.json').read_text())
    manifest.pop('key')
    manifest['permissions'].remove('nativeMessaging')
    manifest['name'] = 'Airplay Flixer · VLC Test'
    manifest['commands']['cast-current'].pop('suggested_key')
    (DEST / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    background = DEST / 'background.js'
    js = background.read_text()
    bridge = f"""async function native(message) {{
      const response = await fetch("{base}/rpc", {{
        method:"POST", credentials:"omit", redirect:"error",
        headers:{{"Content-Type":"application/json", "Authorization":"Bearer {token}"}},
        body:JSON.stringify(message)
      }});
      const data = await response.json();
      if (!data.ok) throw new Error(data.error);
      return data.result;
    }}

"""
    background.write_text(js[:js.index('function native(')] + bridge + js[js.index('const analyses ='):])
    background.chmod(0o600)
    for name in ('background.js', 'popup.js', 'player-overlay.js'):
        path = DEST / name
        text = path.read_text().replace('"AirPlay"', '"VLC"').replace('Connecting to TV…', 'Connecting to VLC…')
        text = text.replace('Update the companion for automatic source analysis.', 'VLC test mode · Local playback')
        text = text.replace('$("pairing-card").hidden = state?.selectedProtocol === "dlna"', '$("pairing-card").hidden = true')
        path.write_text(text)
    print(f'VLC Test — Chrome : {DEST}', flush=True)


class Receiver:
    def __init__(self, client):
        self.client = client
        # The test extension has its own catalog settings, separate from the installed app.
        folder = ROOT / '.test-state' / 'vlc'
        folder.mkdir(parents=True, mode=0o700, exist_ok=True)
        self.catalogs = {'os': OpenSubtitles(folder), 'sd': SubDL(folder)}
        self.media = self.process = self.reader = None
        self.lock = asyncio.Lock()
        self.token = secrets.token_urlsafe(32)
        self.confirmed = self.paused = False
        self.position = 0

    async def relay(self, request):
        if not self.media or request.match_info['session'] != self.media.id:
            raise web.HTTPNotFound()
        return await self.media.serve(request)

    def send(self, command):
        if self.process and self.process.returncode is None:
            self.process.stdin.write((command + '\n').encode())

    async def monitor(self, process):
        async for line in process.stdout:
            text = line.decode(errors='replace').lstrip('> ').strip()
            if '( state playing )' in text or '( state paused )' in text:
                self.paused = 'paused' in text
            if re.fullmatch(r'\d+', text):
                self.position = int(text)
                if self.position > 0:
                    self.confirmed = True

    async def stop(self):
        if self.process:
            self.send('quit')
            try:
                await asyncio.wait_for(self.process.wait(), 3)
            except TimeoutError:
                self.process.kill()
                await self.process.wait()
            await self.reader
            self.process = None
        if self.media:
            await self.media.close()
            self.media = None
        self.confirmed = self.paused = False
        self.position = 0

    async def cast(self, payload):
        await self.stop()
        self.media = MediaSession(self.client, payload, self.base)
        try:
            url = await self.media.prepare(self.base)
            position = max(0, min(86400, float(payload.get('position') or 0)))
            self.process = await asyncio.create_subprocess_exec(
                VLC, '--ignore-config', '--no-media-library', '--no-video-title-show',
                '--extraintf=rc', '--rc-fake-tty', '--play-and-exit', f'--start-time={position}', url,
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            self.reader = asyncio.create_task(self.monitor(self.process))
        except BaseException:
            await self.stop()
            raise

    async def dispatch(self, message):
        action = message.get('action')
        prefix, _, operation = action.partition('_')
        if prefix in self.catalogs:
            provider = self.catalogs[prefix]
            if operation == 'configure':
                return await provider.configure(self.client, message)
            if operation == 'search':
                return await provider.search(self.client, message)
            if operation == 'download':
                return await provider.download(self.client, message.get('fileId'))
        if self.process and self.process.returncode is not None:
            await self.stop()
        if action == 'cast':
            await self.cast(message['media'])
        elif action == 'stop':
            await self.stop()
        elif action == 'toggle':
            self.send('pause')
            self.send('status')
            await asyncio.sleep(.2)
        elif action == 'seek':
            self.send(f"seek {max(0,min(86400,int(message['position'])))}")
        elif action not in ('status', 'scan', 'select'):
            raise ValueError('This command is unavailable in VLC Test.')
        if self.process:
            self.send('status')
            self.send('get_time')
        return dict(selected='vlc', selectedName='VLC · Mac', selectedProtocol='vlc', selectedPaired=True,
                    opensubtitles=self.catalogs['os'].status(), subdl=self.catalogs['sd'].status(),
                    devices=[], casting=bool(self.process), paused=self.paused, confirmed=self.confirmed,
                    position=self.position, duration=self.media.duration if self.media else 0,
                    title=self.media.title if self.media else '', subtitleSession=self.media.id if self.media else '',
                    stream=self.media.telemetry.snapshot() if self.media else None)

    async def rpc(self, request):
        if not secrets.compare_digest(request.headers.get('Authorization',''), 'Bearer ' + self.token):
            raise web.HTTPForbidden()
        try:
            async with self.lock:
                result = await self.dispatch(await request.json())
            return web.json_response(dict(ok=True, result=result))
        except Exception as exc:
            return web.json_response(dict(ok=False, error=str(exc) if isinstance(exc, ValueError) else 'VLC test failed.'))


async def main(fixture=None):
    demo = fixture is not None
    async with aiohttp.ClientSession(cookie_jar=aiohttp.DummyCookieJar(), timeout=aiohttp.ClientTimeout(total=30)) as client:
        receiver = Receiver(client)
        app = web.Application()
        app.router.add_post('/rpc', receiver.rpc)
        app.router.add_get('/media/{session}/{tail:.*}', receiver.relay)
        if demo:
            app.router.add_static('/fixture', fixture)
        runner = web.AppRunner(app, access_log=None)
        await runner.setup()
        await web.TCPSite(runner, '127.0.0.1', 0).start()
        receiver.base = f'http://127.0.0.1:{runner.addresses[0][1]}'
        try:
            if demo:
                async def rpc(action, **kw):
                    async with client.post(receiver.base+'/rpc', json=dict(action=action, **kw),
                                           headers={'Authorization':'Bearer '+receiver.token}) as response:
                        data = await response.json()
                        assert data['ok'], data
                        return data['result']
                await rpc('cast', media=dict(url=receiver.base+'/fixture/playlist.m3u8', kind='hls',
                                             title='Airplay Flixer VLC Test', position=2, duration=18))
                for _ in range(24):
                    await asyncio.sleep(.5)
                    state = await rpc('status')
                    if state['confirmed'] and state['position'] >= 3:
                        break
                print('VLC playback:', state['confirmed'], state['position'], state['stream'], flush=True)
                assert state['confirmed'] and state['position'] >= 3
                await rpc('toggle')
                await asyncio.sleep(.7)
                assert (await rpc('status'))['paused']
                assert not (await rpc('stop'))['casting']
                print('Pause and stop OK')
            else:
                extension(receiver.base, receiver.token)
                done = asyncio.Event()
                for sig in (signal.SIGINT, signal.SIGTERM):
                    asyncio.get_running_loop().add_signal_handler(sig, done.set)
                print("Gardez cette fenêtre ouverte. Rechargez VLC Test dans Chrome après chaque lancement. Ctrl+C pour arrêter.", flush=True)
                await done.wait()
        finally:
            await receiver.stop()
            await runner.cleanup()


if __name__ == '__main__':
    if '--demo' in sys.argv:
        with tempfile.TemporaryDirectory() as folder:
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=24',
                            '-t', '18', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-f', 'hls',
                            '-hls_time', '2', '-hls_list_size', '0', 'playlist.m3u8'], cwd=folder, check=True)
            asyncio.run(main(folder))
    else:
        asyncio.run(main())
