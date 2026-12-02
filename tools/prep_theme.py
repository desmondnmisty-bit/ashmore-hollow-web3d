#!/usr/bin/env python3
"""Prepare the Suno "ASHMORE HOLLOW" town theme and the extra "Hollow Oak Step" slices.

  python3 tools/prep_theme.py <theme.mp3> <hollow_oak_step.mp3> [--godot /workspace/ashmore-hollow-godot]

Outputs (web: ogg + mp3 fallback, same dirs/names as the rest of the audio pipeline):
  public/audio/music/AH_MUS_ashmore_hollow_theme_v001.{ogg,mp3}       full arc, played once (calm rotation)
  public/audio/music/AH_MUS_ashmore_hollow_theme_loop_v001.{ogg,mp3}  intro + 8.46 s body with the tail
                                                                      cross-faded into the head (title loop)
  public/audio/sfx/AH_SFX_footstep_hollow_oak_18..22.{ogg,mp3}        extra steps sliced from the new take
Needs ffmpeg + numpy. Loop points come from a beat grid measured on the track (113.5 BPM, beat 0.5285 s).
"""
import subprocess, sys, os, numpy as np, tempfile, json

SR = 48000
T, P = 0.5285, 0.24            # measured beat length and phase (s)
LOOP_START = P + 12 * T        # 6.582 s  (start of the "day work" body)
LOOP_BEATS = 16                # 4 bars, 8.456 s
LOOP_END = LOOP_START + LOOP_BEATS * T
XFADE = 2 * T                  # 1.057 s equal-power cross-fade baked into the loop tail
STEP_ONSETS = [0.418, 0.718, 1.041, 1.439, 3.477]   # clean steps in the 4.8 s take (the 2.3 s scuff is skipped)

def pcm(path, ch, sr=SR):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', str(ch), '-ar', str(sr), '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float64).reshape(-1, ch) / 32768

def enc(x, sr, out_base, ogg_args, mp3_args):
    with tempfile.NamedTemporaryFile(suffix='.wav') as f:
        x16 = (np.clip(x, -1, 1) * 32767).astype('<i2')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', str(x.shape[1]), '-i', '-', f.name], input=x16.tobytes(), check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f.name, '-vn', '-map_metadata', '-1', *ogg_args, out_base + '.ogg'], check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f.name, '-vn', '-map_metadata', '-1', *mp3_args, out_base + '.mp3'], check=True)

def main():
    theme, step = sys.argv[1], sys.argv[2]
    godot = sys.argv[sys.argv.index('--godot') + 1] if '--godot' in sys.argv else None
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    mus, sfx = f'{root}/public/audio/music', f'{root}/public/audio/sfx'
    OGG = ['-c:a', 'libvorbis', '-q:a', '1.5']; MP3 = ['-c:a', 'libmp3lame', '-b:a', '96k']

    x = pcm(theme, 2)
    n = len(x); print('theme', n / SR, 's')
    # 1. full arc: untouched except a 0.3 s fade at the very end (file already decays to about -52 dB there)
    full = x.copy(); fl = int(0.3 * SR); full[-fl:] *= np.linspace(1, 0, fl)[:, None]
    enc(full, SR, f'{mus}/AH_MUS_ashmore_hollow_theme_v001', OGG, MP3)
    # 2. loop file: [0, LOOP_END + 0.3 s]; last XFADE seconds before LOOP_END blend into the audio before LOOP_START
    a, b, xf = int(round(LOOP_START * SR)), int(round(LOOP_END * SR)), int(round(XFADE * SR))
    loop = x[:b + int(0.3 * SR)].copy()
    u = np.linspace(0, 1, xf, endpoint=False)[:, None]
    loop[b - xf:b] = x[b - xf:b] * np.cos(u * np.pi / 2) + x[a - xf:a] * np.sin(u * np.pi / 2)
    enc(loop, SR, f'{mus}/AH_MUS_ashmore_hollow_theme_loop_v001', OGG, MP3)
    print('loop', LOOP_START, LOOP_END, 'xfade', XFADE)

    # 3. extra steps, same format as clips 01..17 (44.1 kHz mono, -3 dBFS peak, onset at 22 ms, 0.44 s max, short fade-out)
    s = pcm(step, 1, 44100)[:, 0]; sr = 44100
    for i, t in enumerate(STEP_ONSETS):
        start = int((t - 0.022) * sr)
        end = start + int(0.44 * sr)
        if i + 1 < len(STEP_ONSETS): end = min(end, int((STEP_ONSETS[i + 1] - 0.012) * sr))
        c = s[start:end].copy(); fo = int(0.02 * sr); c[-fo:] *= np.linspace(1, 0, fo)
        c *= 10 ** (-3 / 20) / np.abs(c).max()
        name = f'{sfx}/AH_SFX_footstep_hollow_oak_{18 + i}'
        enc(c[:, None], sr, name, ['-c:a', 'libvorbis', '-b:a', '96k'], ['-c:a', 'libmp3lame', '-b:a', '64k'])
        if godot: subprocess.run(['cp', name + '.ogg', f'{godot}/assets/audio/sfx/'], check=True)
        print('step', 18 + i, round((end - start) / sr, 3), 's')

main()
