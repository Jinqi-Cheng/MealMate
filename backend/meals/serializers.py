from decimal import Decimal

from django.utils import timezone
from rest_framework import serializers

from .models import Food, Meal


NUTRIENTS = ('kcal', 'protein', 'fat', 'carbs')


def amount(minimum=0, maximum=10000, **kwargs):
    return serializers.DecimalField(
        max_digits=7, decimal_places=1, min_value=Decimal(str(minimum)),
        max_value=Decimal(str(maximum)), coerce_to_string=False, **kwargs,
    )


class PastOrTodayField(serializers.DateField):
    def to_internal_value(self, value):
        day = super().to_internal_value(value)
        if day > timezone.localdate():
            raise serializers.ValidationError('请选择今天或过去的日期。')
        return day


class NutrientValues(serializers.Serializer):
    kcal = amount(maximum=50000)
    protein = amount()
    fat = amount()
    carbs = amount()


class GoalValues(NutrientValues):
    protein = amount(required=False)
    fat = amount(required=False)
    carbs = amount(required=False)
    weight_kg = amount(minimum=1, maximum=650, required=False, allow_null=True)


class FoodValues(NutrientValues):
    name = serializers.CharField(max_length=80)
    grams = amount(minimum=0.1)
    confidence = serializers.ChoiceField(choices=['low', 'medium', 'high'], allow_blank=True, default='')
    assumptions = serializers.CharField(max_length=300, allow_blank=True, default='')


class MealInput(serializers.Serializer):
    day = PastOrTodayField()
    slot = serializers.ChoiceField(choices=Meal.Slot.values)
    source = serializers.ChoiceField(choices=Meal.Source.values)
    description = serializers.CharField(max_length=500, allow_blank=True, default='')
    foods = FoodValues(many=True, min_length=1, max_length=12)


class MealCreate(MealInput):
    client_id = serializers.UUIDField()


class MealOutput(serializers.ModelSerializer):
    foods = FoodValues(many=True)

    class Meta:
        model = Meal
        fields = ('id', 'day', 'slot', 'source', 'description', 'foods')


class DayQuery(serializers.Serializer):
    day = PastOrTodayField(default=timezone.localdate)
    scope = serializers.ChoiceField(choices=['self', 'partner', 'both'], default='self')


class TrendQuery(serializers.Serializer):
    days = serializers.ChoiceField(choices=[7, 30], default=7)
    scope = serializers.ChoiceField(choices=['self', 'partner', 'both'], default='self')


class WeightInput(serializers.Serializer):
    day = PastOrTodayField()
    kg = amount(minimum=1, maximum=650)


def read(serializer, values):
    form = serializer(data=values)
    form.is_valid(raise_exception=True)
    return form.validated_data


def store_foods(meal, foods):
    Food.objects.bulk_create([Food(meal=meal, **food) for food in foods])
