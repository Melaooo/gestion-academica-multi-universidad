from rest_framework.authentication import SessionAuthentication


class ActiveUniversitySessionAuthentication(SessionAuthentication):
    """
    Sesión de Django que además exige que la universidad del usuario esté activa.

    Así, al desactivar una universidad sus usuarios pierden el acceso de inmediato,
    incluso con la sesión abierta (E1-06). El SuperAdmin no tiene universidad.
    """

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        user, _ = result
        if user.university_id is not None and not user.university.is_active:
            return None
        return result
