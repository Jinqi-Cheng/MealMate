from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, parser_classes, permission_classes, throttle_classes
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from . import dashboard, pairing
from .identity import login_account
from .models import Goal, Meal, Weight
from .recognition import PhotoTooLarge, prepare_photo, recognize
from .serializers import DayQuery, GoalValues, MealCreate, MealInput, MealOutput, NUTRIENTS, PastOrTodayField, TrendQuery, WeightInput, read, store_foods


class LoginInput(serializers.Serializer):
    code = serializers.RegexField(r'\A[A-Za-z0-9_-]+\Z', max_length=128)


class NameInput(serializers.Serializer):
    name = serializers.CharField(max_length=24)


class TextInput(serializers.Serializer):
    description = serializers.CharField(max_length=500)


class PhotoInput(serializers.Serializer):
    description = serializers.CharField(max_length=500, allow_blank=True, default='')


class InviteInput(serializers.Serializer):
    code = serializers.RegexField(r'\A(?i:[23456789A-HJ-NP-Z]{10})\Z')


class WeightDay(serializers.Serializer):
    day = PastOrTodayField()


class LoginThrottle(ScopedRateThrottle):
    def allow_request(self, request, view):
        view.throttle_scope = 'login'
        return super().allow_request(request, view)


class InviteThrottle(ScopedRateThrottle):
    def allow_request(self, request, view):
        if request.method == 'DELETE':
            return True
        view.throttle_scope = 'invite'
        return super().allow_request(request, view)


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    return Response({'status': 'ok'})


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([LoginThrottle])
def login(request):
    return Response(login_account(read(LoginInput, request.data)['code']))


@api_view(['POST'])
def logout(request):
    request.auth.delete()
    return Response(status=204)


@api_view(['GET', 'PUT', 'DELETE'])
def profile(request):
    user = request.user
    if request.method == 'DELETE':
        pairing.delete_account(user)
        return Response(status=204)
    if request.method == 'PUT':
        user.name = read(NameInput, request.data)['name']
        user.save(update_fields=['name'])
    pair, partner = pairing.partner_for(user)
    return Response({'name': user.name, 'partner': {'name': partner.name, 'bound_at': pair.bound_at} if partner else None})


@api_view(['GET', 'PUT', 'DELETE'])
def goals(request):
    if request.method == 'PUT':
        values = read(GoalValues, request.data)
        goal, _ = Goal.objects.update_or_create(
            account=request.user, defaults=values, create_defaults=dict.fromkeys(NUTRIENTS, 0) | values,
        )
    elif request.method == 'DELETE':
        Goal.objects.filter(account=request.user).delete()
        return Response(status=204)
    else:
        goal = Goal.objects.filter(account=request.user).first()
    return Response({'goal': GoalValues(goal).data if goal else None})


@api_view(['POST'])
@throttle_classes([InviteThrottle])
def invite(request):
    return Response(pairing.create_invite(request.user), status=201)


@api_view(['POST', 'DELETE'])
@throttle_classes([InviteThrottle])
def partner(request):
    if request.method == 'POST':
        pairing.accept_invite(request.user, read(InviteInput, request.data)['code'])
    else:
        pairing.unlink(request.user)
    return Response(status=204)


@api_view(['GET'])
def day(request):
    return Response(dashboard.day_dashboard(request.user, **read(DayQuery, request.query_params)))


@api_view(['GET'])
def trends(request):
    query = read(TrendQuery, request.query_params)
    return Response(dashboard.trends(request.user, int(query['days']), query['scope']))


@api_view(['POST'])
def create_meal(request):
    values = read(MealCreate, request.data)
    foods = values.pop('foods')
    client_id = values.pop('client_id')
    with transaction.atomic():
        meal, created = Meal.objects.get_or_create(account=request.user, client_id=client_id, defaults=values)
        if created:
            store_foods(meal, foods)
    return Response(MealOutput(meal).data, status=201 if created else 200)


@api_view(['GET', 'PUT', 'DELETE'])
def meal_detail(request, pk):
    meals = Meal.objects.filter(account=request.user)
    if request.method == 'GET':
        return Response(MealOutput(get_object_or_404(meals.prefetch_related('foods'), pk=pk)).data)
    with transaction.atomic():
        meal = get_object_or_404(meals.select_for_update(), pk=pk)
        if request.method == 'DELETE':
            meal.delete()
            return Response(status=204)
        values = read(MealInput, request.data)
        foods = values.pop('foods')
        for key, value in values.items():
            setattr(meal, key, value)
        meal.save(update_fields=values.keys())
        meal.foods.all().delete()
        store_foods(meal, foods)
    return Response(MealOutput(meal).data)


@api_view(['PUT', 'DELETE'])
def weight(request):
    if request.method == 'DELETE':
        values = read(WeightDay, request.query_params)
        Weight.objects.filter(account=request.user, day=values['day']).delete()
        return Response(status=204)
    values = read(WeightInput, request.data)
    entry, _ = Weight.objects.update_or_create(account=request.user, day=values['day'], defaults={'kg': values['kg']})
    return Response({'day': entry.day, 'kg': entry.kg})


@api_view(['GET'])
def export_data(request):
    user = request.user
    goal = Goal.objects.filter(account=user).first()
    meals = Meal.objects.filter(account=user).order_by('day', 'created_at').prefetch_related('foods')
    weights = Weight.objects.filter(account=user).order_by('day').values('day', 'kg')
    return Response({
        'version': 1, 'exported_at': timezone.now(), 'profile': {'name': user.name},
        'goal': GoalValues(goal).data if goal else None,
        'meals': MealOutput(meals, many=True).data, 'weights': list(weights),
    })


@api_view(['POST'])
def estimate_text(request):
    return Response(recognize(request.user, **read(TextInput, request.data)))


@api_view(['POST'])
@parser_classes([MultiPartParser])
def estimate_photo(request):
    length = request.META.get('CONTENT_LENGTH', '')
    if not length.isascii() or not length.isdecimal() or len(length) > 8 or int(length) < 1:
        raise ValidationError('照片上传不完整，请重新选择。')
    if int(length) > settings.PHOTO_BODY_MAX_BYTES:
        raise PhotoTooLarge()
    files = request.FILES
    if set(files) != {'photo'} or len(files.getlist('photo')) != 1:
        raise ValidationError('每次请选择一张照片。')
    values = read(PhotoInput, request.data)
    return Response(recognize(request.user, photo=prepare_photo(files['photo']), **values))
