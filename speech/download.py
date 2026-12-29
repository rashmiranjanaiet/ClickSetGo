"""Fetch only Voxline's pinned MLX weights, with resumable large files."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import subprocess

MODEL = 'mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-4bit'
REVISION = 'f35faf19b0cc2160865af64ecf0f22f83d335135'
ROOT = Path(__file__).resolve().parents[1] / '.data' / MODEL.split('/')[-1]


def download(item):
    name = item['rfilename']
    if not name.endswith(('.json', '.txt', '.safetensors')):
        return
    target = (ROOT / name).resolve()
    if not target.is_relative_to(ROOT):
        raise ValueError(name)
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size == item['size']:
        return
    temp = target.with_name(target.name + '.part')
    if not temp.exists() or temp.stat().st_size != item['size']:
        subprocess.run(['curl', '--fail', '--silent', '--show-error', '--location',
                        '--retry', '4', '--continue-at', '-', '--output', str(temp),
                        f'https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}'], check=True)
    if temp.stat().st_size != item['size']:
        raise ValueError(f'Incomplete file: {name}')
    if 'lfs' in item:
        with temp.open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != item['lfs']['sha256']:
                temp.unlink()
                raise ValueError(f'Checksum mismatch: {name}')
    temp.replace(target)
    print(name, 'ready', flush=True)


if __name__ == '__main__':
    source = f'https://huggingface.co/api/models/{MODEL}/revision/{REVISION}?blobs=true'
    manifest = json.loads(subprocess.check_output(['curl', '-fsSL', '--retry', '3', source]))
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(download, manifest['siblings']))
