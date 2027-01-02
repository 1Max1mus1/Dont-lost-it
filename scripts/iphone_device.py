"""Build an unsigned iPhoneOS test IPA on macOS, or verify it on any host."""
import argparse
import hashlib
from pathlib import Path
import plistlib
import struct
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP = "DontLoseIt.app"
PREFIX = "Payload/" + APP + "/"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def verify(file):
    with zipfile.ZipFile(file) as z:
        require(z.testzip() is None, "corrupt IPA")
        names = z.namelist()
        require(len(names) == len(set(names)), "duplicate paths")
        require(all(n.startswith(PREFIX) and ".." not in n.split("/") for n in names), "unexpected path")
        require(not any("_CodeSignature" in n or n.endswith(".mobileprovision") for n in names),
                "expected an unsigned application")
        info = plistlib.loads(z.read(PREFIX + "Info.plist"))
        require(info["CFBundleSupportedPlatforms"] == ["iPhoneOS"], "simulator build")
        require(info["CFBundleDisplayName"] == "一样不落" and info["CFBundleExecutable"] == "DontLoseIt",
                "incorrect target")
        for key in ("NSCameraUsageDescription", "NSPhotoLibraryUsageDescription"):
            require(info.get(key), "missing " + key)
        data = z.read(PREFIX + "DontLoseIt")
        require(struct.unpack_from("<II", data) == (0xfeedfacf, 0x0100000c), "expected thin arm64")
        # Validate the binary itself (LC_BUILD_VERSION platform 2 is iOS).
        offset, platform = 32, None
        for _ in range(struct.unpack_from("<I", data, 16)[0]):
            cmd, length = struct.unpack_from("<II", data, offset)
            require(length >= 8 and offset + length <= len(data), "invalid load command")
            if cmd == 0x32:
                platform = struct.unpack_from("<I", data, offset + 8)[0]
            require(cmd != 0x1d, "unexpected code signature")
            offset += length
        require(platform == 2, "binary is not iPhoneOS")
        app = ROOT / "app"
        assets = {p.relative_to(ROOT).as_posix() for p in app.rglob("*") if p.is_file()}
        bundle = {n[len(PREFIX):] for n in names if n.startswith(PREFIX + "app/")}
        require(bundle == assets and not {"app/desk.png", "app/photo-tour.js"} & bundle, "asset list differs")
        for name in sorted(assets):
            actual = z.read(PREFIX + name)
            source = (ROOT / name).read_bytes()
            if name.endswith((".html", ".txt", ".js", ".css", ".svg")):
                actual, source = (v.replace(b"\r\n", b"\n") for v in (actual, source))
            require(actual == source, "changed resource " + name)
        print(info["CFBundleDisplayName"], info["CFBundleShortVersionString"], info["CFBundleVersion"],
              "iPhoneOS arm64", info["MinimumOSVersion"], "unsigned", len(bundle), "assets")
        print("SHA256", hashlib.sha256(file.read_bytes()).hexdigest())


def build(output):
    output.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["xcodebuild", "-quiet", "-project", str(ROOT / "DontLoseIt.xcodeproj"),
                        "-scheme", "DontLoseIt", "-configuration", "Release", "-destination",
                        "generic/platform=iOS", "-derivedDataPath", tmp, "ARCHS=arm64",
                        "CODE_SIGNING_ALLOWED=NO", "CODE_SIGNING_REQUIRED=NO", "CODE_SIGN_IDENTITY=",
                        "COMPRESS_PNG_FILES=NO", "build"], cwd=ROOT, check=True)
        app = Path(tmp) / "Build/Products/Release-iphoneos" / APP
        file = output / "DontLoseIt-unsigned.ipa"
        with zipfile.ZipFile(file, "x", compression=zipfile.ZIP_DEFLATED) as archive:
            for entry in sorted(app.rglob("*")):
                if entry.is_file():
                    archive.write(entry, PREFIX + entry.relative_to(app).as_posix())
        verify(file)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--build", type=Path, metavar="NEW_DIRECTORY")
    group.add_argument("--verify", type=Path, metavar="IPA")
    args = parser.parse_args()
    if args.build:
        build(args.build)
    else:
        verify(args.verify)
