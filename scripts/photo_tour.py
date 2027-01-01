"""Record the live photo flow on a fresh simulator. No draft seeding."""

import json
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time

from ios_simulator import BUNDLE, ROOT, choose, read, sim


def record(device, tmp, out):
    movie = out / "photo-journal.mp4"
    ready = threading.Event()
    recorder = subprocess.Popen(
        ["xcrun", "simctl", "io", device, "recordVideo", "--codec=h264", str(movie)],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )

    def monitor():
        for line in recorder.stdout:
            print(line.rstrip(), flush=True)
            if "recording started" in line.lower():
                ready.set()

    watcher = threading.Thread(target=monitor, daemon=True)
    watcher.start()
    try:
        for _ in range(240):
            if ready.wait(0.5):
                break
            if recorder.poll() is not None:
                raise RuntimeError("Video recorder stopped before start")
        if not ready.is_set():
            raise RuntimeError("No recording start acknowledgement")
        # simctl may need tens of seconds to start. Never start UI actions
        # before its acknowledgement or issue competing simctl screenshots.
        (tmp / "tour-recording").touch()
        started = time.monotonic()
        seen = {}
        phase = tmp / "tour-phase"
        finish = tmp / "tour-finish"
        while not finish.exists() and time.monotonic() - started < 180:
            if phase.is_file():
                key = phase.read_text()
                if key not in seen:
                    seen[key] = round(time.monotonic() - started, 2)
                    print("Reached", key, seen[key], flush=True)
            time.sleep(0.1)
        (out / "timings.json").write_text(json.dumps(seen))
        time.sleep(1)
    finally:
        if recorder.poll() is None:
            recorder.send_signal(signal.SIGINT)
        recorder.wait(timeout=90)
        watcher.join(timeout=5)
    if not finish.exists():
        raise RuntimeError("Recording timed out")
    result = finish.read_text()
    print(result[:500])
    (out / "result.txt").write_text(result[:500])
    if (
        not result.startswith("ok ")
        or not movie.is_file()
        or movie.stat().st_size < 50000
    ):
        raise RuntimeError("Photo flow or video failed")
    stages = ["handwriting", "outlines", "pieces", "review", "guard", "checklist",
              "page", "cover", "previous", "today", "week"]
    if [key for key in seen if key in stages] != stages:
        raise RuntimeError("Missing photo stages")


def run(out, work):
    out.mkdir(parents=True, exist_ok=False)
    sdk = tuple(
        map(
            int,
            read("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version").split("."),
        )
    )
    name, kind, runtime = choose(
        json.loads(sim("list", "devices", "available", "-j"))["devices"], sdk
    )
    info = dict(
        model=name,
        runtime=runtime,
        xcode=read("xcodebuild", "-version"),
        commit=read("git", "rev-parse", "HEAD"),
    )
    print(info)
    (out / "environment.json").write_text(json.dumps(info))
    # Keep fixture and driver out of the ordinary app bundle and source tree.
    for folder in (
        "app",
        "ios",
        "DontLoseIt.xcodeproj",
        "spikes/image-segmentation/ios",
    ):
        shutil.copytree(
            ROOT / folder,
            work / folder,
            ignore=shutil.ignore_patterns("xcuserdata", "private"),
        )
    for file in ("photo-tour.js", "fixtures/desk.png"):
        shutil.copyfile(ROOT / "tests" / file, work / "app" / Path(file).name)
    device = sim("create", "Journal Photo", kind, runtime)
    try:
        args = [
            "xcodebuild",
            "-quiet",
            "-project",
            "DontLoseIt.xcodeproj",
            "-scheme",
            "DontLoseIt",
            "-configuration",
            "Debug",
            "-destination",
            "platform=iOS Simulator,id=" + device,
            "-derivedDataPath",
            str(work / "BuildData"),
            "build",
        ]
        subprocess.run(args, cwd=work, check=True)
        bundle = work / "BuildData/Build/Products/Debug-iphonesimulator/DontLoseIt.app"
        if not (bundle / "app/photo-tour.js").exists():
            raise RuntimeError("Test driver is missing from recording build")
        sim("bootstatus", device, "-b")
        sim("install", device, str(bundle))
        container = Path(sim("get_app_container", device, BUNDLE, "data"))
        # Two earlier dates are only for paging. Reject an existing journal.
        prior = json.loads(read("node", "tests/tour-history.cjs"))
        journal = container / "Library/Application Support/LocalJournal/journal.json"
        journal.parent.mkdir(parents=True, exist_ok=True)
        with journal.open("x", encoding="utf-8") as stream:
            json.dump(prior, stream, ensure_ascii=False)
        tmp = container / "tmp"
        for attempt in range(2):
            sim("launch", "--terminate-running-process", device, BUNDLE, "--photo-tour")
            for _ in range(120):
                if (tmp / "tour-ready").is_file():
                    break
                time.sleep(0.75)
            else:
                sim("io", device, "screenshot", str(out / f"boot-{attempt}.png"))
                continue
            break
        else:
            raise RuntimeError("No launch marker")
        print("Recording", name)
        record(device, tmp, out)
        saved = json.loads(journal.read_text(encoding="utf-8"))
        if (saved["history"][1:] != prior["history"]
                or len({s["day"] for s in saved["history"]}) != 3):
            raise RuntimeError("Unexpected changes to previous pages")
        history = saved["history"][0]
        items = history["items"]
        if (
            saved["current"]
            or not history["returned"]
            or history["place"] != "图书馆 · 窗边"
            or [x["id"] for x in items[:2]] != ["demo-0", "demo-1"]
            or len(items) != 3
            or not items[-1]["important"]
            or len({x["sticker"] for x in items}) != 3
            or any("source" in x or "crop" in x or "point" in x for x in items)
        ):
            raise RuntimeError(
                "Photo flow did not persist three distinct cutouts or clear scene evidence"
            )
        print("Verified completed session, distinct stickers and source disposal.")
    finally:
        subprocess.run(["xcrun", "simctl", "shutdown", device], check=False)
        sim("delete", device)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(sys.argv[1]).resolve(), Path(tmp))
