from datetime import date
from itertools import count
from unittest import mock

from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from academics.models import AcademicPeriod, Course, Enrollment, Section, SectionSupportStaffMember
from accounts.models import Role, RoleAssignment, User
from accounts.scoping import filter_by_university
from institutions.models import University
from organization.models import Faculty, Program
from user_management.models import UserProfile

from .models import DATE_TAKEN, AttendanceEvent, AttendanceRecord, AttendanceStatus, ClassSession
from .serializers import (
    DATE_IN_FUTURE,
    MISSING_MARKS,
    NO_CORRECTIONS,
    NO_STUDENTS,
    REPEATED_STUDENT,
    UNKNOWN_STUDENT,
)
from .services import (
    COURSE_INACTIVE,
    FACULTY_INACTIVE,
    PERIOD_INACTIVE,
    PERIOD_NOT_STARTED,
    PROGRAM_INACTIVE,
    SECTION_INACTIVE,
    UNIVERSITY_INACTIVE,
    attendance_percentage,
    record_blocker,
)

PRESENT = AttendanceStatus.PRESENT
ABSENT = AttendanceStatus.ABSENT
EXCUSED = AttendanceStatus.EXCUSED

# "Hoy" en todas las pruebas, dentro del segundo semestre de 2026 (del 3 de agosto al 11 de
# diciembre), para que no dependan del día en que corren.
TODAY = date(2026, 10, 27)

_ruts = count(10000000)


def section_url(section):
    return f'/api/attendance/sections/{section.pk}/'


def class_url(class_session):
    return f'/api/attendance/classes/{class_session.pk}/'


def summary_url(section):
    return f'/api/attendance/sections/{section.pk}/summary/'


def add_user(university, name, role):
    # Un usuario como el que deja E1-25 (registrar usuario): con perfil y su rol. El RUT no se
    # repite dentro de la universidad.
    user = User.objects.create_user(f'{name}@{university.domain}', university=university)
    RoleAssignment.objects.create(user=user, role=role)
    UserProfile.objects.create(
        user=user, full_name=name.title(), nationality='Chilena', rut=f'{next(_ruts)}-1', address='Calle 1'
    )
    return user


def create_section(university, number=1, professor=None):
    """Sección de ICC4204 en el segundo semestre de 2026."""
    period, _ = AcademicPeriod.objects.get_or_create(
        university=university,
        year=2026,
        term=AcademicPeriod.Term.SECOND,
        defaults={'start_date': date(2026, 8, 3), 'grades_deadline': date(2026, 12, 4), 'end_date': date(2026, 12, 11)},
    )
    faculty, _ = Faculty.objects.get_or_create(university=university, name='Facultad de Ingeniería')
    program, _ = Program.objects.get_or_create(faculty=faculty, name='Ingeniería Civil en Computación')
    course, _ = Course.objects.get_or_create(
        program=program, code='ICC4204', defaults={'name': 'Introducción a la Ingeniería de Software'}
    )
    return Section.objects.create(course=course, academic_period=period, number=number, capacity=45, professor=professor)


def create_class(section, user, day, marks):
    """Una clase directo en la base, sin pasar por la API. `marks` va de inscripción a marca."""
    class_session = ClassSession.objects.create(section=section, date=day, recorded_by=user)
    for enrollment, status in marks.items():
        AttendanceRecord.objects.create(class_session=class_session, enrollment=enrollment, status=status)
    return class_session


class AttendanceTestCase(TestCase):
    """
    Una sección con su profesor y tres alumnos inscritos (Ana, Beto y Carla, en el orden del
    correo). El profesor ya tiene la sesión iniciada, y hoy es TODAY.
    """

    def setUp(self):
        # La validación de la fecha y record_blocker usan timezone.localdate.
        patcher = mock.patch('django.utils.timezone.localdate', return_value=TODAY)
        patcher.start()
        self.addCleanup(patcher.stop)

        self.prueba = University.objects.create(name='Universidad de Prueba', domain='prueba.cl')
        self.professor = add_user(self.prueba, 'profesor', Role.PROFESSOR)
        self.section = create_section(self.prueba, professor=self.professor)
        self.enrollments = [
            Enrollment.objects.create(section=self.section, student=add_user(self.prueba, name, Role.STUDENT))
            for name in ['ana', 'beto', 'carla']
        ]
        self.ana, self.beto, self.carla = self.enrollments
        self.client = APIClient()
        self.client.force_login(self.professor)

    def marks(self, *statuses):
        """Las marcas como las envía la pantalla, en el orden de self.enrollments."""
        return [
            {'enrollment': enrollment.pk, 'status': status}
            for enrollment, status in zip(self.enrollments, statuses, strict=True)
        ]

    def record(self, day=TODAY, records=None, section=None):
        records = self.marks(PRESENT, ABSENT, EXCUSED) if records is None else records
        return self.client.post(
            section_url(section or self.section), {'date': day.isoformat(), 'records': records}, format='json'
        )

    def correct(self, class_session, records):
        return self.client.put(class_url(class_session), {'records': records}, format='json')

    def login_as(self, role, university=None, name=None):
        user = add_user(university or self.prueba, name or role, role)
        self.client.force_login(user)
        return user

    def start_period_on(self, day):
        AcademicPeriod.objects.filter(pk=self.section.academic_period_id).update(start_date=day)

    def login_as_superadmin(self):
        superadmin = User.objects.create_user('superadmin@example.com')
        RoleAssignment.objects.create(user=superadmin, role=Role.SUPERADMIN)
        self.client.force_login(superadmin)


