from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models.functions import Lower

EVALUATION_NAME_TAKEN = 'La sección ya tiene una evaluación con ese nombre.'


class Evaluation(models.Model):
    """
    Evaluación de una sección (E6-01), por ejemplo «Control 1» o «Examen».

    El nombre no se repite dentro de la sección, sin distinguir mayúsculas. La ponderación
    (E6-05) es el porcentaje que la evaluación pesa en el promedio; una evaluación sin
    ponderación no entra al promedio. No se puede borrar una sección que tenga evaluaciones:
    en ese caso solo se puede desactivar.
    """

    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='evaluations',
        verbose_name='sección',
    )
    name = models.CharField('nombre', max_length=120)
    date = models.DateField('fecha', null=True, blank=True)
    weight = models.DecimalField(
        'ponderación (%)',
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    created_at = models.DateTimeField('creada', auto_now_add=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'evaluación'
        verbose_name_plural = 'evaluaciones'
        ordering = ['created_at', 'pk']
        constraints = [
            models.UniqueConstraint(
                'section',
                Lower('name'),
                name='grades_evaluation_nombre_unico_por_seccion',
                violation_error_message=EVALUATION_NAME_TAKEN,
            ),
        ]

    def __str__(self):
        return f'{self.name} · {self.section}'
