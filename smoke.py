import json
import sys
from html.parser import HTMLParser
from urllib.request import Request, urlopen


base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8080').rstrip('/')


def request(path, method='GET', data=None):
    payload = None if data is None else json.dumps(data).encode()
    req = Request(base + path, data=payload, method=method,
                  headers={'Content-Type': 'application/json'} if payload else {})
    with urlopen(req, timeout=10) as response:
        return response.status, response.headers.get_content_type(), response.read()


def api(path, method='GET', data=None):
    return json.loads(request(path, method, data)[2])


class Assets(HTMLParser):
    def __init__(self):
        super().__init__()
        self.files = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script' and attrs.get('type') == 'module':
            self.files['js'] = attrs.get('src', '')
        if tag == 'link' and attrs.get('rel') == 'stylesheet':
            self.files['css'] = attrs.get('href', '')


assets = Assets()
assets.feed(request('/')[2].decode())
for key, types in [('js', {'text/javascript', 'application/javascript'}), ('css', {'text/css'})]:
    path = assets.files[key]
    assert path.startswith('/assets/'), path
    _, mime, body = request(path)
    assert mime in types and body, (path, mime)
assert api('/health')['status'] == 'ok'
assert any(item['code'] == 'groceries' for item in api('/api/categories'))
ledger = '/api/ui/transactions'
balance = '/api/ui/balance'
period = 'date_from=2020-01-02&date_to=2020-01-02'
summary = '/api/ui/summary?' + period


def groceries_total():
    return sum(row['amount_minor'] for row in api(summary)['items']
               if row['type'] == 'expense' and row['category'] == 'groceries')


before = api(balance)
previous_total = groceries_total()
payload = {'date': '2020-01-02', 'type': 'expense', 'category': 'groceries', 'amount_minor': 123}
item = api(ledger, 'POST', payload)
item_id = item['id']
try:
    assert isinstance(item_id, str) and item_id.isdecimal()
    rows = api(f'{ledger}?{period}&category=groceries&sort=asc')
    assert (rows['count'] == len(rows['items']) and item in rows['items'])
    other = api(f'{ledger}?date_from=2020-01-03')['items']
    assert not any(row['id'] == item_id for row in other)
    assert groceries_total() == previous_total + 123
    after = api(balance)
    assert after['balance_minor'] == before['balance_minor'] - 123
    assert after['expense_minor'] == before['expense_minor'] + 123
finally:
    assert request(f'{ledger}/{item_id}', 'DELETE')[0] == 204
assert api(balance) == before and groceries_total() == previous_total
print('OK: HTML, JS, CSS, health, categories, create/list/filter, summary, balance, delete')
