from django.core.exceptions import ValidationError
from django.db import models

class AcademicPeriod(models.Model):
    class Term(models.TextChoices):
        FIRST = "10", "Primer Semestre"
        SECOND = "20", "Segundo Semestre"

    university_field = "university"
    university = models.ForeignKey(
        'institutions.University',
        on_delete=models.PROTECT,
        related_name='academic_periods',
        verbose_name='universidad',
    )
    year = models.PositiveSmallIntegerField('año')
    term = models.CharField('semestre', max_length=2, choices=Term.choices)
    start_date = models.DateField('fecha de inicio')
    end_date = models.DateField('fecha de término')
    grades_deadline = models.DateField('fecha de cierre de notas')
    is_active = models.BooleanField('activo', default=True)

    class Meta:
        verbose_name = 'período académico'
        verbose_name_plural = 'períodos académicos'
        ordering = ["-year", "-term"]
        constraints = [
            models.UniqueConstraint(
                fields= ["university", "year", "term"],
                name= "unique_period_per_university",
                violation_error_message="Esta universidad ya tiene un período con ese año y semestre.",
            ),
        ]

    @property
    def code(self):
        return f"{self.year}-{self.term}"

    def __str__(self):
        return self.code

    def clean(self):
        super().clean()
        #orden inicio->cierre de notas->termino de periodo
        if self.start_date and self.grades_deadline and self.end_date:
            if not (self.start_date < self.grades_deadline < self.end_date):
                raise ValidationError({"grades_deadline": "La fecha de cierre de notas debe estar entre el inicio y el término del periodo"})


