"""Download the named GitHub run's original Simulator screenshots into a local gallery."""
import argparse
import html
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

SCREENS = {
    "00-launch": "首页",
    "00a-draft": "继续整理草稿",
    "01-list": "清单确认",
    "02-confirm": "开始前确认",
    "03-guard": "正在守护",
    "04-away": "暂离",
    "04b-relaunch": "重启后恢复暂离",
    "05-check": "离场核对",
    "06-journal": "今日手账",
    "07-preview": "分享预览",
    "08-library": "物品栏",
    "98-slow-start": "启动超时诊断",
    "99-failure": "测试中断时的界面",
}


def collect(folder):
    shots = {}
    if (folder / "00-launch.png").is_file():
        shots["00-launch"] = folder / "00-launch.png"
    export = folder / "attachments"
    manifest = export / "manifest.json"
    if manifest.is_file():
        for case in json.loads(manifest.read_text(encoding="utf-8")):
            for entry in case.get("attachments", []):
                name = entry.get("suggestedHumanReadableName", "")
                file = export / Path(entry["exportedFileName"]).name
                for key in SCREENS:
                    if name.startswith(key) and file.is_file():
                        shots[key] = file
    return shots


def render(folder, output, run):
    meta = json.loads((folder / "environment.json").read_text(encoding="utf-8"))
    if run["headSha"] != meta["commit"]:
        raise ValueError("Artifact and requested commit differ")
    shots = collect(folder)
    if not shots:
        raise ValueError("Run contains no screenshots")
    output.mkdir(parents=True, exist_ok=False)
    cards = []
    for key, title in SCREENS.items():
        if key not in shots:
            continue
        source = shots[key]
        with source.open("rb") as stream:
            magic = stream.read(8)
        if magic == b"\x89PNG\r\n\x1a\n":
            suffix = ".png"
        elif magic.startswith(b"\xff\xd8\xff"):
            suffix = ".jpg"
        else:
            raise ValueError("Unknown screenshot format")
        name = key + suffix
        shutil.copyfile(source, output / name)
        cards.append(f'<a href="{name}"><img src="{name}" alt="{title}">{title}</a>')
    meta.update(run=run["url"], conclusion=run["conclusion"], screens=list(shots))
    (output / "environment.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    device = html.escape(meta["model"] + " · " + meta["runtime"].split(".")[-1].replace("-", ".").replace("iOS.", "iOS "))
    version = html.escape(meta["xcode"].splitlines()[0])
    status = html.escape(run["conclusion"])
    report = f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>随身手账 · iOS 模拟器截图</title>
<style>
body{{background:#faf7ed;color:#342f25;max-width:1180px;margin:40px auto;padding:0 5%;font:16px/1.6 system-ui}}
h1{{font-size:clamp(22px,4vw,34px);margin-bottom:4px}}a{{color:#355340;text-underline-offset:4px}}
main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,285px),1fr));gap:34px 26px;margin-top:32px}}
main a{{text-align:center;text-decoration:none}}img{{display:block;width:100%;margin-bottom:10px;box-shadow:0 3px 16px #44392c1f}}
</style><h1>随身手账 · iOS 模拟器截图</h1>{device} · {version} ·
<a href="{html.escape(run["url"], quote=True)}">{html.escape(meta["commit"][:7])} · {status}</a>
<p>点击画面查看原图。首页为首次启动，流程使用示例物品和手动核对。贴纸由测试草稿提供，未测试手机端抠图。</p>
<main>{''.join(cards)}</main></html>"""
    (output / "index.html").write_text(report, encoding="utf-8")
    print(f"{len(cards)} original screenshots: {output / 'index.html'}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run_id", type=int)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    run = json.loads(subprocess.check_output([
        "gh", "run", "view", str(args.run_id), "--json", "headSha,url,conclusion"
    ]))
    if not re.fullmatch("[0-9a-f]{40}", run["headSha"]):
        raise ValueError("Invalid revision")
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["gh", "run", "download", str(args.run_id), "-n",
                        "iPhone-" + run["headSha"], "-D", tmp], check=True)
        render(Path(tmp), args.output, run)


if __name__ == "__main__":
    main()
