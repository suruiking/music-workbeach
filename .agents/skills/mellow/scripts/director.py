"""Local audio dynamics, video diagnostics and explicit user defaults for MELLOW."""
import argparse
from array import array
from fractions import Fraction
import json
import math
from pathlib import Path
import re
import subprocess
import sys

PREFS = Path.home() / '.mellow' / 'director.json'
VALUES = {
    'template': ('classic', 'vinyl', 'poster', 'loop'),
    'ratio': ('16:9', '9:16', '3:4', '4:3'),
    'look': ('auto', 'plain', 'film', 'dream', 'cinema', 'ice'),
    'wave': ('off', 'dots', 'bars', 'line', 'mirror', 'default'),
    'fps': (24, 30, 60),
    'motion': ('none', 'lift', 'glow', 'fade', 'blur', 'spring'),
}


def preferences(changes, path=PREFS):
    data = json.loads(path.read_text('utf8')) if path.exists() else {}
    for entry in changes:
        key, value = entry.split('=', 1)
        if key not in VALUES:
            raise ValueError(key)
        if value == 'reset':
            data.pop(key, None)
        else:
            data[key] = int(value) if key == 'fps' else value
    for key, value in data.items():
        if value not in VALUES.get(key, ()):
            raise ValueError(f'Invalid preference {key}')
    if changes:
        path.parent.mkdir(exist_ok=True, parents=True)
        temp = path.with_suffix('.tmp')
        temp.write_text(json.dumps(data, indent=2), encoding='utf8')
        temp.replace(path)
    return data


def decode(path, args):
    return subprocess.run(['ffmpeg', '-nostdin', '-hide_banner', '-protocol_whitelist', 'file,pipe',
                           '-i', str(path), *args], capture_output=True, check=True, timeout=900)


def analyze(path):
    raw = decode(path, ['-map','0:a:0','-vn','-ac','1','-ar','8000','-t','1800','-f','s16le','pipe:1'])
    samples = array('h', raw.stdout)
    if sys.byteorder != 'little':
        samples.byteswap()
    levels = []
    for i in range(0, len(samples), 800):
        window = samples[i:i+800]
        power = sum(x*x for x in window) / len(window)
        levels.append(10 * math.log10(max(power, 1) / 32768**2))
    if not levels:
        raise ValueError('No samples')
    active = sorted(x for x in levels if x > -55)
    result = dict(seconds=len(levels)/10, capped=len(levels)>=18000,
                  quiet_fraction=round(1-len(active)/len(levels), 3))
    if not active:
        return dict(**result, warning='Very quiet or silent')
    span = active[int(.9*len(active))] - active[int(.1*len(active))]
    attacks = sum(b-a > 5 and b > active[len(active)//2]-5 for a,b in zip(levels,levels[1:]))
    size = min(len(levels), 150)
    energy = [10**(x/10) for x in levels]
    total = best = sum(energy[:size])
    start = 0
    for i in range(size, len(energy)):
        total += energy[i]-energy[i-size]
        if total > best:
            best, start = total, i-size+1
    return dict(**result, dynamics_db=round(span,1), rises_per_second=round(10*attacks/len(levels),2),
                loud_window=[start/10,(start+size)/10])


def check(path, expected):
    probe = subprocess.check_output(['ffprobe','-v','error','-protocol_whitelist','file',
                                     '-show_streams','-of','json',str(path)], timeout=60)
    streams = json.loads(probe)['streams']
    video, audio = [next((s for s in streams if s['codec_type']==kind), None)
                    for kind in ('video','audio')]
    if not video or not audio:
        raise ValueError('Missing video or audio stream')
    duration = float(video['duration'])
    fps = float(Fraction(video['avg_frame_rate']))
    flags = []
    if expected is not None and abs(expected-duration) > max(.1, 2/fps):
        flags.append('unexpected duration')
    def offset(s):
        return float(s.get('start_time', 0))
    delta = offset(video)-offset(audio)
    if max(abs(delta), abs(delta+duration-float(audio['duration']))) > .12:
        flags.append('stream boundary mismatch')
    run = decode(path, ['-xerror','-vf','scale=320:-2,blackdetect=d=0.5,freezedetect=n=-55dB:d=2',
                        '-af','silencedetect=n=-55dB:d=3','-f','null','-'])
    events = re.findall(r'(?:black_start|freeze_start|silence_start):\s*[\d.]+',
                        run.stderr.decode('utf8','replace'))
    return dict(video=video['codec_name'],audio=audio['codec_name'],size=[video['width'],video['height']],
                fps=round(fps,3),seconds=duration,audio_seconds=float(audio['duration']),
                start_delta=round(delta,3),review=flags+events[:20],events=len(events))


def main():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest='cmd', required=True)
    commands.add_parser('prefs').add_argument('changes', nargs='*')
    commands.add_parser('analyze').add_argument('file', type=Path)
    qc = commands.add_parser('check')
    qc.add_argument('file', type=Path)
    qc.add_argument('--seconds', type=float)
    args = parser.parse_args()
    if args.cmd == 'prefs':
        return preferences(args.changes)
    path = args.file.resolve(strict=True)
    if not path.is_file() or path.suffix.lower() not in {
            '.mp3','.m4a','.flac','.opus','.wav','.ogg','.aac','.mp4'}:
        raise ValueError('Expected a local audio file or MP4')
    return analyze(path) if args.cmd == 'analyze' else check(path, args.seconds)


if __name__ == '__main__':
    try:
        print(json.dumps(main()))
    except (OSError, ValueError, subprocess.SubprocessError, KeyError, ZeroDivisionError) as exc:
        print(json.dumps(dict(error=str(exc))))
        sys.exit(1)
