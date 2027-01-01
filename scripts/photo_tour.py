"""Record the live photo flow on a fresh simulator. No draft seeding."""
import json
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time

from ios_simulator import BUNDLE, ROOT, choose, read, sim


def run(out, work):
    out.mkdir(parents=True, exist_ok=False)
    sdk = tuple(map(int, read("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version").split(".")))
    name, kind, runtime = choose(json.loads(sim("list", "devices", "available", "-j"))["devices"], sdk)
    info = dict(model=name, runtime=runtime, xcode=read("xcodebuild", "-version"), commit=read("git","rev-parse","HEAD"))
    print(info)
    (out / "environment.json").write_text(json.dumps(info))
    # Keep fixture and driver out of the ordinary app bundle and source tree.
    for folder in ("app", "ios", "DontLoseIt.xcodeproj", "spikes/image-segmentation/ios"):
        shutil.copytree(ROOT / folder, work / folder, ignore=shutil.ignore_patterns("xcuserdata", "private"))
    for file in ("photo-tour.js", "fixtures/desk.png"):
        shutil.copyfile(ROOT / "tests" / file, work / "app" / Path(file).name)
    device = sim("create", "Journal Photo", kind, runtime)
    try:
        args = ["xcodebuild", "-quiet", "-project", "DontLoseIt.xcodeproj", "-scheme", "DontLoseIt",
                "-configuration", "Debug", "-destination", "platform=iOS Simulator,id="+device,
                "-derivedDataPath", str(work / "BuildData"), "build"]
        subprocess.run(args, cwd=work, check=True)
        bundle = work / "BuildData/Build/Products/Debug-iphonesimulator/DontLoseIt.app"
        if not (bundle / "app/photo-tour.js").exists():
            raise RuntimeError("Test driver is missing from recording build")
        sim("bootstatus",device,"-b")
        sim("install",device,str(bundle))
        container = Path(sim("get_app_container", device, BUNDLE, "data"))
        tmp = container / "tmp"
        finish = tmp / "tour-finish"
        phase = tmp / "tour-phase"
        for attempt in range(2):
            sim("launch","--terminate-running-process",device,BUNDLE,"--photo-tour")
            for _ in range(120):
                if (tmp / "tour-ready").is_file():
                    break
                time.sleep(.75)
            else:
                sim("io",device,"screenshot",str(out / f"boot-{attempt}.png"))
                continue
            break
        else:
            raise RuntimeError("No launch marker")
        print("Recording", name)
        movie = out / "photo-journal.mp4"
        recorder = subprocess.Popen(["xcrun","simctl","io",device,"recordVideo","--codec=h264",str(movie)])
        seen = set()
        try:
            deadline = time.monotonic()+150
            while not finish.exists() and time.monotonic()<deadline:
                if phase.is_file():
                    key = phase.read_text()
                    if key in ("outlines","pieces","review","guard","page") and key not in seen:
                        print("Reached",key)
                        sim("io",device,"screenshot",str(out / (key+".png")))
                        seen.add(key)
                time.sleep(.15)
            sim("io",device,"screenshot",str(out/"end.png"))
        finally:
            if recorder.poll() is None:
                recorder.send_signal(signal.SIGINT)
            recorder.wait(timeout=50)
        if not finish.exists():
            raise RuntimeError("Recording timed out")
        result = finish.read_text()
        print(result[:500])
        (out / "result.txt").write_text(result[:500])
        if not result.startswith("ok ") or not movie.is_file() or movie.stat().st_size<50000:
            raise RuntimeError("Photo flow or video failed")
        saved = json.loads((container / "Library/Application Support/LocalJournal/journal.json").read_text())
        history = saved["history"][0]
        items = history["items"]
        if (saved["current"] or not history["returned"] or len(items)!=3
                or not items[-1]["important"] or len({x["sticker"] for x in items})!=3
                or any("source" in x or "crop" in x or "point" in x for x in items)):
            raise RuntimeError("Photo flow did not persist three distinct cutouts or clear scene evidence")
        print("Verified completed session, distinct stickers and source disposal.")
    finally:
        subprocess.run(["xcrun","simctl","shutdown",device],check=False)
        sim("delete", device)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(sys.argv[1]).resolve(),Path(tmp))