class AttendanceModelTests(AttendanceTestCase):
    def test_una_seccion_tiene_a_lo_mas_una_clase_por_fecha(self):
        create_class(self.section, self.professor, TODAY, {})

        with self.assertRaises(IntegrityError), transaction.atomic():
            create_class(self.section, self.professor, TODAY, {})

    def test_la_misma_fecha_puede_estar_en_otra_seccion(self):
        create_class(self.section, self.professor, TODAY, {})
        other = create_section(self.prueba, number=2, professor=self.professor)

        create_class(other, self.professor, TODAY, {})

        self.assertEqual(ClassSession.objects.filter(date=TODAY).count(), 2)

    def test_un_alumno_tiene_una_sola_marca_por_clase(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})

        with self.assertRaises(IntegrityError), transaction.atomic():
            AttendanceRecord.objects.create(class_session=class_session, enrollment=self.ana, status=ABSENT)

    def test_no_se_borra_una_seccion_con_clases_ni_una_inscripcion_con_marcas(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})

        with self.assertRaises(ProtectedError):
            self.ana.delete()
        with self.assertRaises(ProtectedError):
            self.section.delete()

    def test_no_se_borra_una_marca_con_correcciones(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        record = class_session.records.get()
        AttendanceEvent.objects.create(record=record, previous_status=PRESENT, new_status=ABSENT, user=self.professor)

        with self.assertRaises(ProtectedError):
            record.delete()

    def test_el_filtro_comun_separa_las_clases_por_universidad(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        other_professor = add_user(ensayo, 'docente', Role.PROFESSOR)
        create_class(create_section(ensayo, professor=other_professor), other_professor, TODAY, {})

        self.assertEqual(filter_by_university(ClassSession.objects.all(), self.professor).count(), 1)
        self.assertEqual(filter_by_university(AttendanceRecord.objects.all(), self.professor).count(), 1)
        self.assertEqual(filter_by_university(ClassSession.objects.all(), other_professor).count(), 1)
        self.assertEqual(filter_by_university(AttendanceRecord.objects.all(), other_professor).count(), 0)

    def test_el_filtro_comun_separa_las_correcciones_por_universidad(self):
        record = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT}).records.get()
        AttendanceEvent.objects.create(record=record, previous_status=PRESENT, new_status=ABSENT, user=self.professor)
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        other_professor = add_user(ensayo, 'docente', Role.PROFESSOR)

        self.assertEqual(filter_by_university(AttendanceEvent.objects.all(), self.professor).count(), 1)
        self.assertEqual(filter_by_university(AttendanceEvent.objects.all(), other_professor).count(), 0)


class RecordBlockerTests(AttendanceTestCase):
    def blocker(self):
        section = Section.objects.select_related('course__program__faculty__university', 'academic_period').get(
            pk=self.section.pk
        )
        return record_blocker(section)

    def test_una_seccion_activa_de_un_periodo_activo_recibe_clases(self):
        self.assertIsNone(self.blocker())

    def test_lo_desactivado_no_recibe_clases_y_responde_el_primero_en_orden(self):
        # De lo más general a lo más particular: universidad, facultad, carrera, curso, período y sección.
        section = self.section
        program = section.course.program
        steps = [
            (section, SECTION_INACTIVE),
            (section.academic_period, PERIOD_INACTIVE),
            (section.course, COURSE_INACTIVE),
            (program, PROGRAM_INACTIVE),
            (program.faculty, FACULTY_INACTIVE),
            (self.prueba, UNIVERSITY_INACTIVE),
        ]
        for instance, message in steps:
            with self.subTest(message=message):
                type(instance).objects.filter(pk=instance.pk).update(is_active=False)
                self.assertEqual(self.blocker(), message)

    def test_un_periodo_que_todavia_no_empieza_no_recibe_clases(self):
        self.start_period_on(date(2026, 10, 28))

        self.assertEqual(self.blocker(), 'El período 2026-20 comienza el 28/10/2026.')

    def test_un_periodo_que_empieza_hoy_recibe_clases(self):
        self.start_period_on(TODAY)

        self.assertIsNone(self.blocker())

    def test_lo_desactivado_se_informa_antes_que_el_inicio_del_periodo(self):
        self.start_period_on(date(2026, 10, 28))
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        self.assertEqual(self.blocker(), SECTION_INACTIVE)


