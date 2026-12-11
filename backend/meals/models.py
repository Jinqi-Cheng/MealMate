from uuid import uuid4

from django.db import models


class Account(models.Model):
    openid = models.CharField(max_length=128, unique=True)
    name = models.CharField(max_length=24, default='饭搭子')

    @property
    def is_authenticated(self):
        return True


class Session(models.Model):
    account = models.ForeignKey(Account, on_delete=models.CASCADE)
    digest = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField(db_index=True)


class Pair(models.Model):
    bound_at = models.DateTimeField(auto_now_add=True)


class PairMember(models.Model):
    pair = models.ForeignKey(Pair, on_delete=models.CASCADE, related_name='members')
    account = models.OneToOneField(Account, on_delete=models.CASCADE, related_name='membership')


class Invite(models.Model):
    account = models.OneToOneField(Account, on_delete=models.CASCADE)
    digest = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now=True)


class Nutrients(models.Model):
    kcal = models.DecimalField(max_digits=7, decimal_places=1)
    protein = models.DecimalField(max_digits=7, decimal_places=1)
    fat = models.DecimalField(max_digits=7, decimal_places=1)
    carbs = models.DecimalField(max_digits=7, decimal_places=1)

    class Meta:
        abstract = True


class Goal(Nutrients):
    account = models.OneToOneField(Account, on_delete=models.CASCADE, related_name='goal')
    weight_kg = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)


class Meal(models.Model):
    class Slot(models.TextChoices):
        BREAKFAST = 'breakfast', '早餐'
        LUNCH = 'lunch', '午餐'
        DINNER = 'dinner', '晚餐'
        SNACK = 'snack', '加餐'

    class Source(models.TextChoices):
        PHOTO = 'photo', '拍照识别'
        TEXT = 'text', '文字识别'
        MANUAL = 'manual', '手动记录'

    account = models.ForeignKey(Account, on_delete=models.CASCADE)
    client_id = models.UUIDField(default=uuid4)
    day = models.DateField()
    slot = models.CharField(max_length=12, choices=Slot.choices)
    source = models.CharField(max_length=8, choices=Source.choices)
    description = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['account', 'day'], name='meal_account_day')]
        constraints = [models.UniqueConstraint(fields=['account', 'client_id'], name='unique_meal_submission')]


class Food(Nutrients):
    meal = models.ForeignKey(Meal, on_delete=models.CASCADE, related_name='foods')
    name = models.CharField(max_length=80)
    grams = models.DecimalField(max_digits=7, decimal_places=1)
    confidence = models.CharField(max_length=8, choices=[('low', '低'), ('medium', '中'), ('high', '高')], blank=True)
    assumptions = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['pk']


class Weight(models.Model):
    account = models.ForeignKey(Account, on_delete=models.CASCADE)
    day = models.DateField()
    kg = models.DecimalField(max_digits=5, decimal_places=1)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['account', 'day'], name='unique_daily_weight')]


class RecognitionUsage(models.Model):
    account = models.OneToOneField(Account, on_delete=models.CASCADE)
    day = models.DateField()
    calls = models.PositiveIntegerField(default=0)
