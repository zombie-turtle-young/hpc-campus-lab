"""Exercise the real inference adapter with a private Unix socket and no model."""
import json
from pathlib import Path
import runpy
import socket
import tempfile
import threading
import unittest
from unittest.mock import patch


AI = Path(__file__).resolve().parents[1] / '科研集群学习站/实验环境/setup/ai'
ADAPTER = runpy.run_path(str(AI / 'meter.py'))['ollama']


class InferenceDeadline(unittest.TestCase):
    def exchange(self, streaming=False, stall=False):
        messages = []
        observed = []
        with tempfile.TemporaryDirectory() as folder, socket.socket(socket.AF_UNIX) as server:
            addr = str(Path(folder) / 'stub')
            server.bind(addr)
            server.listen(1)
            server.settimeout(4)
            finished = threading.Event()

            def reply():
                with server.accept()[0] as client:
                    client.settimeout(4)
                    request = client.makefile('rb')
                    observed.append(request.readline().split()[:2])
                    content_length = 0
                    for line in iter(request.readline, b'\r\n'):
                        if not line:
                            return
                        if line.lower().startswith(b'content-length:'):
                            content_length = int(line.split(b':')[1])
                    observed.append(json.loads(request.read(content_length))['stream'])
                    client.sendall(b'HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n')
                    if stall:
                        # Each individual read can succeed even though the whole
                        # request is late. The upstream deadline must end the stream.
                        while not finished.wait(0.03):
                            try:
                                client.sendall(b'{"message":{"content":"a"},"done":false}\n')
                            except OSError:
                                return
                        return
                    client.sendall(b'{"message":{"content":"ok"},"done":true}\n')
                    request.close()

            thread = threading.Thread(target=reply, daemon=True)
            thread.start()
            with patch.dict(ADAPTER.__globals__, BACKEND=addr, UPSTREAM_SECONDS=0.4 if stall else 3):
                try:
                    answer = ADAPTER({'messages': []}, messages.append if streaming else None)
                finally:
                    finished.set()
                    thread.join(5)
            self.assertFalse(thread.is_alive())
            self.assertEqual(observed, [[b'POST', b'/api/chat'], streaming])
            self.assertEqual(answer[0], 'ok')
            self.assertTrue(answer[1]['done'])
            self.assertEqual(messages, ['ok'] if streaming else [])

    def test_private_backend_streaming_and_non_streaming(self):
        for stream in (False, True):
            with self.subTest(stream=stream):
                self.exchange(streaming=stream)

    def test_deadline_on_continuous_incomplete_stream(self):
        with self.assertRaisesRegex(OSError, 'incomplete response'):
            self.exchange(streaming=True, stall=True)

    def test_budget_leaves_time_to_finish_accounting_before_webui_or_slurm(self):
        self.assertGreaterEqual(ADAPTER.__globals__['UPSTREAM_SECONDS'], 180)
        self.assertLess(ADAPTER.__globals__['UPSTREAM_SECONDS'], 280)
        timeout = int(json.loads((AI / 'web.json').read_text())['AIOHTTP_CLIENT_TIMEOUT'])
        self.assertTrue(280 <= timeout < 300)
