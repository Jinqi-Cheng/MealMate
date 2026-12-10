from datetime import timedelta

from django.db.models import Count, Sum
from django.utils import timezone

from .models import Goal, Meal, Weight
from .pairing import partner_for
from .serializers import MealOutput, NUTRIENTS, NutrientValues


def scoped_meals(user, scope):
    if scope != 'partner':
        yield 'self', user, Meal.objects.filter(account=user)
    if scope != 'self':
        pair, partner = partner_for(user)
        if partner:
            yield 'partner', partner, Meal.objects.filter(
                account=partner, created_at__gte=pair.bound_at,
                day__gte=timezone.localtime(pair.bound_at).date(),
            )


def blank_totals():
    return dict.fromkeys(NUTRIENTS, 0)


def day_dashboard(user, day, scope):
    people = []
    for role, account, meals in scoped_meals(user, scope):
        records = list(meals.filter(day=day).order_by('created_at', 'pk').prefetch_related('foods'))
        totals = blank_totals()
        for record in records:
            for food in record.foods.all():
                for key in NUTRIENTS:
                    totals[key] += getattr(food, key)
        goal = Goal.objects.filter(account=account).first() if role == 'self' else None
        people.append({
            'role': role, 'name': account.name, 'totals': totals,
            'goal': NutrientValues(goal).data if goal else None,
            'records': MealOutput(records, many=True).data,
        })
    return {'day': day, 'people': people}


def trends(user, days, scope):
    end = timezone.localdate()
    start = end - timedelta(days=days - 1)
    dates = [start + timedelta(days=offset) for offset in range(days)]
    sums = {key: Sum(f'foods__{key}') for key in NUTRIENTS}
    people = []
    for role, account, meals in scoped_meals(user, scope):
        rows = meals.filter(day__range=(start, end)).values('day').annotate(records=Count('id', distinct=True), **sums)
        by_day = {row['day']: row for row in rows}
        points = [by_day.get(day, {'day': day, 'records': 0, **blank_totals()}) for day in dates]
        people.append({'role': role, 'name': account.name, 'points': points})
    weights = list(Weight.objects.filter(account=user, day__range=(start, end)).order_by('day').values('day', 'kg')) if scope != 'partner' else []
    return {'people': people, 'weights': weights, 'start': start, 'end': end}
