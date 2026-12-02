import importlib.util
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
spec=importlib.util.spec_from_file_location("cleanup_helpers",Path(__file__).with_name("native-memory-compare.py"));helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)

class CleanupTest(unittest.TestCase):
 def test_closed_test_program_and_dlls_are_reclaimed_without_evidence(self):
  with tempfile.TemporaryDirectory(prefix="pi-native-cleanup-") as directory:
   root=Path(directory);program=root/"rust-pi.exe";dll=root/"runtime.dll";log=root/"app.log";data=root/"settings.json"
   for path in [program,dll,log,data]:path.write_bytes(b"fixture")
   helpers.cleanup_test_program(SimpleNamespace(args=[str(program)],poll=lambda:0))
   self.assertFalse(program.exists());self.assertFalse(dll.exists());self.assertTrue(log.exists());self.assertTrue(data.exists())
   helpers.cleanup_test_program(SimpleNamespace(args=[str(program)],poll=lambda:0))
 def test_running_program_is_retained(self):
  with tempfile.TemporaryDirectory(prefix="pi-native-cleanup-") as directory:
   program=Path(directory)/"rust-pi.exe";program.write_bytes(b"fixture");helpers.cleanup_test_program(SimpleNamespace(args=[str(program)],poll=lambda:None));self.assertTrue(program.exists())
 def test_other_temp_program_is_retained(self):
  with tempfile.TemporaryDirectory(prefix="other-cleanup-") as directory:
   program=Path(directory)/"rust-pi.exe";program.write_bytes(b"fixture");helpers.cleanup_test_program(SimpleNamespace(args=[str(program)],poll=lambda:0));self.assertTrue(program.exists())
 def test_nested_bundle_is_retained(self):
  with tempfile.TemporaryDirectory(prefix="pi-native-cleanup-") as directory:
   root=Path(directory)/"bundle";root.mkdir();program=root/"Rust Pi.exe";program.write_bytes(b"fixture");helpers.cleanup_test_program(SimpleNamespace(args=[str(program)],poll=lambda:0));self.assertTrue(program.exists())
if __name__=="__main__":unittest.main()
