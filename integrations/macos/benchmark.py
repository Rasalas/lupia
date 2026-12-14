"""Measure and verify a single Finder window across selection changes."""
import argparse
import json
import selectors
import subprocess
import time
from pathlib import Path


def select_file(child, sample, warmup):
    start = time.monotonic()
    child.stdin.write(json.dumps({"path": str(sample.resolve(strict=True))}).encode() + b"\n")
    with selectors.DefaultSelector() as selector:
        selector.register(child.stdout, selectors.EVENT_READ)
        while selector.select(timeout=15):
            stage = child.stdout.readline().strip()
            elapsed = round((time.monotonic() - start) * 1000)
            if not stage:
                raise RuntimeError("The preview exited before drawing the sample")
            if stage in (b"shown", b"painted"):
                print(f"{warmup} {sample.name}, {stage.decode()} after {elapsed} ms", flush=True)
            if stage == b"painted":
                return
        raise TimeoutError("No preview frame within 15 seconds")


def measure(app: Path, warmup: float, follow: bool) -> None:
    program = app / "Contents/Helpers/Lupia Preview.app/Contents/MacOS/LupiaPreview"
    if (app / "Contents/MacOS/lupia").is_file():
        program = app / "Contents/MacOS/lupia"
        app = app / "Contents/Library/LoginItems/Lupia im Finder.app"
    sample = app / "Contents/Resources/Mondsee.pdf"
    with subprocess.Popen([program, "--finder-preview"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, bufsize=0) as child:
        try:
            time.sleep(warmup)
            select_file(child, sample, f"{warmup:g}s warmup")
            if follow:
                examples = Path(__file__).resolve().parents[2] / "examples"
                select_file(child, examples / "04 QR-Code.png", "next")
                child.stdin.write(b'{"path":""}\n')
                time.sleep(0.25)
                select_file(child, examples / "03 Formular.pdf", "after clearing")
                select_file(child, sample, "back")
            child.stdin.close()
            if child.wait(timeout=5) != 0:
                raise RuntimeError("Viewer failed to close cleanly")
        finally:
            if child.poll() is None:
                child.terminate()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("helper", type=Path)
    parser.add_argument("seconds", type=float, nargs="+")
    parser.add_argument("--follow", action="store_true")
    args = parser.parse_args()
    for seconds in args.seconds:
        measure(args.helper, max(0, seconds), args.follow)
