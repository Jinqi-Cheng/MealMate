from django.urls import include, path

from meals import views

handler400 = 'config.responses.bad_request'
handler404 = 'config.responses.not_found'
handler500 = 'config.responses.server_error'

urlpatterns = [path('api/v1/', include([
    path('health/', views.health),
    path('auth/login/', views.login),
    path('auth/logout/', views.logout),
    path('me/', views.profile),
    path('me/goals/', views.goals),
    path('me/export/', views.export_data),
    path('pair/invite/', views.invite),
    path('pair/', views.partner),
    path('day/', views.day),
    path('trends/', views.trends),
    path('meals/', views.create_meal),
    path('meals/<int:pk>/', views.meal_detail),
    path('weight/', views.weight),
    path('recognition/text/', views.estimate_text),
    path('recognition/photo/', views.estimate_photo),
]))]
