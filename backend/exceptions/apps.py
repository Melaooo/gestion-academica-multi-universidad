from django.apps import AppConfig


class ExceptionsConfig(AppConfig):
    name = 'exceptions'
    verbose_name = 'Excepciones de notas'

    def ready(self):
        # Las señales que aplican las solicitudes pendientes cuando se reabre un acta.
        from . import signals  # noqa: F401
