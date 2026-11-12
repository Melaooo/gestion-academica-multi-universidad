from django.db.models import Q
from django.utils import timezone

from .models import Enrollment, Section


def create_sections(course, period, count, capacity):
    """
    Crea las secciones 1 a `count` del curso en el período, todas con los mismos
    cupos (E2-11).

    Los datos llegan ya validados por el serializer: el período está activo y es
    de la misma universidad que la carrera del curso, y la cantidad y los cupos
    están dentro de los límites. bulk_create no llama a clean() de cada sección,
    así que aquí no se vuelven a revisar.

    Tampoco revisa que el curso esté activo (E2-08): al crear un curso siempre lo
    está. Si se reutiliza para agregar secciones a un curso existente, quien la
    llame tiene que revisar `course.is_active`, porque Section.clean() no corre.

    No abre una transacción propia: quien la llama decide. Al crear un curso, la
    vista la llama dentro de la misma transacción que el curso, para que se
    guarden juntos o no se guarde nada. Devuelve la lista de secciones creadas,
    ordenadas por número.
    """
    sections = [
        Section(
            course=course,
            academic_period=period,
            number=number,
            capacity=capacity,
        ) for number in range(1, count + 1)
    ]
    return Section.objects.bulk_create(sections)


def closed_grades_q(prefix=''):
    """
    Condición "el acta del período está cerrada" para usar en un filter().

    Repite en la BD la regla de `AcademicPeriod.grades_closed` (E7-05, models.py): el acta se
    cierra el día SIGUIENTE a `grades_deadline`. Es una propiedad de Python y no se puede usar
    dentro de un filter(), por eso existe esta copia. Si esa regla cambia, hay que cambiarla
    aquí también; `test_my_history.py` comprueba que las dos coinciden.

    `prefix` es el camino desde el modelo consultado hasta el período, igual que en
    `section_lookups` (models.py). Desde Enrollment es 'section__'; desde Section, ''.
    """
    return Q(**{f'{prefix}academic_period__grades_deadline__lt': timezone.localdate()})


def student_history(student):
    """
    Las inscripciones activas del alumno cuyo período ya cerró el
    acta (E9-01), de la más reciente a la más antigua. Incluye las secciones reprobadas: no
    se mira la nota. Una sección desactivada (E2-14) aparece solo si el alumno tiene notas
    oficiales en ella; una cancelada o creada por error, sin notas, no.
    """
    return (
        Enrollment.objects
        .filter(closed_grades_q('section__'), student=student, is_active=True)
        # Una sección desactivada sigue en el historial si el alumno tiene notas oficiales en ella
        # (se desactiva para ordenar, no porque no la cursara); sin notas es una cancelada o un error.
        .filter(Q(section__is_active=True) | Q(grades__status='official'))
        .select_related('section__course', 'section__academic_period')
        .order_by(
            '-section__academic_period__year',
            '-section__academic_period__term',
            'section__course__code',
            'section__number',
        )
        .distinct()  # el join con las notas puede repetir la inscripción
    )
