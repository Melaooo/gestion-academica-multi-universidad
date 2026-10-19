from .models import Section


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