class RecordClassTests(AttendanceTestCase):
    """E5-01: el profesor registra la asistencia de una clase de su sección."""

    def test_registra_la_marca_de_cada_alumno_inscrito(self):
        response = self.record()

        self.assertEqual(response.status_code, 201)
        class_session = ClassSession.objects.get()
        self.assertEqual(class_session.section, self.section)
        self.assertEqual(class_session.date, TODAY)
        self.assertEqual(class_session.recorded_by, self.professor)
        self.assertEqual(
            dict(class_session.records.values_list('enrollment', 'status')),
            {self.ana.pk: PRESENT, self.beto.pk: ABSENT, self.carla.pk: EXCUSED},
        )

    def test_responde_el_detalle_de_la_clase_guardada(self):
        response = self.record()

        self.assertEqual(response.data['section']['id'], self.section.pk)
        self.assertEqual(response.data['class_session']['date'], TODAY)
        self.assertEqual(response.data['class_session']['recorded_by']['email'], 'profesor@prueba.cl')
        self.assertEqual(
            [(s['student']['email'], s['status']) for s in response.data['students']],
            [('ana@prueba.cl', PRESENT), ('beto@prueba.cl', ABSENT), ('carla@prueba.cl', EXCUSED)],
        )

    def test_acepta_cualquier_fecha_del_periodo_hasta_hoy(self):
        for day in [date(2026, 8, 3), date(2026, 9, 15), TODAY]:
            with self.subTest(day=day):
                self.assertEqual(self.record(day).status_code, 201)

    def test_rechaza_una_fecha_posterior_a_hoy(self):
        response = self.record(date(2026, 10, 28))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['date'], [DATE_IN_FUTURE])
        self.assertFalse(ClassSession.objects.exists())

    def test_rechaza_una_fecha_fuera_del_periodo(self):
        response = self.record(date(2026, 8, 2))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.data['date'], ['La fecha debe estar dentro del período 2026-20: del 03/08/2026 al 11/12/2026.']
        )

    def test_rechaza_una_fecha_que_ya_tiene_clase(self):
        create_class(self.section, self.professor, TODAY, {self.ana: ABSENT})

        response = self.record()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['date'], [DATE_TAKEN])
        # La clase que ya estaba no cambia: corregirla es de E5-03.
        self.assertEqual(AttendanceRecord.objects.get().status, ABSENT)

    def test_si_otra_solicitud_registra_la_misma_fecha_responde_el_error_de_la_fecha(self):
        with mock.patch('attendance.views.record_class', side_effect=IntegrityError):
            response = self.record()

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['date'], [DATE_TAKEN])

    def test_exige_la_marca_de_todos_los_alumnos_inscritos(self):
        response = self.record(records=self.marks(PRESENT, ABSENT, EXCUSED)[:1])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['records'], [MISSING_MARKS.format(names='Beto, Carla')])
        self.assertFalse(ClassSession.objects.exists())

    def test_rechaza_una_marca_que_no_existe(self):
        records = self.marks(PRESENT, ABSENT, EXCUSED)
        records[0]['status'] = 'late'

        response = self.record(records=records)

        self.assertEqual(response.status_code, 400)
        self.assertIn('status', response.data['records'][0])
        self.assertFalse(ClassSession.objects.exists())

    def test_rechaza_un_alumno_repetido(self):
        records = [*self.marks(PRESENT, ABSENT, EXCUSED), {'enrollment': self.ana.pk, 'status': ABSENT}]

        response = self.record(records=records)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['records'], [REPEATED_STUDENT.format(pk=self.ana.pk)])

    def test_rechaza_a_un_alumno_de_otra_seccion_o_desinscrito(self):
        other_section = create_section(self.prueba, number=2)
        outsider = Enrollment.objects.create(section=other_section, student=add_user(self.prueba, 'dani', Role.STUDENT))
        self.carla.is_active = False
        self.carla.save()

        for enrollment in [outsider, self.carla]:
            with self.subTest(enrollment=enrollment):
                records = [*self.marks(PRESENT, ABSENT, EXCUSED)[:2], {'enrollment': enrollment.pk, 'status': PRESENT}]

                response = self.record(records=records)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['records'], [UNKNOWN_STUDENT.format(pk=enrollment.pk)])
        self.assertFalse(ClassSession.objects.exists())

    def test_no_registra_en_una_seccion_sin_alumnos_inscritos(self):
        empty = create_section(self.prueba, number=2, professor=self.professor)

        response = self.record(records=[], section=empty)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['records'], [NO_STUDENTS])
        self.assertFalse(ClassSession.objects.exists())

    def test_no_registra_si_la_seccion_o_algo_sobre_ella_esta_desactivado(self):
        # La universidad desactivada no llega a la vista: su profesor pierde la sesión
        # (RecordBlockerTests la cubre).
        section = self.section
        program = section.course.program
        cases = [
            (program.faculty, FACULTY_INACTIVE),
            (program, PROGRAM_INACTIVE),
            (section.course, COURSE_INACTIVE),
            (section.academic_period, PERIOD_INACTIVE),
            (section, SECTION_INACTIVE),
        ]
        for instance, message in cases:
            with self.subTest(message=message):
                rows = type(instance).objects.filter(pk=instance.pk)
                rows.update(is_active=False)
                try:
                    # Responde 409 antes de revisar los datos.
                    response = self.client.post(section_url(section), {}, format='json')
                finally:
                    rows.update(is_active=True)

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.data['detail'], message)
        self.assertFalse(ClassSession.objects.exists())

    def test_no_registra_en_un_periodo_que_todavia_no_empieza(self):
        self.start_period_on(date(2026, 11, 2))

        # Responde 409 antes de revisar los datos: ninguna fecha cabe entre el inicio y hoy.
        response = self.client.post(section_url(self.section), {}, format='json')

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.data['detail'], PERIOD_NOT_STARTED.format(code='2026-20', start=date(2026, 11, 2))
        )
        self.assertFalse(ClassSession.objects.exists())

    def test_un_profesor_no_registra_en_una_seccion_que_no_tiene_asignada(self):
        self.login_as(Role.PROFESSOR, name='otro')

        response = self.record()

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['detail'], 'La sección no existe.')
        self.assertFalse(ClassSession.objects.exists())

    def test_un_profesor_de_otra_universidad_recibe_404(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, university=ensayo)

        self.assertEqual(self.record().status_code, 404)

    def test_el_alumno_y_el_ayudante_reciben_403(self):
        assistant = add_user(self.prueba, 'ayudante', Role.TEACHING_ASSISTANT)
        SectionSupportStaffMember.objects.create(
            section=self.section, user=assistant, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        for user in [self.ana.student, assistant]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.record().status_code, 403)
        self.assertFalse(ClassSession.objects.exists())

    def test_el_superadmin_no_tiene_secciones_propias(self):
        self.login_as_superadmin()

        self.assertEqual(self.record().status_code, 404)

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.record().status_code, 403)


