"""Build the real app and photograph a disposable iPhone Simulator."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = "org.example.trial.DontLoseIt"


def read(*cmd):
    return subprocess.check_output(cmd, cwd=ROOT, encoding='utf-8').strip()


def sim(*args):
    return read("xcrun", "simctl", *args)


def choose(devices, sdk):
    options = []
    for runtime, models in devices.items():
        if ".iOS-" not in runtime:
            continue
        version = tuple(map(int, runtime.split(".iOS-")[1].split("-")))
        for model in models:
            if version >= (17,) and model["name"].startswith("iPhone"):
                priority = model["name"] in ("iPhone 16 Pro", "iPhone 17 Pro")
                options.append((version <= sdk, version, priority, model["name"], model["deviceTypeIdentifier"], runtime))
    if not options:
        raise RuntimeError("Install an iOS 17+ iPhone Simulator runtime in Xcode.")
    return max(options)[-3:]


def seed(device):
    # Use only cutouts from the synthetic test scene, never source photos.
    draft = read("node", "-e", """
        const {empty,apply} = require('./app/core');
        const state = empty();
        const fs = require('node:fs');
        const items = [['笔记本','notebook'],['耳机','headphones'],['学生证','card']];
        items.forEach(([name, file], i) => {
            const png = fs.readFileSync('./tests/fixtures/stickers/' + file + '.png');
            const sticker = 'data:image/png;base64,' + png.toString('base64');
            apply(state, {kind:'add', item:{id:'test-'+i,name,sticker,important:i===2}});
        });
        console.log(JSON.stringify(state));
    """)
    container = Path(sim("get_app_container", device, BUNDLE, "data"))
    journal = container / "Library/Application Support/LocalJournal/journal.json"
    journal.parent.mkdir(parents=True, exist_ok=True)
    with journal.open("x", encoding="utf-8") as stream:
        stream.write(draft)
    return {x["id"]: x["sticker"] for x in json.loads(draft)["draft"]}


def launch(device, out):
    # Wait for the native ready message. First boot on a shared Mac can be slow.
    marker = Path(sim("get_app_container", device, BUNDLE, "data")) / "tmp/journal-ready"
    for attempt in range(2):
        process = subprocess.Popen(["xcrun", "simctl", "launch", "--console",
                                    "--terminate-running-process", device, BUNDLE, "--wait-for-journal"])
        for _ in range(90):
            if process.poll() is not None:
                print(f"Launch process exited early ({process.returncode})")
                break
            if marker.is_file():
                time.sleep(2)
                sim("io", device, "screenshot", str(out / "00-launch.png"))
                sim("terminate", device, BUNDLE)
                process.wait(timeout=30)
                return
            time.sleep(1)
        sim("io", device, "screenshot", str(out / f"startup-timeout-{attempt}.png"))
    raise RuntimeError("WebKit did not acknowledge the initial journal render")


def run(out, work):
    out.mkdir(parents=True, exist_ok=False)
    sdk = tuple(map(int, read("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version").split(".")))
    name, kind, runtime = choose(json.loads(sim("list", "devices", "available", "-j"))["devices"], sdk)
    metadata = dict(model=name, runtime=runtime, xcode=read("xcodebuild", "-version"),
                    commit=read("git", "rev-parse", "HEAD"))
    print(metadata)
    (out / "environment.json").write_text(json.dumps(metadata, indent=2))
    device = sim("create", "Journal CI", kind, runtime)
    try:
        args = ["xcodebuild", "-quiet", "-project", "DontLoseIt.xcodeproj",
                "-scheme", "DontLoseIt", "-configuration", "Debug",
                "-destination", "platform=iOS Simulator,id=" + device, "-derivedDataPath", str(work)]
        # Xcode 16.4 can link an absent Swift WebKit overlay on Simulator 18.5.
        # This override is restricted to the affected simulator pair, never the app target.
        if sdk == (18, 5) and runtime.endswith(".iOS-18-5"):
            args.append("IPHONEOS_DEPLOYMENT_TARGET=18.5")
        subprocess.run([*args, "build"], cwd=ROOT, check=True)
        bundle = work / "Build/Products/Debug-iphonesimulator/DontLoseIt.app"
        if not (bundle / "app/index.html").is_file():
            raise FileNotFoundError("Missing app folder in built application")
        print("App built. Starting", name, runtime, flush=True)
        sim("bootstatus", device, "-b")
        sim("install", device, str(bundle))
        launch(device, out)
        expected = seed(device)
        result = work.parent / "Journal.xcresult"
        tests = subprocess.run([*args, "-parallel-testing-enabled", "NO",
                                "-resultBundlePath", str(result), "test"], cwd=ROOT)
        if result.exists():
            if tests.returncode:
                print(read("xcrun", "xcresulttool", "get", "test-results", "summary",
                           "--path", str(result))[:3000])
            exported = work.parent / "exported"
            read("xcrun", "xcresulttool", "export", "attachments",
                 "--path", str(result), "--output-path", str(exported))
            shutil.copytree(exported, out / "attachments")
        tests.check_returncode()
        saved = json.loads(Path(sim("get_app_container", device, BUNDLE, "data"),
                                "Library/Application Support/LocalJournal/journal.json").read_text())
        if saved["current"] or not saved["history"][0]["returned"] or len(saved["items"]) != 3:
            raise RuntimeError("UI finished without saving a complete journal")
        for items in (saved["items"], saved["history"][0]["items"]):
            if {x["id"]: x.get("sticker") for x in items} != expected:
                raise RuntimeError("Saved sticker missing or attached to the wrong item")
        print("Verified 3 sticker identities in the library and completed journal on disk.")
    except Exception:
        for report in sorted((Path.home() / "Library/Logs/DiagnosticReports").glob("DontLoseIt*.ips"))[-2:]:
            print(report.name, report.read_text(errors="replace")[:4600])
        subprocess.run(["xcrun", "simctl", "spawn", device, "log", "show", "--last", "2m",
                        "--style", "compact", "--predicate",
                        'process == "DontLoseIt" AND messageType IN {"Error","Fault"}'],
                       check=False, timeout=45)
        raise
    finally:
        subprocess.run(["xcrun", "simctl", "shutdown", device], check=False)
        sim("delete", device)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(sys.argv[1]).resolve(), Path(tmp) / "BuildData")
