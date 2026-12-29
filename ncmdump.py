"""Pure-standard-library decoder for NetEase Cloud Music .ncm files.

The classic NCM container and its audio keystream are the ones implemented by
the open-source ncmdump project. MELLOW uses this local module so NCM import
needs no extra executable, package or network request.
"""
from __future__ import annotations

__all__ = ['NcmError', 'MAX_FILE_BYTES', 'decrypt']

import base64
import binascii
import json
import struct

MAGIC = b'CTENFDAM'
CORE_KEY = b'hzHRAmso5kInbaxW'
META_KEY = b"#14ljk_!\\]&0U<'("
KEY_PREFIX = b'neteasecloudmusic'
META_PREFIX = b"163 key(Don't modify):"
JSON_PREFIX = b'music:'
MAX_FILE_BYTES = 512 * 1024 * 1024


class NcmError(ValueError):
    """The uploaded file is not a supported, intact classic NCM container."""


# --- AES-128 (ECB), implemented with the standard library only ---------------

def _gf_mul(a, b):
    result = 0
    for _ in range(8):
        if b & 1:
            result ^= a
        a = ((a << 1) ^ (0x1B if a & 0x80 else 0)) & 0xFF
        b >>= 1
    return result


def _gf_inv(a):
    if not a:
        return 0
    result, power, exponent = 1, a, 254
    while exponent:
        if exponent & 1:
            result = _gf_mul(result, power)
        power = _gf_mul(power, power)
        exponent >>= 1
    return result


def _rotl8(value, shift):
    return ((value << shift) | (value >> (8 - shift))) & 0xFF


def _make_sboxes():
    sbox = []
    for value in range(256):
        inverse = _gf_inv(value)
        sbox.append(inverse ^ _rotl8(inverse, 1) ^ _rotl8(inverse, 2) ^
                    _rotl8(inverse, 3) ^ _rotl8(inverse, 4) ^ 0x63)
    inverse_sbox = [0] * 256
    for index, value in enumerate(sbox):
        inverse_sbox[value] = index
    return bytes(sbox), bytes(inverse_sbox)


SBOX, INV_SBOX = _make_sboxes()
MUL2 = bytes(_gf_mul(value, 2) for value in range(256))
MUL3 = bytes(_gf_mul(value, 3) for value in range(256))
MUL9 = bytes(_gf_mul(value, 9) for value in range(256))
MUL11 = bytes(_gf_mul(value, 11) for value in range(256))
MUL13 = bytes(_gf_mul(value, 13) for value in range(256))
MUL14 = bytes(_gf_mul(value, 14) for value in range(256))
RCON = (0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1B, 0x36)


