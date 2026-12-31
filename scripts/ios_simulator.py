"""Build the real app and photograph a disposable iPhone Simulator."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = "org.example.trial.DontLoseIt"


def read(*cmd):
    return subprocess.check_output(cmd, cwd=ROOT, text=True).strip()


def sim(*args):
    return read("xcrun", "simctl", *args)


def choose(devices):
    options = []
    for runtime, models in devices.items():
        if ".iOS-" not in runtime:
            continue
        version = tuple(map(int, runtime.split(".iOS-")[1].split("-")))
        for model in models:
            if version >= (17,) and model["name"].startswith("iPhone"):
                priority = model["name"] in ("iPhone 16 Pro", "iPhone 17 Pro")
                options.append((version, priority, model["name"], model["deviceTypeIdentifier"], runtime))
    if not options:
        raise RuntimeError("Install an iOS 17+ iPhone Simulator runtime in Xcode.")
    return max(options)[2:]


def run(out, work):
    out.mkdir(parents=True, exist_ok=False)
    name, kind, runtime = choose(json.loads(sim("list", "devices", "available", "-j"))["devices"])
    metadata = dict(model=name, runtime=runtime, xcode=read("xcodebuild", "-version"),
                    commit=read("git", "rev-parse", "HEAD"))
    print(metadata)
    (out / "environment.json").write_text(json.dumps(metadata, indent=2))
    device = sim("create", "Journal CI", kind, runtime)
    try:
        sim("boot", device)
        args = ["xcodebuild", "-quiet", "-project", "DontLoseIt.xcodeproj",
                "-scheme", "DontLoseIt", "-configuration", "Debug",
                "-destination", "platform=iOS Simulator,id=" + device, "-derivedDataPath", str(work)]
        subprocess.run([*args, "build"], cwd=ROOT, check=True)
        sim("bootstatus", device, "-b")
        sim("install", device, str(work / "Build/Products/Debug-iphonesimulator/DontLoseIt.app"))
        print(sim("launch", device, BUNDLE))
        time.sleep(8)
        sim("io", device, "screenshot", str(out / "00-launch.png"))
        sim("terminate", device, BUNDLE)
    finally:
        subprocess.run(["xcrun", "simctl", "shutdown", device], check=False)
        sim("delete", device)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(sys.argv[1]).resolve(), Path(tmp))
