import base64
import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connections
from django.test import TransactionTestCase, override_settings, skipUnlessDBFeature
from django.utils import timezone
from jsonschema import Draft202012Validator
from PIL import Image
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient, APITestCase

from .models import Account, Food, Invite, Meal, Pair, PairMember, RecognitionUsage, Session, Weight
from .pairing import AlreadyPaired, accept_invite, create_invite
from .recognition import SCHEMA
from .upstream import UpstreamTimeout


ROOT = '/api/v1'
FOOD = {
    'name': '熟米饭', 'grams': 150, 'kcal': 174, 'protein': 4, 'fat': 0.5, 'carbs': 39,
    'confidence': 'medium', 'assumptions': '按一小碗熟米饭估算。',
}


def upstream_result(foods, finish='stop'):
    return {'choices': [{'finish_reason': finish, 'message': {'content': json.dumps({'foods': foods})}}]}


def sample_photo():
    with io.BytesIO() as image:
        exif = Image.Exif()
        exif[270] = 'PRIVATE_METADATA'
        Image.new('RGB', (128, 64), (75, 60, 40)).save(image, 'JPEG', exif=exif)
        return SimpleUploadedFile('original.jpg', image.getvalue(), content_type='image/jpeg')


@override_settings(DEV_LOGIN=True, SECURE_SSL_REDIRECT=False)
class MealMateTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.alice = self.sign_in('demo-a')
        self.bob = self.sign_in('demo-b')
        self.day = timezone.localdate()

    def sign_in(self, code):
        browser = APIClient()
        response = browser.post(f'{ROOT}/auth/login/', {'code': code}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        if code in {'demo-a', 'demo-b'}:
            self.assertFalse(response.data['needs_nickname'])
        browser.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['token']}")
        return browser

    def meal_values(self, **values):
        return {
            'client_id': str(uuid4()), 'day': self.day.isoformat(), 'slot': 'lunch',
            'description': '午餐文字', 'source': 'text', 'foods': [FOOD], **values,
        }

    def add_meal(self, browser, **values):
        result = browser.post(f'{ROOT}/meals/', self.meal_values(**values), format='json')
        self.assertEqual(result.status_code, 201, result.data)
        return result.data['id']

    def invite(self):
        response = self.alice.post(f'{ROOT}/pair/invite/')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data['code']

    def bind(self):
        code = self.invite()
        response = self.bob.post(f'{ROOT}/pair/', {'code': code}, format='json')
        self.assertEqual(response.status_code, 204, response.data)
        return code

    def test_login_credentials_belong_to_server_and_expire(self):
        anonymous = self.client.get(f'{ROOT}/day/')
        self.assertEqual(anonymous.status_code, 401)
        self.assertEqual(anonymous.headers['Cache-Control'], 'no-store')
        self.assertEqual(self.alice.get(f'{ROOT}/me/').data['name'], '小谷')
        Session.objects.filter(account__name='小谷').update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.alice.get(f'{ROOT}/me/').status_code, 401)

    @override_settings(DEV_LOGIN=False, WECHAT_APP_ID='fake-app', WECHAT_APP_SECRET='fake-secret')
    @patch('meals.identity.read_json', return_value={'openid': 'from-wechat', 'session_key': 'never-stored'})
    def test_wechat_login_uses_token_exchange(self, read_response):
        client = APIClient()
        first = client.post(f'{ROOT}/auth/login/', {'code': 'wechat-code'}, format='json')
        self.assertEqual(first.status_code, 200)
        self.assertTrue(first.data['needs_nickname'])
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {first.data['token']}")
        self.assertIn('js_code=wechat-code', read_response.call_args.args[0].full_url)
        self.assertEqual(client.get(f'{ROOT}/me/').data, {'name': '饭搭子', 'partner': None})
        self.assertEqual(client.put(f'{ROOT}/me/', {'name': '枭枭'}, format='json').data['name'], '枭枭')
        again = self.client.post(f'{ROOT}/auth/login/', {'code': 'wechat-code'}, format='json')
        self.assertEqual(again.status_code, 200)
        self.assertFalse(again.data['needs_nickname'])
        self.assertEqual(client.get(f'{ROOT}/me/').data['name'], '枭枭')
        self.assertTrue(Account.objects.filter(openid='from-wechat').exists())
        self.assertFalse(Account.objects.filter(openid='never-stored').exists())
        self.assertEqual(client.post(f'{ROOT}/auth/logout/').status_code, 204)
        self.assertEqual(client.get(f'{ROOT}/me/').status_code, 401)

    def test_invite_single_use_expiry_and_unlink(self):
        expired = self.invite()
        Invite.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.bob.post(f'{ROOT}/pair/', {'code': expired}, format='json').status_code, 400)
        code = self.invite()
        self.assertEqual(self.alice.post(f'{ROOT}/pair/', {'code': code}, format='json').status_code, 400)
        self.assertEqual(self.bob.post(f'{ROOT}/pair/', {'code': code.lower()}, format='json').status_code, 204)
        self.assertEqual(self.alice.post(f'{ROOT}/pair/invite/').status_code, 409)
        self.assertEqual(self.bob.delete(f'{ROOT}/pair/').status_code, 204)
        self.assertEqual(self.bob.post(f'{ROOT}/pair/', {'code': code}, format='json').status_code, 400)
        self.assertFalse(Pair.objects.exists())

    def test_sharing_limits_and_immediate_revocation(self):
        private = self.add_meal(self.alice)
        yesterday = self.day - timedelta(days=1)
        history = self.add_meal(self.alice, day=yesterday.isoformat())
        self.assertEqual(self.bob.get(f'{ROOT}/day/?scope=partner').data['people'], [])
        self.bind()
        shared = self.add_meal(self.alice)
        self.add_meal(self.bob)
        response = self.bob.get(f'{ROOT}/day/', {'scope': 'both', 'user_id': 9999})
        self.assertEqual([person['role'] for person in response.data['people']], ['self', 'partner'])
        partner = response.data['people'][1]
        self.assertEqual(partner['name'], '小谷')
        self.assertEqual([record['id'] for record in partner['records']], [private, shared])
        self.assertEqual(partner['totals']['kcal'], 348)
        earlier = self.bob.get(f'{ROOT}/day/', {'scope': 'partner', 'day': yesterday}).data['people'][0]['records']
        self.assertEqual([record['id'] for record in earlier], [history])
        partner_trend = self.bob.get(f'{ROOT}/trends/?days=7&scope=partner').data['people'][0]['points']
        self.assertEqual(partner_trend[-2]['records'], 1)
        self.assertEqual(partner_trend[-1]['records'], 2)
        self.assertEqual(self.bob.get(f'{ROOT}/meals/{private}/').status_code, 404)
        self.assertEqual(self.bob.put(f'{ROOT}/meals/{shared}/', self.meal_values(), format='json').status_code, 404)
        self.assertEqual(self.bob.delete(f'{ROOT}/meals/{shared}/').status_code, 404)
        self.alice.delete(f'{ROOT}/pair/')
        self.assertEqual(self.bob.get(f'{ROOT}/day/?scope=partner').data['people'], [])
        self.assertEqual(self.bob.get(f'{ROOT}/trends/?scope=partner').data['people'], [])
        self.assertTrue(Meal.objects.filter(pk=shared).exists())

    def test_save_is_idempotent_and_edits_recalculate_totals(self):
        values = self.meal_values()
        first = self.alice.post(f'{ROOT}/meals/', values, format='json')
        again = self.alice.post(f'{ROOT}/meals/', values, format='json')
        self.assertEqual((first.status_code, again.status_code), (201, 200))
        self.assertEqual(first.data['id'], again.data['id'])
        self.assertEqual(Food.objects.count(), 1)
        endpoint = f"{ROOT}/meals/{first.data['id']}/"
        values['foods'] = [{**FOOD, 'name': '米饭半碗', 'grams': 75, 'kcal': 87}]
        self.assertEqual(self.alice.put(endpoint, values, format='json').status_code, 200)
        self.assertEqual(self.alice.get(f'{ROOT}/day/').data['people'][0]['totals']['kcal'], 87)
        self.assertEqual(Food.objects.count(), 1)
        self.assertEqual(self.alice.delete(endpoint).status_code, 204)
        self.assertEqual(Food.objects.count(), 0)

    def test_personal_trends_goals_weights_and_export(self):
        self.bind()
        self.add_meal(self.alice)
        nutrients = {key: FOOD[key] for key in ('kcal', 'protein', 'fat', 'carbs')}
        self.assertEqual(self.alice.put(f'{ROOT}/me/goals/', nutrients, format='json').status_code, 200)
        response = self.alice.put(f'{ROOT}/me/goals/', {'kcal': 1800, 'weight_kg': 62.5}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.json()['goal']['protein'], nutrients['protein'])
        self.assertEqual(self.alice.get(f'{ROOT}/me/goals/').json()['goal']['weight_kg'], 62.5)
        self.assertIsNone(self.bob.get(f'{ROOT}/me/goals/').json()['goal'])
        response = self.bob.put(f'{ROOT}/me/goals/', {'kcal': 0, 'weight_kg': 65}, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.json()['goal']['protein'], 0)
        self.assertEqual(self.alice.put(f'{ROOT}/me/goals/', {'kcal': 1800, 'weight_kg': 0}, format='json').status_code, 400)
        for kg in (68, 67.8):
            result = self.alice.put(f'{ROOT}/weight/', {'day': str(self.day), 'kg': kg}, format='json')
            self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(Weight.objects.count(), 1)
        old_day = str(self.day - timedelta(days=31))
        self.assertEqual(self.alice.put(f'{ROOT}/weight/', {'day': old_day, 'kg': 70}, format='json').status_code, 200)
        self.assertEqual(len(self.alice.get(f'{ROOT}/trends/?days=30').json()['weights']), 1)
        yesterday = str(self.day - timedelta(days=1))
        self.assertEqual(self.alice.put(f'{ROOT}/weight/', {'day': yesterday, 'kg': 69}, format='json').status_code, 200)
        self.assertEqual(self.bob.get(f'{ROOT}/day/?scope=partner').json()['people'][0]['goal'], {'kcal': 1800})
        other = self.bob.get(f'{ROOT}/trends/?scope=partner&days=30').json()
        self.assertEqual(len(other['people'][0]['points']), 30)
        self.assertEqual(other['people'][0]['points'][-1]['records'], 1)
        self.assertEqual(other['weights'], [])
        self.assertIsNone(other['kcal_goal'])
        self.assertEqual(other['people'][0]['kcal_goal'], 1800)
        self.assertEqual(other['people'][0]['weight_goal'], 62.5)
        self.assertEqual(other['people'][0]['weights'], [
            {'day': yesterday, 'kg': 69},
            {'day': str(self.day), 'kg': 67.8},
        ])
        own = self.alice.get(f'{ROOT}/trends/?days=7').json()
        self.assertEqual(own['kcal_goal'], 1800)
        self.assertIsNone(self.bob.get(f'{ROOT}/trends/?scope=both').json()['kcal_goal'])
        self.assertEqual(own['weights'][-1]['kg'], 67.8)
        self.assertEqual(len(own['people'][0]['points']), 7)
        self.assertEqual(self.bob.get(f'{ROOT}/me/export/').data['meals'], [])
        exported = self.alice.get(f'{ROOT}/me/export/').json()
        self.assertEqual(exported['meals'][0]['foods'][0]['grams'], 150)
        self.assertEqual(exported['goal']['kcal'], 1800)
        self.assertEqual(exported['goal']['weight_kg'], 62.5)
        self.assertEqual(exported['weights'][0]['day'], old_day)
        response = self.alice.put(f'{ROOT}/me/goals/', {'kcal': 0, 'weight_kg': 62.5}, format='json')
        self.assertEqual(response.json()['goal']['weight_kg'], 62.5)
        response = self.alice.put(f'{ROOT}/me/goals/', {'kcal': 1800, 'weight_kg': None}, format='json')
        self.assertIsNone(response.json()['goal']['weight_kg'])
        self.bob.put(f'{ROOT}/me/goals/', {'kcal': 2100, 'weight_kg': 65}, format='json')
        self.bob.put(f'{ROOT}/weight/', {'day': str(self.day), 'kg': 66}, format='json')
        shared = self.alice.get(f'{ROOT}/trends/?scope=both').json()['people'][1]
        self.assertEqual((shared['kcal_goal'], shared['weight_goal']), (2100, 65))
        self.assertEqual(shared['weights'], [{'day': str(self.day), 'kg': 66}])
        self.alice.delete(f'{ROOT}/pair/')
        self.assertEqual(self.bob.get(f'{ROOT}/trends/?scope=partner').json()['people'], [])
        self.assertEqual(self.bob.get(f'{ROOT}/day/?scope=partner').json()['people'], [])
        self.assertEqual(len(self.alice.get(f'{ROOT}/trends/?scope=both').json()['people']), 1)

    def test_account_deletion_removes_private_data_and_sessions(self):
        self.bind()
        self.add_meal(self.alice)
        self.add_meal(self.bob)
        self.assertEqual(self.alice.delete(f'{ROOT}/me/').status_code, 204)
        self.assertEqual(self.alice.get(f'{ROOT}/me/').status_code, 401)
        self.assertIsNone(self.bob.get(f'{ROOT}/me/').data['partner'])
        self.assertFalse(Account.objects.filter(name='小谷').exists())
        self.assertFalse(Pair.objects.exists())
        self.assertEqual(Meal.objects.count(), 1)

    def test_malformed_and_excessive_inputs_rejected(self):
        values = self.meal_values(day=(self.day + timedelta(days=1)).isoformat())
        self.assertEqual(self.alice.post(f'{ROOT}/meals/', values, format='json').status_code, 400)
        values = self.meal_values(foods=[{**FOOD, 'kcal': -1}])
        self.assertEqual(self.alice.post(f'{ROOT}/meals/', values, format='json').status_code, 400)
        self.assertEqual(self.alice.post(f'{ROOT}/recognition/text/', {'description': 'x' * 65536}, format='json').status_code, 413)
        self.assertFalse(Meal.objects.exists())

    @override_settings(AI_MOCK=True)
    def test_mock_recognition_requires_login_and_does_not_store(self):
        self.assertEqual(self.client.post(f'{ROOT}/recognition/text/', {'description': '一碗饭'}, format='json').status_code, 401)
        response = self.alice.post(f'{ROOT}/recognition/text/', {'description': '一碗饭'}, format='json')
        Draft202012Validator(SCHEMA).validate(response.data)
        self.assertFalse(Meal.objects.exists())

    @override_settings(AI_MOCK=True)
    def test_mock_rice_servings_distinguish_cooked_and_raw(self):
        for description, name, grams, kcal in (
            ('半碗熟米饭', '熟米饭', 82.5, 107.3),
            ('一杯生米', '生米', 150, 547.5),
        ):
            response = self.alice.post(f'{ROOT}/recognition/text/', {'description': description}, format='json')
            self.assertEqual(response.status_code, 200)
            food = response.data['foods'][0]
            self.assertEqual((food['name'], food['grams'], food['kcal']), (name, grams, kcal))
            Draft202012Validator(SCHEMA).validate(response.data)

    @override_settings(AI_MOCK=False, AI_PROVIDER='deepseek', API_BASE_URL='https://models.example.test', API_KEY='test-key', MODEL_NAME='deepseek-flash')
    @patch('meals.recognition.read_json', return_value=upstream_result([FOOD]))
    @patch('django.core.files.uploadhandler.TemporaryFileUploadHandler.new_file', side_effect=AssertionError('file written to disk'))
    def test_photo_is_validated_cleaned_and_passed_inline(self, disk, upstream):
        response = self.alice.post(f'{ROOT}/recognition/photo/', {'photo': sample_photo()}, format='multipart')
        self.assertEqual(response.status_code, 200, response.data)
        request = upstream.call_args.args[0]
        sent = json.loads(request.data)
        self.assertEqual(sent['response_format'], {'type': 'json_object'})
        self.assertEqual(sent['thinking'], {'type': 'disabled'})
        url = sent['messages'][1]['content'][1]['image_url']['url']
        self.assertTrue(url.startswith('data:image/jpeg;base64,'))
        with Image.open(io.BytesIO(base64.b64decode(url.split(',', 1)[1]))) as cleaned:
            self.assertFalse(cleaned.getexif())
        self.assertNotIn('data:image', response.content.decode())
        self.assertFalse(Meal.objects.exists())
        self.assertFalse(Food.objects.exists())
        disk.assert_not_called()

    @override_settings(AI_MOCK=True)
    def test_upload_rejects_fake_and_oversized_photo(self):
        fake = SimpleUploadedFile('fake.jpg', b'not an image', content_type='image/jpeg')
        self.assertEqual(self.alice.post(f'{ROOT}/recognition/photo/', {'photo': fake}).status_code, 400)
        large = SimpleUploadedFile('large.jpg', b'x' * (2 * 1024 * 1024 + 1), content_type='image/jpeg')
        self.assertEqual(self.alice.post(f'{ROOT}/recognition/photo/', {'photo': large}).status_code, 413)
        self.assertFalse(Meal.objects.exists())

    @override_settings(AI_MOCK=False, API_BASE_URL='https://models.example.test', API_KEY='test-key', MODEL_NAME='test-model')
    @patch('meals.recognition.read_json', return_value=upstream_result([FOOD]))
    def test_photo_description_is_optional_context_for_the_model(self, upstream):
        endpoint = f'{ROOT}/recognition/photo/'
        description = '这是去皮鸡腿，我吃了约 120 克。'
        response = self.alice.post(endpoint, {'photo': sample_photo(), 'description': f'  {description}  '}, format='multipart')
        self.assertEqual(response.status_code, 200, response.data)
        content = json.loads(upstream.call_args.args[0].data)['messages'][1]['content']
        self.assertTrue(content[0]['text'].endswith(description))
        self.assertEqual(content[1]['type'], 'image_url')
        self.assertFalse(Meal.objects.exists())

        response = self.alice.post(endpoint, {'photo': sample_photo(), 'description': '字' * 501}, format='multipart')
        self.assertEqual(response.status_code, 400)
        upstream.assert_called_once()

    @override_settings(AI_MOCK=False, API_BASE_URL='https://models.example.test', API_KEY='test-key', MODEL_NAME='test-model', AI_DAILY_LIMIT=3)
    @patch('meals.recognition.read_json')
    def test_ai_error_states_and_daily_quota(self, upstream):
        endpoint = f'{ROOT}/recognition/text/'
        value = {'description': '一碗饭'}
        upstream.side_effect = [UpstreamTimeout(), upstream_result([{**FOOD, 'protein': float('nan')}]), upstream_result([FOOD], 'length')]
        for expected in (504, 502, 502, 429):
            response = self.alice.post(endpoint, value, format='json')
            self.assertEqual(response.status_code, expected, response.data)
        self.assertEqual(upstream.call_count, 3)
        self.assertEqual(RecognitionUsage.objects.get().calls, 3)
        self.assertFalse(Food.objects.exists())


class PairConcurrencyTests(TransactionTestCase):
    @skipUnlessDBFeature('has_select_for_update')
    def test_two_acceptances_cannot_claim_the_same_inviter(self):
        inviter = Account.objects.create(openid='inviter')
        first = Account.objects.create(openid='first')
        second = Account.objects.create(openid='second')
        code = create_invite(inviter)['code']
        started = Barrier(2, timeout=5)

        def claim(account_pk):
            try:
                account = Account.objects.get(pk=account_pk)
                started.wait()
                accept_invite(account, code)
                return True
            except (AlreadyPaired, ValidationError):
                return False
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(claim, [first.pk, second.pk]))
        self.assertCountEqual(results, [True, False])
        self.assertEqual(Pair.objects.count(), 1)
        self.assertEqual(PairMember.objects.count(), 2)
        self.assertFalse(Invite.objects.exists())