class SectionClassesTests(AttendanceTestCase):
    """E5-02: las clases registradas en la sección, para elegir cuál consultar."""

    def test_lista_las_clases_de_la_mas_reciente_a_la_mas_antigua_con_sus_totales(self):
        create_class(self.section, self.professor, date(2026, 10, 20), {self.ana: PRESENT, self.beto: PRESENT, self.carla: PRESENT})
        create_class(self.section, self.professor, date(2026, 10, 22), {self.ana: PRESENT, self.beto: ABSENT, self.carla: EXCUSED})

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['section']['course']['code'], 'ICC4204')
        self.assertEqual(response.data['section']['period']['start_date'], '2026-08-03')
        self.assertTrue(response.data['can_record'])
        self.assertIsNone(response.data['record_blocker'])
        self.assertEqual([c['date'] for c in response.data['classes']], [date(2026, 10, 22), date(2026, 10, 20)])
        self.assertEqual(response.data['classes'][0]['counts'], {'present': 1, 'absent': 1, 'excused': 1, 'missing': 0})
        self.assertEqual(response.data['classes'][1]['counts'], {'present': 3, 'absent': 0, 'excused': 0, 'missing': 0})
        self.assertEqual(response.data['classes'][0]['recorded_by']['email'], 'profesor@prueba.cl')

    def test_entrega_los_alumnos_inscritos_que_se_marcan(self):
        self.carla.is_active = False
        self.carla.save()

        response = self.client.get(section_url(self.section))

        self.assertEqual(
            [(s['enrollment'], s['student']['email']) for s in response.data['students']],
            [(self.ana.pk, 'ana@prueba.cl'), (self.beto.pk, 'beto@prueba.cl')],
        )

    def test_los_totales_cuentan_solo_a_los_inscritos_hoy(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT, self.beto: ABSENT, self.carla: ABSENT})
        # Beto se desinscribe y Dani se inscribe después de la clase.
        self.beto.is_active = False
        self.beto.save()
        Enrollment.objects.create(section=self.section, student=add_user(self.prueba, 'dani', Role.STUDENT))

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.data['classes'][0]['counts'], {'present': 1, 'absent': 1, 'excused': 0, 'missing': 1})

    def test_una_seccion_sin_clases_responde_la_lista_vacia(self):
        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['classes'], [])

    def test_una_seccion_desactivada_se_consulta_pero_no_recibe_clases(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        self.section.is_active = False
        self.section.save()

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.data['can_record'])
        self.assertEqual(response.data['record_blocker'], SECTION_INACTIVE)
        self.assertEqual(len(response.data['classes']), 1)

    def test_dice_cuando_comienza_un_periodo_que_todavia_no_empieza(self):
        self.start_period_on(date(2026, 11, 2))

        response = self.client.get(section_url(self.section))

        self.assertFalse(response.data['can_record'])
        self.assertEqual(response.data['record_blocker'], 'El período 2026-20 comienza el 02/11/2026.')

    def test_no_muestra_las_clases_de_otra_seccion(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        create_class(other, self.professor, TODAY, {})

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.data['classes'], [])

    def test_un_profesor_no_consulta_una_seccion_que_no_tiene_asignada(self):
        self.login_as(Role.PROFESSOR, name='otro')

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_un_profesor_de_otra_universidad_recibe_404(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, university=ensayo)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_el_profesor_entra_como_staff(self):
        self.assertEqual(self.client.get(section_url(self.section)).data['viewer'], 'staff')

    def test_el_ayudante_recibe_403(self):
        assistant = add_user(self.prueba, 'ayudante', Role.TEACHING_ASSISTANT)
        SectionSupportStaffMember.objects.create(
            section=self.section, user=assistant, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        self.client.force_login(assistant)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 403)

    def test_el_superadmin_recibe_404(self):
        self.login_as_superadmin()

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_despues_de_un_traspaso_las_clases_siguen_con_la_seccion(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        new_professor = add_user(self.prueba, 'nueva', Role.PROFESSOR)
        self.section.professor = new_professor
        self.section.save()

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)
        self.client.force_login(new_professor)
        self.assertEqual(len(self.client.get(section_url(self.section)).data['classes']), 1)


class ClassDetailTests(AttendanceTestCase):
    """E5-02: la marca guardada para cada alumno inscrito en una clase."""

    def test_muestra_la_marca_de_cada_alumno_inscrito(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: ABSENT, self.beto: PRESENT, self.carla: EXCUSED})

        response = self.client.get(class_url(class_session))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['class_session']['id'], class_session.pk)
        self.assertEqual(
            [(s['enrollment'], s['status']) for s in response.data['students']],
            [(self.ana.pk, ABSENT), (self.beto.pk, PRESENT), (self.carla.pk, EXCUSED)],
        )

    def test_al_volver_a_consultar_muestra_lo_que_se_guardo(self):
        self.record(records=self.marks(EXCUSED, PRESENT, ABSENT))

        response = self.client.get(class_url(ClassSession.objects.get()))

        self.assertEqual([s['status'] for s in response.data['students']], [EXCUSED, PRESENT, ABSENT])

    def test_quien_se_inscribio_despues_aparece_sin_marca_y_el_desinscrito_no_aparece(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT, self.beto: ABSENT, self.carla: PRESENT})
        self.beto.is_active = False
        self.beto.save()
        dani = Enrollment.objects.create(section=self.section, student=add_user(self.prueba, 'dani', Role.STUDENT))

        response = self.client.get(class_url(class_session))

        self.assertEqual(
            [(s['enrollment'], s['status']) for s in response.data['students']],
            [(self.ana.pk, PRESENT), (self.carla.pk, PRESENT), (dani.pk, None)],
        )
        # La marca del desinscrito se conserva.
        self.assertTrue(AttendanceRecord.objects.filter(enrollment=self.beto).exists())

    def test_dice_si_la_seccion_admite_corregir_la_clase(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})

        response = self.client.get(class_url(class_session))
        self.assertTrue(response.data['can_record'])
        self.assertIsNone(response.data['record_blocker'])

        Section.objects.filter(pk=self.section.pk).update(is_active=False)
        response = self.client.get(class_url(class_session))
        self.assertFalse(response.data['can_record'])
        self.assertEqual(response.data['record_blocker'], SECTION_INACTIVE)

    def test_un_profesor_no_consulta_una_clase_de_una_seccion_que_no_tiene_asignada(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        self.login_as(Role.PROFESSOR, name='otro')

        response = self.client.get(class_url(class_session))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['detail'], 'La clase no existe.')

    def test_un_profesor_de_otra_universidad_recibe_404(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, university=ensayo)

        self.assertEqual(self.client.get(class_url(class_session)).status_code, 404)

    def test_el_alumno_recibe_403_y_el_superadmin_404(self):
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})

        self.client.force_login(self.ana.student)
        self.assertEqual(self.client.get(class_url(class_session)).status_code, 403)
        self.login_as_superadmin()
        self.assertEqual(self.client.get(class_url(class_session)).status_code, 404)


