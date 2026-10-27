from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

# El nombre de un archivo, como lo deja Django al recibirlo: hasta 255 caracteres.
NAME_MAX_LENGTH = 255

NAME_TAKEN = 'Ya hay un material con ese nombre en la sección.'


class MaterialManager(models.Manager):
    """Deja el contenido fuera de las consultas: se lee recién al descargarlo."""

    def get_queryset(self):
        return super().get_queryset().defer('content')


class Material(models.Model):
    """
    Archivo que el profesor o un ayudante publica en una sección (E4-01). Los mismos lo
    reemplazan (E4-03), en la misma fila, y lo eliminan (E4-04), borrando la fila.

    Pertenece a la sección y no a quien lo subió: si la sección cambia de profesor (E2-22),
    el nuevo sigue con su material. No se puede borrar una sección que tenga material.

    El nombre no se repite dentro de la sección, sin distinguir mayúsculas: si llega uno
    ocupado, se le agrega un número (guia-1.pdf). `base_name` guarda el nombre del que salió
    ese número, para que una copia descargada y vuelta a subir siga la misma numeración.
    En un archivo sin número agregado, es igual a `name`.
    """

    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='materials',
        verbose_name='sección',
    )
    name = models.CharField('nombre', max_length=NAME_MAX_LENGTH)
    base_name = models.CharField('nombre sin número de copia', max_length=NAME_MAX_LENGTH)
    # El tipo lo fija el backend según la extensión, nunca el que informa el navegador.
    content_type = models.CharField('tipo', max_length=100)
    size = models.PositiveIntegerField('tamaño en bytes')
    # El archivo se guarda en la base de datos y no en el disco, porque en Render el disco
    # se borra con cada deploy, igual que el PDF del syllabus.
    content = models.BinaryField('contenido')
    # Quien lo subió no se puede borrar; su cuenta solo se desactiva.
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='subido por',
    )
    created_at = models.DateTimeField('fecha de publicación', auto_now_add=True)
    # Al reemplazar el archivo se conservan quién lo publicó y cuándo; estos dicen quién lo
    # reemplazó por última vez y cuándo. Vacíos si nunca se reemplazó.
    replaced_at = models.DateTimeField('fecha de reemplazo', null=True, blank=True)
    replaced_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='+',
        verbose_name='reemplazado por',
    )

    objects = MaterialManager()

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'material'
        verbose_name_plural = 'material del curso'
        # Lo último que se publicó va primero.
        ordering = ['-created_at', '-id']
        constraints = [
            models.UniqueConstraint(
                Lower('name'),
                'section',
                name='materials_material_nombre_unico_por_seccion',
                violation_error_message=NAME_TAKEN,
            ),
        ]

    def __str__(self):
        return f'{self.section} · {self.name}'


class MaterialAction(models.TextChoices):
    """Lo que queda registrado del material: subirlo (E4-01), reemplazarlo (E4-03) y eliminarlo (E4-04)."""

    UPLOADED = 'uploaded', 'Subido'
    REPLACED = 'replaced', 'Reemplazado'
    DELETED = 'deleted', 'Eliminado'


class MaterialEvent(models.Model):
    """
    Registro de lo que se hizo con el material de una sección: qué archivo, quién y cuándo,
    sin copiar su contenido. No tiene pantalla; queda en la base de datos.

    Sobrevive al material: si se elimina, la fila queda sin material pero con su nombre,
    tipo y tamaño. Una sección o una cuenta con registro no se pueden borrar, solo desactivar.
    """

    material = models.ForeignKey(
        Material,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='events',
        verbose_name='material',
    )
    section = models.ForeignKey(
        'academics.Section',
        on_delete=models.PROTECT,
        related_name='material_events',
        verbose_name='sección',
    )
    action = models.CharField('acción', max_length=16, choices=MaterialAction.choices)
    name = models.CharField('nombre', max_length=NAME_MAX_LENGTH)
    content_type = models.CharField('tipo', max_length=100)
    size = models.PositiveIntegerField('tamaño en bytes')
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='+',
        verbose_name='usuario',
    )
    created_at = models.DateTimeField('fecha', auto_now_add=True)

    # Camino hasta la universidad, para el filtro común de accounts.scoping.
    university_field = 'section__academic_period__university'

    class Meta:
        verbose_name = 'registro de material'
        verbose_name_plural = 'registro de material'
        ordering = ['created_at', 'id']

    def __str__(self):
        return f'{self.section} · {self.get_action_display()} · {self.name}'
