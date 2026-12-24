import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from html.parser import HTMLParser
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4


base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8080').rstrip('/')


class Client:
    def __init__(self):
        self.cookies = CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.cookies))

    def request(self, path, method='GET', data=None, status=200, headers=None):
        payload = None if data is None else json.dumps(data).encode()
        request_headers = {'Content-Type': 'application/json'} if payload else {}
        request_headers.update(headers or {})
        req = Request(base + path, data=payload, method=method, headers=request_headers)
        try:
            response = self.opener.open(req, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            body = response.read()
            expected = status if isinstance(status, tuple) else (status,)
            assert response.code in expected, (method, path, response.code, body)
            return response.headers, body

    def api(self, *args, **kwargs):
        return json.loads(self.request(*args, **kwargs)[1])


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


guest, first, second = Client(), Client(), Client()
assets = Assets()
assets.feed(guest.request('/')[1].decode())
for key, types in [('js', {'text/javascript', 'application/javascript'}), ('css', {'text/css'})]:
    path = assets.files[key]
    assert path.startswith('/assets/'), path
    headers, body = guest.request(path)
    assert headers.get_content_type() in types and body, (path, headers.get_content_type())

assert guest.api('/health')['status'] == 'ok'
ledger = '/api/ui/transactions'
balance = '/api/ui/balance'
period = 'date_from=2020-01-02&date_to=2020-01-02'
summary = '/api/ui/summary?' + period
transactions = '/api/transactions'
register = '/api/auth/register'
login = '/api/auth/login'
logout = '/api/auth/logout'
me = '/api/auth/me'
tokens = '/api/auth/tokens'
wallets = '/api/wallets'
transfers = '/api/transfers'
for path in (ledger, balance, summary, transactions, wallets, transfers, '/api/profiles', '/api/categories', '/api/currencies', me):
    guest.request(path, status=401)
guest.request(ledger, 'POST', {}, status=401)
guest.request(transactions + '/1', 'DELETE', status=401)

credentials = {'name': 'Анна', 'email': f'Anna-{uuid4().hex}@example.test', 'password': 'test password for ann'}
guest.request(register, 'POST', {**credentials, 'password': 'weak'}, status=400)
headers, body = first.request(register, 'POST', credentials, status=201)
user = json.loads(body)
assert user == {'id': user['id'], 'name': 'Анна', 'email': credentials['email'].lower()}
cookie = headers['Set-Cookie']
assert 'HttpOnly' in cookie and 'SameSite=Lax' in cookie and 'Path=/api' in cookie
assert headers['Cache-Control'] == 'no-store'
assert first.api(me) == user
guest.request(register, 'POST', {**credentials, 'email': credentials['email'].upper()}, status=409)

assert first.api('/api/auth/onboarding') == {'pending': True}
assert second.request('/api/auth/onboarding', status=401)
first.request('/api/auth/onboarding', 'POST', {'wallets': [
    {'name': 'Основной', 'balance_minor': 100},
    {'name': 'Карта', 'balance_minor': 200},
    {'name': 'Карта', 'balance_minor': 300},
]}, status=400)
assert first.api('/api/auth/onboarding') == {'pending': True}
assert first.api('/api/ui/balance')['balance_minor'] == 0
assert first.api('/api/auth/onboarding', 'POST', {'wallets': []}) == {'pending': False}
assert first.api('/api/auth/onboarding', 'POST', {'wallets': [
    {'name': 'Основной', 'balance_minor': 100},
]}) == {'pending': False}
assert first.api('/api/ui/balance')['balance_minor'] == 0

wrong_password = guest.api(login, 'POST', {**credentials, 'password': 'wrong password'}, status=401)
unknown_email = guest.api(login, 'POST', {**credentials, 'email': 'unknown@example.test'}, status=401)
assert wrong_password == unknown_email
other_user = second.api(register, 'POST', {
    'name': 'Борис', 'email': f'boris-{uuid4().hex}@example.test', 'password': 'test password for boris',
}, status=201)
assert [profile['id'] for profile in first.api('/api/profiles')] == [user['id']]
first.request(f'/api/profiles/{other_user["id"]}', status=404)
second.request(ledger, headers={'X-Expense-Profile': str(user['id'])}, status=401)

categories = first.api('/api/categories')
groceries = next(item for item in categories if item['code'] == 'groceries')
payload = {'date': '2020-01-02', 'type': 'expense', 'category': 'groceries', 'amount_minor': 123}
first.request(ledger, 'POST', payload, status=403, headers={
    'Origin': 'https://example.test', 'Sec-Fetch-Site': 'cross-site',
})
zero = {'income_minor': 0, 'expense_minor': 0, 'balance_minor': 0}
assert first.api(balance) == zero
item = first.api(ledger, 'POST', payload, status=201)
item_id = item['id']
assert isinstance(item_id, str) and item_id.isdecimal()
assert first.api(f'{ledger}?{period}&category=groceries&sort=asc') == {'items': [item], 'count': 1}
assert first.api(f'{ledger}?{period}&category=salary,groceries')['items'] == [item]
assert first.api(f'{ledger}?{period}&category=salary,transport')['items'] == []
assert first.api(f'{ledger}?date_from=2020-01-03')['items'] == []
assert first.api(summary)['count'] == 1 and second.api(summary)['count'] == 0
assert first.api(summary)['items'] == [{'type': 'expense', 'category': 'groceries', 'amount_minor': 123}]
assert first.api(balance) == {'income_minor': 0, 'expense_minor': 123, 'balance_minor': -123}

edit_category = f'{ledger}/{item_id}/category'
second.request(edit_category, 'PATCH', {'category': 'transport'}, status=404)
first.request(edit_category, 'PATCH', {'category': 'salary'}, status=400)
first.request(edit_category, 'PATCH', {'category': 'missing'}, status=400)
first.request(edit_category, 'PATCH', {'category': 'transport'}, status=204)
changed = {**item, 'category': 'transport'}
assert first.api(ledger)['items'] == [changed]
assert first.api(summary)['items'] == [{'type': 'expense', 'category': 'transport', 'amount_minor': 123}]
assert first.api(balance) == {'income_minor': 0, 'expense_minor': 123, 'balance_minor': -123}
first.request(edit_category, 'PATCH', {'category': 'groceries'}, status=204)
assert first.api(ledger)['items'] == [item]

assert second.api(ledger)['items'] == [] and second.api(transactions) == []
assert second.api(balance) == zero and second.api(summary)['items'] == []
for route in (ledger, transactions):
    second.request(f'{route}/{item_id}', 'DELETE', status=404)
second.request(f'{transactions}/{item_id}', status=404)

raw = second.api(transactions, 'POST', {
    'profile_id': user['id'], 'category_id': groceries['id'], 'currency': 'RUB',
    'type': 'expense', 'amount_minor': 50, 'occurred_on': payload['date'],
}, status=201)
assert raw['profile_id'] == other_user['id']
assert [row['id'] for row in second.api(transactions)] == [raw['id']]
assert first.api(ledger)['items'] == [item]

first.request(tokens, 'POST', {'name': 'Invalid scope', 'scope': 'admin'}, status=400)
first.request(tokens, 'POST', {'name': '  ', 'scope': 'read'}, status=400)
read_token = first.api(tokens, 'POST', {'name': 'Read integration'}, status=201)
write_token = first.api(tokens, 'POST', {'name': 'Write integration', 'scope': 'read_write'}, status=201)
assert read_token['scope'] == 'read'
assert write_token['scope'] == 'read_write'
assert read_token['token'].startswith('em_') and read_token['token'] != write_token['token']
listed_tokens = first.api(tokens)
assert len(listed_tokens) == 2
for listed, created_token in zip(listed_tokens, (write_token, read_token)):
    assert set(listed) == {'id', 'name', 'scope', 'created_at', 'expires_at'}
    assert all(listed[field] == created_token[field] for field in ('id', 'name', 'scope'))
    created_at = datetime.fromisoformat(listed['created_at'].replace('Z', '+00:00'))
    expires_at = datetime.fromisoformat(listed['expires_at'].replace('Z', '+00:00'))
    assert timedelta(days=29, hours=23) < expires_at - created_at <= timedelta(days=30)
assert second.api(tokens) == []
second.request(f'{tokens}/{read_token["id"]}', 'DELETE', status=404)

read_headers = {'Authorization': 'Bearer ' + read_token['token']}
write_headers = {'Authorization': 'Bearer ' + write_token['token']}
assert guest.api(ledger, headers=read_headers)['items'] == [item]
assert guest.api(balance, headers=read_headers)['balance_minor'] == -123
guest.request(tokens, headers=write_headers, status=401)
guest.request(tokens, 'POST', {'name': 'Nested token'}, headers=write_headers, status=401)
guest.request(ledger, 'POST', payload, headers=read_headers, status=403)
guest.request(edit_category, 'PATCH', {'category': 'transport'}, headers=read_headers, status=403)
guest.request(edit_category, 'PATCH', {'category': 'transport'}, headers=write_headers, status=204)
guest.request(edit_category, 'PATCH', {'category': 'groceries'}, headers=write_headers, status=204)
first.request(f'{ledger}/{item_id}', 'DELETE', headers=read_headers, status=403)
first.request(ledger, headers={'Authorization': 'Bearer invalid'}, status=401)
guest.request(f'{transactions}/{raw["id"]}', headers=write_headers, status=404)
guest.request(f'{transactions}/{raw["id"]}', 'DELETE', headers=write_headers, status=404)

token_item = guest.api(ledger, 'POST', payload, headers=write_headers, status=201)
assert guest.api(f'{transactions}/{token_item["id"]}', headers=read_headers)['profile_id'] == user['id']
guest.request(f'{ledger}/{token_item["id"]}', 'DELETE', headers=write_headers, status=204)
[main_wallet] = first.api(wallets)
[other_wallet] = second.api(wallets)
assert main_wallet == {'id': item['wallet_id'], 'name': 'Основной', 'balance_minor': -123, 'is_default': True}
assert other_wallet['id'] == raw['wallet_id'] and other_wallet['balance_minor'] == -50
assert guest.api(wallets, headers=read_headers) == [main_wallet]
guest.request(wallets, 'POST', {'name': 'Наличные'}, headers=read_headers, status=403)
cash = guest.api(wallets, 'POST', {'name': ' Наличные '}, headers=write_headers, status=201)
assert cash['name'] == 'Наличные' and cash['balance_minor'] == 0 and not cash['is_default']
first.request(wallets, 'POST', {'name': 'Наличные'}, status=409)
first.request(ledger, 'POST', {**payload, 'wallet_id': other_wallet['id']}, status=400)
first.request(transactions, 'POST', {
    'wallet_id': other_wallet['id'], 'category_id': groceries['id'], 'currency': 'RUB',
    'type': 'expense', 'amount_minor': 50, 'occurred_on': payload['date'],
}, status=400)
assert first.api(f'{ledger}?wallet_id={other_wallet["id"]}')['items'] == []
first.request(f'{ledger}?wallet_id=0', status=400)
cash_item = first.api(ledger, 'POST', {**payload, 'wallet_id': cash['id']}, status=201)
assert first.api(f'{ledger}?wallet_id={cash["id"]}')['items'] == [cash_item]
first.request(f'{ledger}/{cash_item["id"]}', 'DELETE', status=204)

transfer = {
    'from_wallet_id': main_wallet['id'], 'to_wallet_id': cash['id'],
    'amount_minor': 200, 'date': payload['date'], 'idempotency_key': 'transfer-smoke',
}
guest.request(transfers, 'POST', transfer, headers=read_headers, status=403)
first.request(transfers, 'POST', {**transfer, 'to_wallet_id': main_wallet['id']}, status=400)
first.request(transfers, 'POST', {**transfer, 'to_wallet_id': other_wallet['id']}, status=400)
first.request(transfers, 'POST', {**transfer, 'amount_minor': 0}, status=400)
assert first.api(transfers) == []
def submit_transfer():
    return Client().api(transfers, 'POST', transfer, status=(200, 201), headers=write_headers)


with ThreadPoolExecutor(max_workers=2) as pool:
    created, retried = pool.submit(submit_transfer), pool.submit(submit_transfer)
    created, retried = created.result(), retried.result()
assert created == retried
first.request(transfers, 'POST', {**transfer, 'amount_minor': 201}, status=409)
assert guest.api(transfers, headers=read_headers) == [created]
assert second.api(transfers) == []
assert first.api(wallets) == [{**main_wallet, 'balance_minor': -323}, {**cash, 'balance_minor': 200}]
assert second.api(wallets) == [other_wallet]
assert first.api(balance) == {'income_minor': 0, 'expense_minor': 123, 'balance_minor': -123}
assert first.api(summary)['items'] == [{'type': 'expense', 'category': 'groceries', 'amount_minor': 123}]

first.request(f'{tokens}/{write_token["id"]}', 'DELETE', status=204)
guest.request(ledger, headers=write_headers, status=401)

# Onboarding creates all opening balances together and a retry cannot duplicate them.
new_user = Client()
new_user.api(register, 'POST', {
    'name': 'Новый', 'email': f'opening-{uuid4().hex}@example.test', 'password': 'test password for opening',
}, status=201)
opening = {'wallets': [
    {'name': 'Основной', 'balance_minor': 12345},
    {'name': 'Карта', 'balance_minor': -2000},
]}
assert new_user.api('/api/auth/onboarding', 'POST', opening) == {'pending': False}
assert new_user.api('/api/auth/onboarding', 'POST', opening) == {'pending': False}
assert [(item['name'], item['balance_minor']) for item in new_user.api(wallets)] == [
    ('Основной', 12345), ('Карта', -2000),
]
assert new_user.api(balance)['balance_minor'] == 10345

# Retrying a top-up with the same key must not create a second operation.
topup = {'date': '2020-01-02', 'type': 'income', 'category': 'uncategorized_income',
         'amount_minor': 100, 'idempotency_key': 'top-up-smoke'}
topup_result = new_user.api(ledger, 'POST', topup, status=201)
assert new_user.api(ledger, 'POST', topup) == topup_result
new_user.request(ledger, 'POST', {**topup, 'amount_minor': 101}, status=409)
assert new_user.api(balance)['balance_minor'] == 10445

# Overdraft settings apply to each currency and remain safe under concurrent requests.
guarded = Client()
guarded.api(register, 'POST', {
    'name': 'Овердрафт', 'email': f'guarded-{uuid4().hex}@example.test', 'password': 'test password for guarded',
}, status=201)
assert guarded.api('/api/settings') == {'prevent_overdraft': False}
guarded.api('/api/settings', 'PATCH', {'prevent_overdraft': True})
guarded.request(ledger, 'POST', payload, status=409)
guarded.request(transactions, 'POST', {
    'category_id': groceries['id'], 'currency': 'RUB', 'type': 'expense',
    'amount_minor': 1, 'occurred_on': payload['date'],
}, status=409)
guarded_income = guarded.api(ledger, 'POST', {
    'date': payload['date'], 'type': 'income', 'category': 'salary', 'amount_minor': 1000,
}, status=201)
guarded_cash = guarded.api(wallets, 'POST', {'name': 'Карта'}, status=201)
guarded_main = guarded.api(wallets)[0]
guarded.request(transfers, 'POST', {
    'from_wallet_id': guarded_main['id'], 'to_wallet_id': guarded_cash['id'],
    'amount_minor': 1001, 'date': payload['date'],
}, status=409)
guarded_transfer = guarded.api(transfers, 'POST', {
    'from_wallet_id': guarded_main['id'], 'to_wallet_id': guarded_cash['id'],
    'amount_minor': 400, 'date': payload['date'], 'idempotency_key': 'guarded',
}, status=201)
assert guarded.api(transfers, 'POST', {
    'from_wallet_id': guarded_main['id'], 'to_wallet_id': guarded_cash['id'],
    'amount_minor': 400, 'date': payload['date'], 'idempotency_key': 'guarded',
}) == guarded_transfer
guarded.request(f'{ledger}/{guarded_income["id"]}', 'DELETE', status=409)
guarded.request(f'{transactions}/{guarded_income["id"]}', 'DELETE', status=409)
csv_body = ('Дата;Тип;Категория;Счёт;Сумма, ₽\n'
            '2020-01-02;Доход;Зарплата;Основной;1.00\n'
            '2020-01-02;Расход;Продукты;Основной;100.00\n').encode()
csv_request = Request(base + '/api/ui/transactions/import', data=csv_body, method='POST',
                      headers={'Content-Type': 'text/csv'})
try:
    guarded.opener.open(csv_request, timeout=10)
    raise AssertionError('CSV import should reject an overdraft')
except HTTPError as error:
    assert error.code == 409 and json.loads(error.read())['error'] == 'insufficient_funds'
assert guarded.api(wallets)[0]['balance_minor'] == 600
guarded_token = guarded.api(tokens, 'POST', {'name': 'write', 'scope': 'read_write'}, status=201)
guarded_headers = {'Authorization': 'Bearer ' + guarded_token['token']}

def concurrent_expense():
    return Client().request(ledger, 'POST', {**payload, 'amount_minor': 400}, status=(201, 409), headers=guarded_headers)[1]

with ThreadPoolExecutor(max_workers=2) as pool:
    responses = list(pool.map(lambda _: concurrent_expense(), range(2)))
assert sum(json.loads(result).get('error') == 'insufficient_funds' for result in responses) == 1
assert guarded.api(wallets)[0]['balance_minor'] == 200
guarded.api('/api/settings', 'PATCH', {'prevent_overdraft': False})
guarded.api(ledger, 'POST', {**payload, 'amount_minor': 500}, status=201)
guarded.request('/api/settings', 'PATCH', {'prevent_overdraft': True}, status=409)
assert guarded.api('/api/settings') == {'prevent_overdraft': False}

first.request(logout, 'POST', status=204)
first.request(me, status=401)
assert guest.api(ledger, headers=read_headers)['items'] == [item]
guest.request(me, headers={'Cookie': cookie.split(';', 1)[0]}, status=401)
assert first.api(login, 'POST', credentials) == user
first.request(f'{tokens}/{read_token["id"]}', 'DELETE', status=204)
guest.request(ledger, headers=read_headers, status=401)
assert first.api(ledger)['items'] == [item]
first.request(f'{ledger}/{item_id}', 'DELETE', status=204)
assert first.api(balance) == zero and first.api(summary)['items'] == []
print('OK: assets, registration, login, logout, session revocation, API token scopes and revocation, access control, ledger, wallets, and transfers')
