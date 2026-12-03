import importlib.util
from pathlib import Path
import tempfile
import unittest


module_file = Path(__file__).resolve().parents[3] / 'infra/runner/linux-vm/standby/bounded_host.py'
spec = importlib.util.spec_from_file_location('standby_memory', module_file)
memory = importlib.util.module_from_spec(spec)
spec.loader.exec_module(memory)


class StandbyHostMemoryTests(unittest.TestCase):
    def test_requires_the_exact_unified_scope(self):
        unit = 'alunza-standby-' + '1' * 32 + '.scope'
        path = '/user.slice/app.slice/' + unit
        self.assertEqual(memory.scope_path('0::' + path, unit), Path(path))
        for source in ['1:memory:' + path, '0::' + path + '/child', '0::/../' + unit]:
            with self.subTest(source=source), self.assertRaises(ValueError):
                memory.scope_path(source, unit)

    def test_checks_effective_memory_and_swap_before_exec(self):
        with tempfile.TemporaryDirectory() as temporary:
            group = Path(temporary)
            (group / 'memory.max').write_text(str(8 * 1024**3))
            (group / 'memory.swap.max').write_text('0')
            (group / 'memory.current').write_text('1024')
            (group / 'memory.peak').write_text('2048')
            (group / 'memory.events').write_text('max 0\noom_kill 0\n')
            self.assertEqual(memory.memory_observation(group)['peakBytes'], 2048)
            for name, value in [('memory.max', 'max'), ('memory.max', str(9 * 1024**3)),
                                ('memory.swap.max', '4096')]:
                path = group / name
                original = path.read_text()
                path.write_text(value)
                with self.subTest(name=name, value=value), self.assertRaises(ValueError):
                    memory.memory_observation(group)
                path.write_text(original)
