"""
Takes the menus' pictures of the band, still and moving, from the figures in apps/web/public/players.

    pnpm dev
    uvx --with playwright --with pillow python tools/stage/players/pictures.py [name ...] [--url http://localhost:5173]

Drives the page at /#pictures (apps/web/src/debug/BandPictures.ts) in the Chrome that is installed and writes
packages/brand/band/<name>.webp and its loop, packages/brand/band/live/<name>.webp. A loop begins in the still's pose.
"""
import argparse
import base64
import io
import os

from PIL import Image
from playwright.sync_api import sync_playwright

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../packages/brand/band')
# width of the still, width of the loop, frames, and how long each is on, ms (two beats a second)
SIZES = {
    'lead': (1200, 800, 48, 42),
    'bass': (1200, 800, 48, 42),
    'vocals': (1200, 800, 96, 42),
    'drums': (1500, 1000, 48, 42),
    'duo': (1200, 800, 48, 83),
    'band': (1900, 1200, 48, 83),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*')
    ap.add_argument('--url', default='http://localhost:5173')
    args = ap.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome', args=['--enable-gpu', '--ignore-gpu-blocklist'])
        page = browser.new_page()
        page.goto(args.url + '/#pictures')
        page.wait_for_function("document.title === 'pictures ready'")

        def shoot(name, frame, frames, width):
            data = page.evaluate('([n, f, c, w]) => __shoot(n, f, c, w)', [name, frame, frames, width])
            return Image.open(io.BytesIO(base64.b64decode(data.split(',')[1]))).convert('RGBA')

        for name in args.names or SIZES:
            still, width, frames, ms = SIZES[name]
            shoot(name, 0, frames, still).save(f'{OUT}/{name}.webp', quality=90, method=6)
            loop = [shoot(name, i, frames, width) for i in range(frames)]
            path = f'{OUT}/live/{name}.webp'
            loop[0].save(path, save_all=True, append_images=loop[1:], duration=ms, loop=0, quality=60, method=4, minimize_size=False)
            print(name, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB still,', os.path.getsize(path) // 1024, 'KB loop')
        browser.close()


main()