class CorrectClassTests(AttendanceTestCase):
    """E5-03: el profesor corrige marcas de una clase ya registrada, desde la consulta por clase."""

    def setUp(self):
        super().setUp()
        self.class_session = create_class(
            self.section, self.professor, date(2026, 10, 20), {self.ana: PRESENT, self.beto: ABSENT, self.carla: EXCUSED}
        )

    def statuses(self):
        return dict(self.class_session.records.values_list('enrollment', 'status'))

    def test_corrige_una_marca_y_responde_la_clase_actualizada(self):
        response = self.correct(self.class_session, [{'enrollment': self.beto.pk, 'status': EXCUSED}])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['class_session']['id'], self.class_session.pk)
        self.assertEqual([s['status'] for s in response.data['students']], [PRESENT, EXCUSED, EXCUSED])

    def test_la_correccion_queda_en_la_misma_marca_de_la_misma_clase(self):
        record = self.class_session.records.get(enrollment=self.beto)

        self.correct(self.class_session, [{'enrollment': self.beto.pk, 'status': PRESENT}])

        record.refresh_from_db()
        self.assertEqual(record.status, PRESENT)
        self.assertEqual(record.class_session, self.class_session)
        self.assertEqual(ClassSession.objects.count(), 1)
        self.assertEqual(AttendanceRecord.objects.count(), 3)

    def test_al_volver_a_consultar_la_clase_muestra_la_marca_corregida(self):
        self.correct(self.class_session, [{'enrollment': self.ana.pk, 'status': ABSENT}])

        response = self.client.get(class_url(self.class_session))

        self.assertEqual([s['status'] for s in response.data['students']], [ABSENT, ABSENT, EXCUSED])

    def test_los_alumnos_que_no_vienen_quedan_como_estaban(self):
        self.correct(self.class_session, [{'enrollment': self.carla.pk, 'status': ABSENT}])

        self.assertEqual(self.statuses(), {self.ana.pk: PRESENT, self.beto.pk: ABSENT, self.carla.pk: ABSENT})

    def test_cada_cambio_queda_en_el_registro_con_la_marca_anterior_y_la_nueva(self):
        self.correct(
            self.class_session,
            [{'enrollment': self.ana.pk, 'status': ABSENT}, {'enrollment': self.beto.pk, 'status': PRESENT}],
        )

        events = AttendanceEvent.objects.order_by('record__enrollment__student__email')
        self.assertEqual(
            [(e.record.enrollment, e.previous_status, e.new_status, e.user) for e in events],
            [(self.ana, PRESENT, ABSENT, self.professor), (self.beto, ABSENT, PRESENT, self.professor)],
        )

    def test_repetir_la_misma_marca_no_cambia_nada(self):
        response = self.correct(self.class_session, [{'enrollment': self.ana.pk, 'status': PRESENT}])

        self.assertEqual(response.status_code, 200)
        self.assertFalse(AttendanceEvent.objects.exists())

    def test_quien_se_inscribio_despues_recibe_su_marca_sin_dejar_registro(self):
        dani = Enrollment.objects.create(section=self.section, student=add_user(self.prueba, 'dani', Role.STUDENT))

        response = self.correct(self.class_session, [{'enrollment': dani.pk, 'status': PRESENT}])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.statuses()[dani.pk], PRESENT)
        self.assertFalse(AttendanceEvent.objects.exists())

    def test_rechaza_una_correccion_sin_marcas(self):
        response = self.correct(self.class_session, [])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['records'], [NO_CORRECTIONS])

    def test_no_se_quita_una_marca(self):
        response = self.correct(self.class_session, [{'enrollment': self.ana.pk, 'status': None}])

        self.assertEqual(response.status_code, 400)
        self.assertIn('status', response.data['records'][0])
        self.assertEqual(self.statuses()[self.ana.pk], PRESENT)

    def test_rechaza_un_alumno_repetido_desinscrito_o_de_otra_seccion_sin_corregir_nada(self):
        self.carla.is_active = False
        self.carla.save()
        other = create_section(self.prueba, number=2, professor=self.professor)
        outsider = Enrollment.objects.create(section=other, student=add_user(self.prueba, 'eva', Role.STUDENT))
        ana = {'enrollment': self.ana.pk, 'status': ABSENT}
        cases = [
            ([ana, {'enrollment': self.ana.pk, 'status': EXCUSED}], REPEATED_STUDENT.format(pk=self.ana.pk)),
            ([ana, {'enrollment': self.carla.pk, 'status': PRESENT}], UNKNOWN_STUDENT.format(pk=self.carla.pk)),
            ([ana, {'enrollment': outsider.pk, 'status': PRESENT}], UNKNOWN_STUDENT.format(pk=outsider.pk)),
        ]
        for records, message in cases:
            with self.subTest(message=message):
                response = self.correct(self.class_session, records)

                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.data['records'], [message])
        self.assertEqual(self.statuses()[self.ana.pk], PRESENT)
        self.assertFalse(AttendanceEvent.objects.exists())

    def test_no_corrige_si_la_seccion_o_algo_sobre_ella_esta_desactivado(self):
        section = self.section
        program = section.course.program
        cases = [
            (program.faculty, FACULTY_INACTIVE),
            (program, PROGRAM_INACTIVE),
            (section.course, COURSE_INACTIVE),
            (section.academic_period, PERIOD_INACTIVE),
            (section, SECTION_INACTIVE),
        ]
        for instance, message in cases:
            with self.subTest(message=message):
                rows = type(instance).objects.filter(pk=instance.pk)
                rows.update(is_active=False)
                try:
                    # Responde 409 antes de revisar los datos.
                    response = self.client.put(class_url(self.class_session), {}, format='json')
                finally:
                    rows.update(is_active=True)

                self.assertEqual(response.status_code, 409)
                self.assertEqual(response.data['detail'], message)
        self.assertEqual(self.statuses()[self.ana.pk], PRESENT)

    def test_un_profesor_no_corrige_una_clase_de_una_seccion_que_no_tiene_asignada(self):
        self.login_as(Role.PROFESSOR, name='otro')

        response = self.correct(self.class_session, [{'enrollment': self.ana.pk, 'status': ABSENT}])

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['detail'], 'La clase no existe.')
        self.assertEqual(self.statuses()[self.ana.pk], PRESENT)

    def test_un_profesor_de_otra_universidad_recibe_404(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, university=ensayo)

        self.assertEqual(self.correct(self.class_session, [{'enrollment': self.ana.pk, 'status': ABSENT}]).status_code, 404)

    def test_el_alumno_y_el_ayudante_reciben_403_y_el_superadmin_404(self):
        assistant = add_user(self.prueba, 'ayudante', Role.TEACHING_ASSISTANT)
        SectionSupportStaffMember.objects.create(
            section=self.section, user=assistant, role=SectionSupportStaffMember.SupportRole.TEACHING_ASSISTANT
        )
        records = [{'enrollment': self.ana.pk, 'status': ABSENT}]
        for user in [self.ana.student, assistant]:
            with self.subTest(user=user.email):
                self.client.force_login(user)

                self.assertEqual(self.correct(self.class_session, records).status_code, 403)
        self.login_as_superadmin()
        self.assertEqual(self.correct(self.class_session, records).status_code, 404)
        self.assertEqual(self.statuses()[self.ana.pk], PRESENT)

    def test_despues_de_un_traspaso_corrige_el_profesor_nuevo(self):
        new_professor = add_user(self.prueba, 'nueva', Role.PROFESSOR)
        self.section.professor = new_professor
        self.section.save()
        records = [{'enrollment': self.ana.pk, 'status': ABSENT}]

        self.assertEqual(self.correct(self.class_session, records).status_code, 404)
        self.client.force_login(new_professor)
        self.assertEqual(self.correct(self.class_session, records).status_code, 200)
        self.assertEqual(AttendanceEvent.objects.get().user, new_professor)


