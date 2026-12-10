import hashlib
import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError

from .models import Account, Invite, Pair, PairMember


class AlreadyPaired(APIException):
    status_code = 409
    default_code = 'already_paired'
    default_detail = '你或对方已有饭搭子，请先解除当前绑定。'
    public_detail = True


def current_pair(account):
    return Pair.objects.filter(members__account=account).first()


def partner_for(account):
    pair = current_pair(account)
    if pair is None:
        return None, None
    other = pair.members.select_related('account').exclude(account=account).first()
    return (pair, other.account) if other is not None else (None, None)


def invite_digest(code):
    return hashlib.sha256(code.upper().encode()).hexdigest()


@transaction.atomic
def create_invite(account):
    Account.objects.select_for_update().get(pk=account.pk)
    if current_pair(account) is not None:
        raise AlreadyPaired()
    alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
    code = ''.join(secrets.choice(alphabet) for _ in range(10))
    expires_at = timezone.now() + timedelta(hours=24)
    Invite.objects.update_or_create(account=account, defaults={'digest': invite_digest(code), 'expires_at': expires_at})
    return {'code': code, 'expires_at': expires_at}


@transaction.atomic
def accept_invite(account, code):
    digest = invite_digest(code)
    invite = Invite.objects.filter(digest=digest).first()
    if invite is None:
        raise ValidationError('邀请码无效或已过期，请让对方重新生成。')
    if invite.account_id == account.pk:
        raise ValidationError('请填写对方的邀请码。')
    locked = list(Account.objects.select_for_update().filter(pk__in=[account.pk, invite.account_id]).order_by('pk'))
    if len(locked) != 2 or not Invite.objects.filter(pk=invite.pk, digest=digest, expires_at__gt=timezone.now()).exists():
        raise ValidationError('邀请码无效或已过期，请让对方重新生成。')
    if PairMember.objects.filter(account__in=locked).exists():
        raise AlreadyPaired()
    pair = Pair.objects.create()
    PairMember.objects.bulk_create([PairMember(pair=pair, account=member) for member in locked])
    Invite.objects.filter(account__in=locked).delete()


@transaction.atomic
def unlink(account):
    Account.objects.select_for_update().get(pk=account.pk)
    pair = current_pair(account)
    if pair is not None:
        Pair.objects.filter(pk=pair.pk).delete()


@transaction.atomic
def delete_account(account):
    unlink(account)
    account.delete()
