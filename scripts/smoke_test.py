"""Exercise a running Dongchen backend using only the Python standard library."""
import argparse
import json
import re
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def check_settings(settings):
    for prefix in ('minimax_api_key', 'minimax_group_id'):
        configured = settings.get(prefix + '_configured')
        hint = settings.get(prefix + '_hint')
        require(type(configured) is bool and isinstance(hint, str), 'missing key metadata')
        require(bool(hint) == configured, 'inconsistent key metadata')

    def inspect(value):
        if isinstance(value, dict):
            for name, field in value.items():
                key = name.lower()
                if re.search(r'(api_?key|group_id|secret|token|password)(?:_hint|_masked)?$', key):
                    require(isinstance(field, str) and (not field or re.fullmatch(
                        r'(?:.{4}\*{4}.{4}|\*{4})', field)), 'unmasked credential field')
                inspect(field)
        elif isinstance(value, list):
            for field in value:
                inspect(field)
        elif isinstance(value, str):
            require(not re.search(r'\bsk-[a-zA-Z0-9_-]{12,}', value), 'possible plaintext key')
    inspect(settings)


class Smoke:
    def __init__(self, base):
        self.base = base.rstrip('/') + '/api/'
        self.failures = 0

    def call(self, path, body=None, *, method=None, validate=None, allow_not_ok=False):
        method = method or ('POST' if body is not None else 'GET')
        label = f'{method} /api/{path}'
        try:
            data = None if body is None else json.dumps(body).encode()
            req = Request(self.base + path, data, {'Content-Type': 'application/json'}, method=method)
            with urlopen(req, timeout=30) as response:
                if method == 'DELETE':
                    require(response.status == 204, 'expected 204')
                    result = None
                else:
                    result = json.load(response)
                    if path.startswith('memories?'):
                        require(isinstance(result, list), 'expected array')
                    else:
                        require(isinstance(result, dict) and result, 'expected nonempty object')
                        if not allow_not_ok:
                            require(result.get('ok') is not False, 'backend reported ok=false')
                    if validate:
                        validate(result)
        except Exception as exc:  # noqa: BLE001 - isolate smoke test failures without printing secrets
            # Never include response bodies or exception arguments containing settings.
            reason = type(exc).__name__
            if isinstance(exc, HTTPError):
                reason = f'HTTP {exc.code}'
            elif isinstance(exc, AssertionError):
                reason = str(exc)
            print(f'FAIL    {label:<50} {reason}')
            self.failures += 1
            return None
        print(f'PASS    {label}')
        return result

    def record(self, path, body, query, rows):
        created = self.call(path, body, validate=lambda obj: require(
            type(obj.get('id')) is int and obj['id'] > 0, 'missing record ID'))
        if not created:
            return
        record_id = created['id']
        try:
            self.call(query, validate=lambda obj: require(
                any(row['id'] == record_id for row in rows(obj)), 'created record absent'))
        finally:
            self.call(f'{path}/{record_id}', method='DELETE')

    def run(self):
        print('RESULT  REQUEST')
        for path in ('system/health', 'briefing/today', 'voice/status', 'voice/dispatcher'):
            self.call(path)
        job = self.call('voice/dispatch', {'lines': ['东辰语音测试。'], 'interrupt': False,
                        'allow_cache': False, 'source': 'smoke'},
                        validate=lambda obj: require(bool(obj.get('job_id')), 'missing job ID'))
        if job:
            self.call('voice/cancel', {'job_id': job['job_id']}, validate=lambda obj: require(
                type(obj.get('cancelled_count')) is int, 'missing cancellation count'))
        self.call(
            'voice/test',
            {},
            allow_not_ok=True,
            validate=lambda obj: require(
                isinstance(obj.get('ok'), bool)
                and isinstance(obj.get('latency_ms'), int)
                and bool(obj.get('voice_id'))
                and (obj['ok'] or obj.get('degraded') is True),
                'unexpected voice test response',
            ),
        )
        self.call('settings', validate=check_settings)
        self.call('cost/summary')
        marker = 'smoke-' + uuid4().hex
        self.record('memories', {'content': marker}, 'memories?q=' + marker, lambda obj: obj)
        self.record('modules/health/checkin', {'kind': 'sleep', 'value': 7},
                    'modules/health/summary', lambda obj: obj['today']['sleep'])
        return int(self.failures > 0)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url', default='http://127.0.0.1:18765')
    raise SystemExit(Smoke(parser.parse_args().base_url).run())