class AttendancePercentageTests(TestCase):
    def test_cuenta_los_presentes_sobre_las_clases_con_marca(self):
        self.assertEqual(attendance_percentage(present=3, absent=1, excused=0), 75)
        self.assertEqual(attendance_percentage(present=0, absent=2, excused=0), 0)

    def test_justificado_cuenta_como_ausente(self):
        self.assertEqual(attendance_percentage(present=6, absent=2, excused=2), 60)
        self.assertEqual(attendance_percentage(present=0, absent=0, excused=3), 0)

    def test_redondea_al_entero_mas_cercano_con_la_mitad_hacia_arriba(self):
        self.assertEqual(attendance_percentage(present=2, absent=1, excused=0), 67)
        self.assertEqual(attendance_percentage(present=1, absent=2, excused=0), 33)
        self.assertEqual(attendance_percentage(present=1, absent=7, excused=0), 13)

    def test_sin_marcas_no_hay_porcentaje(self):
        self.assertIsNone(attendance_percentage(present=0, absent=0, excused=0))


class SectionSummaryTests(AttendanceTestCase):
    """E5-04: la situación acumulada de cada alumno en las clases registradas de la sección."""

    def rows(self, response):
        return [(s['enrollment'], s['counts'], s['percentage']) for s in response.data['students']]

    def test_muestra_los_totales_y_el_porcentaje_de_cada_alumno(self):
        create_class(self.section, self.professor, date(2026, 10, 20), {self.ana: PRESENT, self.beto: ABSENT, self.carla: EXCUSED})
        create_class(self.section, self.professor, date(2026, 10, 22), {self.ana: PRESENT, self.beto: PRESENT, self.carla: ABSENT})

        response = self.client.get(summary_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['section']['course']['code'], 'ICC4204')
        self.assertEqual(response.data['classes'], 2)
        self.assertEqual(response.data['students'][0]['student']['email'], 'ana@prueba.cl')
        self.assertEqual(
            self.rows(response),
            [
                (self.ana.pk, {'present': 2, 'absent': 0, 'excused': 0, 'missing': 0}, 100),
                (self.beto.pk, {'present': 1, 'absent': 1, 'excused': 0, 'missing': 0}, 50),
                (self.carla.pk, {'present': 0, 'absent': 1, 'excused': 1, 'missing': 0}, 0),
            ],
        )

    def test_quien_se_inscribio_despues_no_pierde_por_las_clases_anteriores(self):
        create_class(self.section, self.professor, date(2026, 10, 20), {self.ana: PRESENT, self.beto: PRESENT, self.carla: PRESENT})
        dani = Enrollment.objects.create(section=self.section, student=add_user(self.prueba, 'dani', Role.STUDENT))
        create_class(self.section, self.professor, date(2026, 10, 22), {self.ana: PRESENT, self.beto: PRESENT, self.carla: PRESENT, dani: PRESENT})

        response = self.client.get(summary_url(self.section))

        self.assertEqual(self.rows(response)[3], (dani.pk, {'present': 1, 'absent': 0, 'excused': 0, 'missing': 1}, 100))

    def test_el_desinscrito_no_aparece(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT, self.beto: ABSENT, self.carla: PRESENT})
        self.beto.is_active = False
        self.beto.save()

        response = self.client.get(summary_url(self.section))

        self.assertEqual([s['enrollment'] for s in response.data['students']], [self.ana.pk, self.carla.pk])

    def test_sin_clases_registradas_no_hay_porcentaje(self):
        response = self.client.get(summary_url(self.section))

        self.assertEqual(response.data['classes'], 0)
        self.assertEqual(
            self.rows(response)[0], (self.ana.pk, {'present': 0, 'absent': 0, 'excused': 0, 'missing': 0}, None)
        )

    def test_se_actualiza_al_registrar_y_al_corregir(self):
        self.record(date(2026, 10, 20), self.marks(PRESENT, ABSENT, PRESENT))
        self.assertEqual([s['percentage'] for s in self.client.get(summary_url(self.section)).data['students']], [100, 0, 100])

        self.correct(ClassSession.objects.get(), [{'enrollment': self.beto.pk, 'status': PRESENT}])

        self.assertEqual([s['percentage'] for s in self.client.get(summary_url(self.section)).data['students']], [100, 100, 100])

    def test_no_cuenta_las_clases_de_otra_seccion(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        create_class(other, self.professor, TODAY, {Enrollment.objects.create(section=other, student=self.ana.student): ABSENT})

        response = self.client.get(summary_url(self.section))

        self.assertEqual(response.data['classes'], 0)
        self.assertIsNone(response.data['students'][0]['percentage'])

    def test_una_seccion_desactivada_se_consulta(self):
        create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        Section.objects.filter(pk=self.section.pk).update(is_active=False)

        response = self.client.get(summary_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['classes'], 1)

    def test_un_profesor_no_consulta_una_seccion_que_no_tiene_asignada(self):
        self.login_as(Role.PROFESSOR, name='otro')

        response = self.client.get(summary_url(self.section))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['detail'], 'La sección no existe.')

    def test_un_profesor_de_otra_universidad_recibe_404(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.PROFESSOR, university=ensayo)

        self.assertEqual(self.client.get(summary_url(self.section)).status_code, 404)

    def test_el_alumno_recibe_403_y_el_superadmin_404(self):
        self.client.force_login(self.ana.student)
        self.assertEqual(self.client.get(summary_url(self.section)).status_code, 403)
        self.login_as_superadmin()
        self.assertEqual(self.client.get(summary_url(self.section)).status_code, 404)

    def test_sin_sesion_responde_403(self):
        self.client.logout()

        self.assertEqual(self.client.get(summary_url(self.section)).status_code, 403)


