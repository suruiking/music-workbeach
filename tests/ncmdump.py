"""Offline checks for the bundled NCM decoder; needs no real song or network."""
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import ncmdump
from ncm_builder import build_ncm

# FIPS-197 appendix C AES-128 vector.
key = bytes.fromhex('000102030405060708090a0b0c0d0e0f')
plain = bytes.fromhex('00112233445566778899aabbccddeeff')
cipher = bytes.fromhex('69c4e0d86a7b0430d8cdb78070b4c55a')
assert ncmdump.aes_ecb_encrypt(key, plain) == cipher
assert ncmdump.aes_ecb_decrypt(key, cipher) == plain

stream_key = bytes(range(1, 129))
box = list(range(256))
last = 0
for index in range(256):
    last = (last + box[index] + stream_key[index % len(stream_key)]) & 0xFF
    box[index], box[last] = box[last], box[index]
reference = []
for offset in range(256):
    index = (offset + 1) & 0xFF
    reference.append(box[(box[index] + box[(box[index] + index) & 0xFF]) & 0xFF])
assert ncmdump._keystream(stream_key) == bytes(reference)

audio = b'ID3\x03\x00\x00\x00\x00\x00\x00' + bytes(range(256)) * 40
cover = b'\xff\xd8\xff\xe0\x00\x10JFIF' + bytes([0x11]) * 500
meta = {
    'musicId': '31478812',
    'musicName': '测试歌曲',
    'artist': [['歌手甲', '1'], ['歌手乙', '2']],
    'album': '测试专辑',
    'format': 'mp3',
    'duration': 123456,
}
for layout in ('double', 'single', 'padded'):
    result = ncmdump.decrypt(build_ncm(audio, meta, cover, layout=layout))
    assert result['audio'] == audio
    assert result['cover'] == cover
    assert result['cover_mime'] == 'image/jpeg'
    assert result['format'] == 'mp3'
    assert result['title'] == '测试歌曲'
    assert result['artist'] == '歌手甲 / 歌手乙'
    assert result['album'] == '测试专辑'
    assert abs(result['duration'] - 123.456) < 1e-9
    print('layout', layout, 'passed')

empty = ncmdump.decrypt(build_ncm(audio, meta, b''))
assert empty['audio'] == audio and not empty['cover']
assert ncmdump.decrypt(build_ncm(audio, meta, b'', layout='single'))['audio'] == audio

# Bare MPEG frames (no ID3 tag) exercise audio-start detection without a cover.
bare_mp3 = b'\xff\xfb\x90\x64' + bytes(range(256)) * 20
for layout in ('double', 'single'):
    assert ncmdump.decrypt(build_ncm(bare_mp3, meta, b'', layout=layout))['audio'] == bare_mp3

for invalid in (b'', b'not-an-ncm', ncmdump.MAGIC + b'\x00' * 6):
    try:
        ncmdump.decrypt(invalid)
    except ncmdump.NcmError:
        pass
    else:
        raise AssertionError('invalid NCM was accepted')

print('ncmdump checks passed')
