from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin

from .models import RoleAssignment, User


class RoleAssignmentInline(admin.TabularInline):
    model = RoleAssignment
    extra = 0


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    # Igual al de Django, pero con el correo en lugar de username, que se
    # calcula a partir del correo y solo se muestra.
    fieldsets = (
        (None, {'fields': ('university', 'email', 'username', 'password')}),
        # Solo se usa con el rol Directorio (E10); para los demás roles queda vacío.
        ('Directorio', {'fields': ('directorio_universities',)}),
        ('Información personal', {'fields': ('first_name', 'last_name')}),
        ('Permisos de Django', {'fields': ('is_active', 'is_staff', 'is_superuser', 'groups', 'user_permissions')}),
        ('Fechas', {'fields': ('last_login', 'date_joined')}),
    )
    add_fieldsets = (
        (None, {'classes': ('wide',), 'fields': ('university', 'email', 'usable_password', 'password1', 'password2')}),
    )
    readonly_fields = ('username',)
    filter_horizontal = ('groups', 'user_permissions', 'directorio_universities')
    list_display = ('email', 'username', 'university', 'first_name', 'last_name', 'is_active')
    list_filter = ('university', 'is_active', 'is_staff', 'is_superuser')
    search_fields = ('email', 'username', 'first_name', 'last_name')
    ordering = ('email',)
    inlines = [RoleAssignmentInline]
