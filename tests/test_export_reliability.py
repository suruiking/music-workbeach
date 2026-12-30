"""Test the staged exporter without a browser or music assets."""
import os
import http.client
import threading
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.modules["ncmdump"] = None  # Exercises the ordinary-audio installation.
import mellow_agent as agent
import launch


class ExportTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        stage = root / "stage"
        stage.mkdir()
        self.video, self.project = root / "v.mp4", root / "v.mellow"
        self.pairs = [(stage / p.name, p) for p in (self.video, self.project)]
        for src, _ in self.pairs:
            src.write_bytes(src.suffix.encode())

    def test_web_startup_without_optional_formats(self):
        self.assertEqual(agent.SOURCE_AUDIO, agent.AUDIO)
        with launch.LocalServer(("127.0.0.1", 0), launch.Handler) as server, \
                patch.object(launch, "URL", "http://%s:%d/" % server.server_address):
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                for path in ("/", "/one/?new=1", "/one/library.js"):
                    conn = http.client.HTTPConnection(*server.server_address, timeout=5)
                    try:
                        conn.request("GET", path)
                        response = conn.getresponse()
                        self.assertEqual(response.status, 200)
                        self.assertGreater(len(response.read()), 100)
                    finally:
                        conn.close()
            finally:
                server.shutdown()
                thread.join(timeout=5)

    def test_pair_saved_without_overwrite(self):
        agent.publish_outputs(self.pairs)
        for src, dst in self.pairs:
            self.assertEqual(src.read_bytes(), dst.read_bytes())
        with self.assertRaises(FileExistsError):
            agent.publish_outputs(self.pairs)
        self.assertEqual(self.project.read_bytes(), b".mellow")

    def test_rollback_on_second_failure_then_retry(self):
        original = agent.publish
        def fail_second(src, dst):
            if dst == self.project:
                raise OSError("disk full")
            return original(src, dst)
        with patch.object(agent, "publish", fail_second), self.assertRaisesRegex(OSError, "disk full"):
            agent.publish_outputs(self.pairs)
        self.assertFalse(self.video.exists())
        self.assertFalse(self.project.exists())
        agent.publish_outputs(self.pairs)
        self.assertTrue(self.video.exists())

    def test_existing_project_and_empty_source_do_not_leave_video(self):
        self.project.write_bytes(b"prior")
        with self.assertRaises(FileExistsError):
            agent.publish_outputs(self.pairs)
        self.assertFalse(self.video.exists())
        self.assertEqual(self.project.read_bytes(), b"prior")
        self.project.unlink()
        self.pairs[-1][0].write_bytes(b"")
        with self.assertRaises(ValueError):
            agent.publish_outputs(self.pairs)
        self.assertFalse(self.video.exists())

    def test_rollback_preserves_concurrent_replacement(self):
        original = agent.publish
        def compete(src, dst):
            if dst == self.project:
                replacement = self.video.with_suffix(".other")
                replacement.write_bytes(b"replacement")
                os.replace(replacement, self.video)
                self.project.write_bytes(b"another project")
            return original(src, dst)
        with patch.object(agent, "publish", compete), self.assertRaises(FileExistsError):
            agent.publish_outputs(self.pairs)
        self.assertEqual(self.video.read_bytes(), b"replacement")
        self.assertEqual(self.project.read_bytes(), b"another project")

    def test_copy_failure_never_leaves_part_of_video(self):
        def disk_full(source, target):
            target.write(b"partial")
            raise OSError("disk full")
        with patch.object(agent.os, "link", side_effect=OSError("no hard links")), \
                patch.object(agent.shutil, "copyfileobj", disk_full), self.assertRaisesRegex(OSError, "disk full"):
            agent.publish(*self.pairs[0])
        self.assertFalse(self.video.exists())

    def test_copy_never_deletes_foreign_output(self):
        self.video.write_bytes(b"other")
        with patch.object(agent.os, "link", side_effect=OSError("no hard links")), self.assertRaises(FileExistsError):
            agent.publish(*self.pairs[0])
        self.assertEqual(self.video.read_bytes(), b"other")


if __name__ == "__main__":
    unittest.main()