class LostRoleTests(AttendanceTestCase):
    def test_un_profesor_que_perdio_el_rol_no_accede_aunque_siga_asignado(self):
        # La sección sigue a su nombre, pero la cuenta ya no es Profesor: HasRole la rechaza. La lista
        # de clases sí la consulta un alumno, pero solo de las secciones donde está inscrito (404).
        class_session = create_class(self.section, self.professor, TODAY, {self.ana: PRESENT})
        RoleAssignment.objects.filter(user=self.professor).delete()
        RoleAssignment.objects.create(user=self.professor, role=Role.STUDENT)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)
        self.assertEqual(self.record(date(2026, 10, 20)).status_code, 403)
        self.assertEqual(self.client.get(class_url(class_session)).status_code, 403)
        self.assertEqual(self.correct(class_session, [{'enrollment': self.ana.pk, 'status': ABSENT}]).status_code, 403)
        self.assertEqual(self.client.get(summary_url(self.section)).status_code, 403)
        self.assertEqual(ClassSession.objects.count(), 1)
        self.assertEqual(class_session.records.get().status, PRESENT)


class StudentAttendanceTests(AttendanceTestCase):
    """E5-05 y E5-06: el alumno consulta sus marcas por clase y su porcentaje en cada sección."""

    def setUp(self):
        super().setUp()
        self.first = create_class(self.section, self.professor, date(2026, 10, 20), {self.ana: PRESENT, self.beto: ABSENT, self.carla: PRESENT})
        self.second = create_class(self.section, self.professor, date(2026, 10, 22), {self.ana: ABSENT, self.beto: PRESENT, self.carla: EXCUSED})
        self.client.force_login(self.ana.student)

    def classes(self, response):
        return [(c['id'], c['status']) for c in response.data['classes']]

    def test_ve_sus_marcas_por_clase_de_la_mas_reciente_a_la_mas_antigua(self):
        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['viewer'], 'student')
        self.assertEqual(response.data['section']['course']['code'], 'ICC4204')
        self.assertEqual(self.classes(response), [(self.second.pk, ABSENT), (self.first.pk, PRESENT)])
        self.assertEqual(response.data['classes'][0]['date'], date(2026, 10, 22))

    def test_ve_sus_totales_y_su_porcentaje(self):
        response = self.client.get(section_url(self.section))

        self.assertEqual(response.data['counts'], {'present': 1, 'absent': 1, 'excused': 0, 'missing': 0})
        self.assertEqual(response.data['percentage'], 50)

    def test_justificado_cuenta_como_ausencia_en_su_porcentaje(self):
        self.client.force_login(self.carla.student)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.data['counts'], {'present': 1, 'absent': 0, 'excused': 1, 'missing': 0})
        self.assertEqual(response.data['percentage'], 50)

    def test_no_ve_las_marcas_de_otros_alumnos(self):
        response = self.client.get(section_url(self.section))

        self.assertNotIn('students', response.data)
        self.assertNotIn('beto@prueba.cl', response.content.decode())
        self.assertNotIn('recorded_by', response.data['classes'][0])

    def test_las_clases_anteriores_a_su_inscripcion_aparecen_sin_registro_y_no_cuentan(self):
        dani = Enrollment.objects.create(section=self.section, student=add_user(self.prueba, 'dani', Role.STUDENT))
        third = create_class(self.section, self.professor, date(2026, 10, 26), {dani: PRESENT})
        self.client.force_login(dani.student)

        response = self.client.get(section_url(self.section))

        self.assertEqual(
            self.classes(response), [(third.pk, PRESENT), (self.second.pk, None), (self.first.pk, None)]
        )
        self.assertEqual(response.data['counts'], {'present': 1, 'absent': 0, 'excused': 0, 'missing': 2})
        self.assertEqual(response.data['percentage'], 100)

    def test_una_correccion_se_refleja_y_dice_cuando_se_hizo(self):
        self.client.force_login(self.professor)
        self.correct(self.second, [{'enrollment': self.ana.pk, 'status': PRESENT}])
        self.client.force_login(self.ana.student)

        response = self.client.get(section_url(self.section))

        corrected, original = response.data['classes']
        self.assertEqual(corrected['status'], PRESENT)
        self.assertEqual(corrected['corrected_at'], AttendanceEvent.objects.get().created_at)
        self.assertIsNone(original['corrected_at'])
        self.assertEqual(response.data['percentage'], 100)

    def test_la_marca_que_recibe_al_corregir_quien_no_tenia_no_aparece_corregida(self):
        dani = Enrollment.objects.create(section=self.section, student=add_user(self.prueba, 'dani', Role.STUDENT))
        self.client.force_login(self.professor)
        self.correct(self.second, [{'enrollment': dani.pk, 'status': PRESENT}])
        self.client.force_login(dani.student)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.data['classes'][0]['status'], PRESENT)
        self.assertIsNone(response.data['classes'][0]['corrected_at'])

    def test_el_porcentaje_se_actualiza_al_registrar_una_clase(self):
        self.client.force_login(self.professor)
        self.record(date(2026, 10, 26), self.marks(PRESENT, PRESENT, PRESENT))
        self.client.force_login(self.ana.student)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.data['counts']['present'], 2)
        self.assertEqual(response.data['percentage'], 67)

    def test_sin_clases_registradas_no_hay_porcentaje(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        Enrollment.objects.create(section=other, student=self.ana.student)

        response = self.client.get(section_url(other))

        self.assertEqual(response.data['classes'], [])
        self.assertIsNone(response.data['percentage'])

    def test_ve_las_secciones_desactivadas_y_de_periodos_desactivados(self):
        Section.objects.filter(pk=self.section.pk).update(is_active=False)
        AcademicPeriod.objects.filter(pk=self.section.academic_period_id).update(is_active=False)

        response = self.client.get(section_url(self.section))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['classes']), 2)

    def test_no_ve_una_seccion_donde_no_esta_inscrito(self):
        other = create_section(self.prueba, number=2, professor=self.professor)
        create_class(other, self.professor, TODAY, {})

        response = self.client.get(section_url(other))

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.data['detail'], 'La sección no existe.')

    def test_al_desinscribirse_deja_de_verla(self):
        self.ana.is_active = False
        self.ana.save()

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_la_inscripcion_cuenta_solo_mientras_la_cuenta_sea_alumno(self):
        RoleAssignment.objects.filter(user=self.ana.student).delete()
        RoleAssignment.objects.create(user=self.ana.student, role=Role.PROFESSOR)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_un_alumno_de_otra_universidad_recibe_404(self):
        ensayo = University.objects.create(name='Universidad de Ensayo', domain='ensayo.cl')
        self.login_as(Role.STUDENT, university=ensayo)

        self.assertEqual(self.client.get(section_url(self.section)).status_code, 404)

    def test_el_alumno_no_registra_ni_consulta_las_vistas_del_profesor(self):
        self.assertEqual(self.record(date(2026, 10, 26)).status_code, 403)
        self.assertEqual(self.client.get(class_url(self.first)).status_code, 403)
        self.assertEqual(self.correct(self.first, [{'enrollment': self.ana.pk, 'status': ABSENT}]).status_code, 403)
        self.assertEqual(self.client.get(summary_url(self.section)).status_code, 403)
        self.assertEqual(ClassSession.objects.count(), 2)

    def test_una_cuenta_profesora_en_otra_seccion_ve_aqui_solo_lo_suyo(self):
        RoleAssignment.objects.create(user=self.ana.student, role=Role.PROFESSOR)
        taught = create_section(self.prueba, number=2, professor=self.ana.student)

        self.assertEqual(self.client.get(section_url(self.section)).data['viewer'], 'student')
        self.assertEqual(self.client.get(section_url(taught)).data['viewer'], 'staff')
