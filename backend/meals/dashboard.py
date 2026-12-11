from datetime import timedelta

from django.db.models import Count, Sum
from django.utils import timezone

from .models import Goal, Meal, Weight
from .pairing import partner_for
from .serializers import MealOutput, NUTRIENTS, NutrientValues


def scoped_people(user, scope):
    if scope != 'partner':
        yield 'self', user
    if scope != 'self':
        _, partner = partner_for(user)
        if partner:
            yield 'partner', partner


def blank_totals():
    return dict.fromkeys(NUTRIENTS, 0)


def day_dashboard(user, day, scope):
    people = []
    for role, account in scoped_people(user, scope):
        records = list(Meal.objects.filter(account=account, day=day).order_by('created_at', 'pk').prefetch_related('foods'))
        totals = blank_totals()
        for record in records:
            for food in record.foods.all():
                for key in NUTRIENTS:
                    totals[key] += getattr(food, key)
        goal = Goal.objects.filter(account=account).first()
        goal_data = None
        if goal:
            goal_data = NutrientValues(goal).data if role == 'self' else {'kcal': goal.kcal}
        people.append({
            'role': role, 'name': account.name, 'totals': totals,
            'goal': goal_data,
            'records': MealOutput(records, many=True).data,
        })
    return {'day': day, 'people': people}


def trends(user, days, scope):
    end = timezone.localdate()
    start = end - timedelta(days=days - 1)
    dates = [start + timedelta(days=offset) for offset in range(days)]
    sums = {key: Sum(f'foods__{key}') for key in NUTRIENTS}
    people = []
    for role, account in scoped_people(user, scope):
        rows = (Meal.objects.filter(account=account, day__range=(start, end)).values('day')
                .annotate(records=Count('id', distinct=True), **sums))
        by_day = {row['day']: row for row in rows}
        points = [by_day.get(day, {'day': day, 'records': 0, **blank_totals()}) for day in dates]
        weights = list(Weight.objects.filter(account=account, day__range=(start, end))
                       .order_by('day').values('day', 'kg'))
        goal = Goal.objects.filter(account=account).first()
        people.append({
            'role': role, 'name': account.name, 'points': points, 'weights': weights,
            'kcal_goal': (goal.kcal or None) if goal else None,
            'weight_goal': goal.weight_kg if goal else None,
        })
    own = next((person for person in people if person['role'] == 'self'), None)
    return {'people': people, 'weights': own['weights'] if own else [],
            'start': start, 'end': end, 'kcal_goal': own['kcal_goal'] if own else None}
