"""
Tipos de archivo que acepta el material del curso. Se decide por la extensión y por el
contenido, nunca por el tipo que informa el navegador, que lo controla quien sube el archivo.
"""

import os
from collections.abc import Callable
from dataclasses import dataclass

MAX_SIZE = 10 * 1024 * 1024

TOO_LARGE = 'El archivo no puede pesar más de 10 MB.'
TYPE_NOT_ALLOWED = (
    'Ese tipo de archivo no está permitido. Se aceptan PDF, Word (.docx), PowerPoint (.pptx), '
    'Excel (.xlsx), CSV, PNG, JPG, WEBP y ZIP.'
)
CSV_NOT_UTF8 = 'El archivo .csv debe estar en UTF-8. En Excel, guárdalo como «CSV UTF-8 (delimitado por comas)».'


def _starts_with(signature):
    return lambda content: content.startswith(signature)


def _is_webp(content):
    # RIFF, el tamaño en 4 bytes y WEBP.
    return content[:4] == b'RIFF' and content[8:12] == b'WEBP'


def _is_utf8(content):
    try:
        content.decode('utf-8')
    except UnicodeDecodeError:
        return False
    return True


# Word, PowerPoint y Excel son archivos ZIP por dentro, así que comparten su firma.
_ZIP = _starts_with(b'PK\x03\x04')


@dataclass(frozen=True)
class FileType:
    content_type: str
    # Si el contenido corresponde al tipo: los primeros bytes de cada formato, o UTF-8 en el CSV.
    matches: Callable[[bytes], bool]
    # PDF e imágenes se abren en una pestaña nueva; el resto se descarga.
    inline: bool = False
    mismatch: str | None = None


FILE_TYPES = {
    '.pdf': FileType('application/pdf', _starts_with(b'%PDF-'), inline=True),
    '.docx': FileType('application/vnd.openxmlformats-officedocument.wordprocessingml.document', _ZIP),
    '.pptx': FileType('application/vnd.openxmlformats-officedocument.presentationml.presentation', _ZIP),
    '.xlsx': FileType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', _ZIP),
    '.csv': FileType('text/csv', _is_utf8, mismatch=CSV_NOT_UTF8),
    '.png': FileType('image/png', _starts_with(b'\x89PNG\r\n\x1a\n'), inline=True),
    '.jpg': FileType('image/jpeg', _starts_with(b'\xff\xd8\xff'), inline=True),
    '.jpeg': FileType('image/jpeg', _starts_with(b'\xff\xd8\xff'), inline=True),
    '.webp': FileType('image/webp', _is_webp, inline=True),
    '.zip': FileType('application/zip', _ZIP),
}

# Los tipos que se abren en el navegador. Ninguno ejecuta código: no hay HTML ni SVG.
INLINE_CONTENT_TYPES = {file_type.content_type for file_type in FILE_TYPES.values() if file_type.inline}


def file_type_for(name):
    """El tipo de un archivo según la extensión de su nombre, sin distinguir mayúsculas, o None si no se acepta."""
    return FILE_TYPES.get(os.path.splitext(name)[1].lower())


def mismatch_message(name):
    """El error de un archivo cuyo contenido no corresponde a su extensión."""
    extension = os.path.splitext(name)[1].lower()
    return file_type_for(name).mismatch or f'El contenido no corresponde a un archivo {extension}.'
