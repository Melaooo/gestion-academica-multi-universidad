from django.conf import settings
from django.db import models

TITLE_MAX_LENGTH = 150
BODY_MAX_LENGTH = 5000


class AnnouncementQuerySet(models.QuerySet):
    def active(self):
        return self.filter(deleted_at__isnull=True)


class Announcement(models.Model):
    """Una publicación para toda la sección, incluso si cambia su profesor responsable."""

    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='announcements',
        verbose_name='sección',
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='autor',
    )
    title = models.CharField('título', max_length=TITLE_MAX_LENGTH)
    body = models.TextField('mensaje')
    created_at = models.DateTimeField('fecha de publicación', auto_now_add=True)
    updated_at = models.DateTimeField('fecha de modificación', null=True, blank=True)
    deleted_at = models.DateTimeField('fecha de retiro', null=True, blank=True)
    deleted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='retirado por',
        null=True,
        blank=True,
    )

    objects = AnnouncementQuerySet.as_manager()

    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'anuncio'
        verbose_name_plural = 'anuncios'
        ordering = ['-created_at', '-id']
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(deleted_at__isnull=True, deleted_by__isnull=True)
                    | models.Q(deleted_at__isnull=False, deleted_by__isnull=False)
                ),
                name='announcements_announcement_retiro_con_fecha_y_responsable',
            ),
        ]

    def __str__(self):
        return f'{self.section} · {self.title}'
