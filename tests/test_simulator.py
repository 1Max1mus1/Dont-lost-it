"""Offline validation of the simulator driver. No Apple runtime needed."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import ios_simulator as driver
from scripts import iphone_gallery as gallery


class DriverTests(unittest.TestCase):
    def test_match_sdk(self):
        older = "com.apple.CoreSimulator.SimRuntime.iOS-18-5"
        newer = "com.apple.CoreSimulator.SimRuntime.iOS-26-2"
        devices = {
            older: [{"name": "iPhone 16 Pro", "deviceTypeIdentifier": "a"}],
            newer: [{"name": "iPhone 17 Pro", "deviceTypeIdentifier": "b"},
                    {"name": "iPad Air", "deviceTypeIdentifier": "c"}],
        }
        self.assertEqual(driver.choose(devices, (18, 5)), ("iPhone 16 Pro", "a", older))
        self.assertEqual(driver.choose(devices, (26, 2)), ("iPhone 17 Pro", "b", newer))
        with self.assertRaises(RuntimeError):
            driver.choose({}, (18, 5))

    def test_draft_is_synthetic_and_cannot_overwrite(self):
        with TemporaryDirectory() as tmp, patch.object(driver, "sim", return_value=tmp):
            driver.seed("fake")
            path = Path(tmp, "Library/Application Support/LocalJournal/journal.json")
            state = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(len(state["draft"]), 3)
            self.assertEqual(sum(x["important"] for x in state["draft"]), 1)
            self.assertTrue(all("source" not in x for x in state["draft"]))
            stickers = {x.get("sticker", "") for x in state["draft"]}
            self.assertEqual(len(stickers), 3)
            self.assertTrue(all(s.startswith("data:image/png;base64,iVBOR") for s in stickers))
            self.assertIsNone(state["current"])
            with self.assertRaises(FileExistsError):
                driver.seed("fake")

    def test_export_names_and_commit_check(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            exports = root / "attachments"
            exports.mkdir()
            (root / "environment.json").write_text(json.dumps({"commit":"abc"}))
            attachment = {"suggestedHumanReadableName":"03-guard_1.png", "exportedFileName":"abc.png"}
            (exports / "manifest.json").write_text(json.dumps([{"attachments":[attachment]}]))
            (exports / "abc.png").touch()
            self.assertEqual(gallery.collect(root), {"03-guard":exports / "abc.png"})
            with self.assertRaises(ValueError):
                gallery.render(root, root / "gallery", {"headSha":"unexpected"})


if __name__ == "__main__":
    unittest.main()
