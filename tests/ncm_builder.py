"""Build small, synthetic .ncm containers for local tests.

No copyrighted audio is stored in the repository: tests pass their own audio
bytes (a short generated tone in browser checks, a fake header in unit checks).
"""
import base64
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import ncmdump


def pad(data, block=16):
    size = block - len(data) % block
    return data + bytes([size]) * size


def build_ncm(audio, meta, cover=b'', key=bytes(range(1, 129)), layout='double'):
    """Return a classic NCM container around *audio*.

    layout='double' is the current client layout (frame length + image length),
    'single' is the older four-byte cover layout, and 'padded' has extra bytes
    between the image and the audio stream.
    """
    key_blob = bytes(value ^ 0x64 for value in ncmdump.aes_ecb_encrypt(
        ncmdump.CORE_KEY, pad(ncmdump.KEY_PREFIX + key)))
    meta_plain = ncmdump.JSON_PREFIX + json.dumps(meta, ensure_ascii=False).encode('utf-8')
    meta_blob = bytes(value ^ 0x63 for value in ncmdump.META_PREFIX + base64.b64encode(
        ncmdump.aes_ecb_encrypt(ncmdump.META_KEY, pad(meta_plain))))
    stream = ncmdump._keystream(key)
    audio_blob = ncmdump._xor_stream(audio, stream)

    out = bytearray(ncmdump.MAGIC + b'\x01\x70')
    out += struct.pack('<I', len(key_blob)) + key_blob
    out += struct.pack('<I', len(meta_blob)) + meta_blob
    out += b'\x00' * 5
    if layout == 'single':
        out += struct.pack('<I', len(cover))
        out += cover
    elif layout == 'padded':
        padding = 64
        out += struct.pack('<I', len(cover) + padding) + struct.pack('<I', len(cover))
        out += cover + b'\x00' * padding
    elif layout == 'double':
        out += struct.pack('<I', len(cover)) + struct.pack('<I', len(cover))
        out += cover
    else:
        raise ValueError('unknown NCM layout: ' + str(layout))
    out += audio_blob
    return bytes(out)