def _expand_key(key):
    if len(key) != 16:
        raise NcmError('NCM 密钥长度异常。')
    words = [list(key[index:index + 4]) for index in range(0, 16, 4)]
    for index in range(4, 44):
        temp = words[index - 1][:]
        if index % 4 == 0:
            temp = [SBOX[value] for value in temp[1:] + temp[:1]]
            temp[0] ^= RCON[index // 4 - 1]
        words.append([words[index - 4][offset] ^ temp[offset] for offset in range(4)])
    return [b''.join(bytes(word) for word in words[round_index * 4:round_index * 4 + 4])
            for round_index in range(11)]


def _add_round_key(state, key):
    for index in range(16):
        state[index] ^= key[index]


def _shift_rows(state):
    for row in (1, 2, 3):
        values = [state[row + 4 * column] for column in range(4)]
        for column in range(4):
            state[row + 4 * column] = values[(column + row) % 4]


def _inv_shift_rows(state):
    for row in (1, 2, 3):
        values = [state[row + 4 * column] for column in range(4)]
        for column in range(4):
            state[row + 4 * column] = values[(column - row) % 4]


def _mix_columns(state):
    for column in range(4):
        index = column * 4
        a0, a1, a2, a3 = state[index:index + 4]
        state[index:index + 4] = (
            MUL2[a0] ^ MUL3[a1] ^ a2 ^ a3,
            a0 ^ MUL2[a1] ^ MUL3[a2] ^ a3,
            a0 ^ a1 ^ MUL2[a2] ^ MUL3[a3],
            MUL3[a0] ^ a1 ^ a2 ^ MUL2[a3],
        )


def _inv_mix_columns(state):
    for column in range(4):
        index = column * 4
        a0, a1, a2, a3 = state[index:index + 4]
        state[index:index + 4] = (
            MUL14[a0] ^ MUL11[a1] ^ MUL13[a2] ^ MUL9[a3],
            MUL9[a0] ^ MUL14[a1] ^ MUL11[a2] ^ MUL13[a3],
            MUL13[a0] ^ MUL9[a1] ^ MUL14[a2] ^ MUL11[a3],
            MUL11[a0] ^ MUL13[a1] ^ MUL9[a2] ^ MUL14[a3],
        )


def _encrypt_block(block, round_keys):
    state = list(block)
    _add_round_key(state, round_keys[0])
    for round_index in range(1, 10):
        for index, value in enumerate(state):
            state[index] = SBOX[value]
        _shift_rows(state)
        _mix_columns(state)
        _add_round_key(state, round_keys[round_index])
    for index, value in enumerate(state):
        state[index] = SBOX[value]
    _shift_rows(state)
    _add_round_key(state, round_keys[10])
    return bytes(state)


def _decrypt_block(block, round_keys):
    state = list(block)
    _add_round_key(state, round_keys[10])
    for round_index in range(9, 0, -1):
        _inv_shift_rows(state)
        for index, value in enumerate(state):
            state[index] = INV_SBOX[value]
        _add_round_key(state, round_keys[round_index])
        _inv_mix_columns(state)
    _inv_shift_rows(state)
    for index, value in enumerate(state):
        state[index] = INV_SBOX[value]
    _add_round_key(state, round_keys[0])
    return bytes(state)


def aes_ecb_encrypt(key, data):
    if len(data) % 16:
        raise ValueError('AES data must be block aligned')
    round_keys = _expand_key(key)
    return b''.join(_encrypt_block(data[index:index + 16], round_keys)
                    for index in range(0, len(data), 16))


def aes_ecb_decrypt(key, data):
    if len(data) % 16:
        raise ValueError('AES data must be block aligned')
    round_keys = _expand_key(key)
    return b''.join(_decrypt_block(data[index:index + 16], round_keys)
                    for index in range(0, len(data), 16))


# --- NCM container ----------------------------------------------------------

def _unpad(data):
    if not data:
        raise NcmError('NCM 的文件头已损坏。')
    padding = data[-1]
    if not 1 <= padding <= 16 or data[-padding:] != bytes([padding]) * padding:
        raise NcmError('NCM 的文件头已损坏。')
    return data[:-padding]


def _keystream(key):
    if not key:
        raise NcmError('NCM 中的歌曲密钥无效。')
    box = list(range(256))
    last = 0
    for index in range(256):
        last = (last + box[index] + key[index % len(key)]) & 0xFF
        box[index], box[last] = box[last], box[index]
    stream = []
    for offset in range(256):
        index = (offset + 1) & 0xFF
        stream.append(box[(box[index] + box[(box[index] + index) & 0xFF]) & 0xFF])
    return bytes(stream)


XOR_TABLES = tuple(bytes(value ^ key for value in range(256)) for key in range(256))


def _xor_stream(data, stream, start=0):
    output = bytearray(len(data) - start)
    for index, key in enumerate(stream):
        output[index::256] = data[start + index::256].translate(XOR_TABLES[key])
    return bytes(output)


def _decode_key(blob):
    if not 0 < len(blob) <= 16 * 1024 or len(blob) % 16:
        raise NcmError('NCM 的文件头已损坏。')
    try:
        plain = _unpad(aes_ecb_decrypt(CORE_KEY, bytes(value ^ 0x64 for value in blob)))
    except NcmError:
        raise
    except ValueError as error:
        raise NcmError('NCM 的文件头已损坏。') from error
    if not plain.startswith(KEY_PREFIX) or len(plain) == len(KEY_PREFIX):
        raise NcmError('NCM 的歌曲密钥无法解开，可能来自不受支持的版本。')
    return plain[len(KEY_PREFIX):]


def _decode_meta(blob):
    if not blob:
        return {}
    try:
        decoded = bytes(value ^ 0x63 for value in blob)
        if not decoded.startswith(META_PREFIX):
            raise ValueError()
        decoded = base64.b64decode(decoded[len(META_PREFIX):], validate=True)
        plain = _unpad(aes_ecb_decrypt(META_KEY, decoded))
        if not plain.startswith(JSON_PREFIX):
            raise ValueError()
        meta = json.loads(plain[len(JSON_PREFIX):].decode('utf-8'))
        if not isinstance(meta, dict):
            raise ValueError()
        return meta
    except (ValueError, TypeError, UnicodeDecodeError, binascii.Error, json.JSONDecodeError) as error:
        raise NcmError('NCM 中的歌曲信息无法解开，可能来自不受支持的版本。') from error


def _u32(data, position):
    if position < 0 or position + 4 > len(data):
        raise NcmError('NCM 文件已损坏或不完整。')
    return struct.unpack_from('<I', data, position)[0]


def _image_type(data, position, size):
    if not size or position < 0 or position + size > len(data):
        return None
    header = data[position:position + min(size, 12)]
    if header.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if header.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if header.startswith((b'GIF87a', b'GIF89a')):
        return 'image/gif'
    if header.startswith(b'BM'):
        return 'image/bmp'
    if len(header) >= 12 and header[:4] == b'RIFF' and header[8:12] == b'WEBP':
        return 'image/webp'
    return None


def _mp3_header(header):
    if len(header) < 3 or header[0] != 0xFF or (header[1] & 0xE0) != 0xE0:
        return False
    version = (header[1] >> 3) & 0x03
    layer = (header[1] >> 1) & 0x03
    bitrate = (header[2] >> 4) & 0x0F
    sample_rate = (header[2] >> 2) & 0x03
    return version != 1 and layer != 0 and bitrate != 15 and sample_rate != 3


def _detect_audio(header):
    if header.startswith(b'ID3') or _mp3_header(header):
        return 'mp3'
    if header.startswith(b'fLaC'):
        return 'flac'
    if len(header) >= 8 and header[4:8] == b'ftyp':
        return 'm4a'
    if header.startswith(b'OggS'):
        return 'ogg'
    if (len(header) >= 12 and header[:4] == b'RIFF'
            and header[8:12] == b'WAVE'):
        return 'wav'
    if (len(header) >= 3 and header[0] == 0xFF and (header[1] & 0xF6) == 0xF0
            and (header[2] >> 2) & 0x0F != 0x0F):
        return 'aac'
    return None


def _audio_candidates(data, meta_end):
    """Return (audio offset, cover offset, cover length, layout) guesses."""
    candidates = []
    if meta_end + 13 <= len(data):
        frame = _u32(data, meta_end + 5)
        image = _u32(data, meta_end + 9)
        cover_at = meta_end + 13
        candidates.append((cover_at + max(frame, image), cover_at, image, 'frame'))
        if frame != image:
            candidates.append((cover_at + image, cover_at, image, 'frame-unpadded'))
            candidates.append((cover_at + frame, cover_at, image, 'frame-only'))
    if meta_end + 9 <= len(data):
        single = _u32(data, meta_end + 5)
        candidate_cover = meta_end + 9
        candidates.append((candidate_cover + single, candidate_cover, single, 'single'))
        candidates.append((candidate_cover, candidate_cover, 0, 'single-empty'))
    if meta_end + 13 <= len(data):
        candidates.append((meta_end + 13, meta_end + 13, 0, 'empty'))
        candidates.append((meta_end + 13 + max(_u32(data, meta_end + 5),
                                                _u32(data, meta_end + 9)) + 4,
                           meta_end + 13, 0, 'empty-padded'))
    seen = set()
    unique = []
    for candidate in candidates:
        if candidate[0] <= len(data) and candidate[0] not in seen:
            seen.add(candidate[0])
            unique.append(candidate)
    return unique


def decrypt(data):
    """Decode one classic NCM container into an audio buffer and its metadata."""
    if not isinstance(data, bytes):
        data = bytes(data)
    if len(data) < 10 or data[:8] != MAGIC:
        raise NcmError('不是有效的 NCM 文件。')
    if len(data) > MAX_FILE_BYTES:
        raise NcmError('NCM 文件超过 512 MB 上限。')

    position = 10
    key_size = _u32(data, position)
    position += 4
    if not 0 < key_size <= 16 * 1024 or position + key_size > len(data):
        raise NcmError('NCM 的文件头已损坏。')
    stream_key = _decode_key(data[position:position + key_size])
    position += key_size

    meta_size = _u32(data, position)
    position += 4
    if meta_size > 4 * 1024 * 1024 or position + meta_size > len(data):
        raise NcmError('NCM 的文件头已损坏。')
    try:
        meta = _decode_meta(data[position:position + meta_size])
    except NcmError:
        # The audio area is independent of the song information. Keep the
        # import working when a client variant changes only this block.
        meta = {}
    meta_end = position + meta_size
    declared = str(meta.get('format') or '').lower()

    stream = _keystream(stream_key)
    chosen = None
    fallback = None
    for audio_at, cover_at, cover_size, _layout in _audio_candidates(data, meta_end):
        if audio_at >= len(data):
            continue
        header = bytes(data[audio_at + index] ^ stream[index]
                       for index in range(min(16, len(data) - audio_at)))
        fmt = _detect_audio(header)
        if not fmt:
            continue
        candidate = (audio_at, cover_at, cover_size, fmt)
        if fmt == declared:
            chosen = candidate
            break
        if fallback is None:
            fallback = candidate
    chosen = chosen or fallback
    if chosen is None:
        raise NcmError('NCM 中的音频数据无法识别或已损坏。')

    audio_at, cover_at, cover_size, fmt = chosen
    audio = _xor_stream(data, stream, audio_at)
    cover_mime = (_image_type(data, cover_at, cover_size)
                  if cover_size <= 32 * 1024 * 1024 else None)
    cover = data[cover_at:cover_at + cover_size] if cover_mime else b''

    artists = meta.get('artist') or []
    names = []
    if isinstance(artists, list):
        for artist in artists:
            if isinstance(artist, (list, tuple)) and artist:
                name = artist[0]
            elif isinstance(artist, str):
                name = artist
            else:
                continue
            if isinstance(name, str) and name.strip():
                names.append(name.strip())
    artist = ' / '.join(names)
    title = str(meta.get('musicName') or '').strip()
    album = str(meta.get('album') or '').strip()
    try:
        duration = float(meta.get('duration') or 0) / 1000
    except (TypeError, ValueError):
        duration = 0
    if not 0 < duration < 86400:
        duration = 0
    return {
        'format': fmt,
        'audio': audio,
        'cover': cover,
        'cover_mime': cover_mime or '',
        'title': title[:500],
        'artist': artist[:500],
        'album': album[:500],
        'duration': duration,
    }
