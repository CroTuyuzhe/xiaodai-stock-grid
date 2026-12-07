import contextlib
import hashlib
import io
import json
import runpy
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'archive.py'


class ArchiveTests(unittest.TestCase):
    def test_archive_hash_is_streamed_and_matches_zip(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'scripts').mkdir()
            shutil.copyfile(SCRIPT, root / 'scripts' / 'archive.py')
            (root / 'package.json').write_text('{"version":"0.0.0"}', encoding='utf-8')
            (root / '验证记录.md').write_text('Synthetic release', encoding='utf-8')
            release = root / 'release' / 'v0.0.0' / 'XiaodaiGrid-win32-x64'
            release.mkdir(parents=True)
            (release / 'XiaodaiGrid.exe').write_bytes(b'Synthetic executable')

            original_read_bytes = Path.read_bytes

            def guard_read_bytes(path):
                if path.suffix == '.zip':
                    raise AssertionError('Archive must not be loaded into memory')
                return original_read_bytes(path)

            output = io.StringIO()
            with patch.object(Path, 'read_bytes', guard_read_bytes):
                with contextlib.redirect_stdout(output):
                    runpy.run_path(str(root / 'scripts' / 'archive.py'), run_name='__main__')

            archive = root / 'release' / 'XiaodaiGrid-v0.0.0-Windows-x64.zip'
            expected = hashlib.sha256(archive.read_bytes()).hexdigest()
            sums = (root / 'release' / 'SHA256SUMS.txt').read_text(encoding='utf-8')
            self.assertEqual(sums, f'{expected}  {archive.name}\n')
            self.assertEqual(json.loads(output.getvalue())['sha256'], expected)
            with zipfile.ZipFile(archive) as packaged:
                self.assertIsNone(packaged.testzip())
                self.assertEqual(packaged.read('小呆网格/XiaodaiGrid.exe'), b'Synthetic executable')
                self.assertEqual(packaged.read('小呆网格/验证记录.md'), b'Synthetic release')


if __name__ == '__main__':
    unittest.main()
