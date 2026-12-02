import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('monitor', Path(__file__).with_name('monitor-pi-memory.py'))
monitor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(monitor)


def process(pid, ppid, name='Pi Desktop.exe', command='', created='100'):
    return dict(pid=pid, ppid=ppid, name=name, command=command, path=name, created=created)


class MonitorTests(unittest.TestCase):
    def test_roles(self):
        cases = [
            ('', '桌面主进程', 1),
            ('backend.mjs', '业务后台（Node）', 2),
            ('--type=renderer', 'Electron 页面', 2),
            ('--type=renderer --pi-tray-theme=dark', '托盘页面', 2),
            ('--type=gpu-process', 'Electron GPU', 2),
            ('--type=utility --utility-sub-type=network.mojom.NetworkService', 'Electron 网络', 2),
        ]
        for command, expected, pid in cases:
            with self.subTest(command=command):
                self.assertEqual(monitor.role(process(pid, 1, command=command), {1}), expected)
        self.assertEqual(monitor.role(process(9, 1, name='msedgewebview2.exe', command='--type=renderer'), {1}), 'WebView2 页面')

    def test_roots_and_creation_order(self):
        data = {p['pid']: p for p in [process(1, 99), process(2, 1, command='backend.mjs'),
                process(3, 1, command='--type=renderer'), process(4, 3, name='node.exe', created='99')]}
        roots = monitor.find_roots(data)
        self.assertEqual([p['pid'] for p in roots], [1])
        self.assertEqual(set(monitor.descendants(data, roots)), {1, 2, 3})

    def test_exclude_observer_and_unrelated_webview(self):
        processes = [process(1, 99), process(2, 1, command='backend.mjs'),
                     process(3, 2, name='bash.exe'), process(4, 3, name='python.exe'),
                     process(5, 4, name='powershell.exe'), process(6, 3, name='conhost.exe'),
                     process(7, 2, name='node.exe'), process(8, 99, name='msedgewebview2.exe')]
        data = dict(processes=processes, memory=[dict(pid=i, private_ws=10, private_commit=20, working_set=30) for i in range(1, 9)])
        with patch.object(monitor.os, 'getpid', return_value=4):
            rows, identities = monitor.collect(data, [processes[0]], set(), None, False)
        self.assertEqual({p['pid'] for p in rows}, {1, 2, 7})
        self.assertEqual(identities, {(1, '100'), (2, '100'), (7, '100')})

    def test_reused_root_and_retained_orphan(self):
        old_root = process(1, 99)
        replacement = process(1, 99, created='200')
        orphan = process(2, 1, name='node.exe', created='150')
        with patch.object(monitor.os, 'getpid', return_value=999):
            rows, _ = monitor.collect(dict(processes=[replacement, orphan], memory=[]), [old_root], {(2, '150')}, None, False)
        self.assertEqual([p['pid'] for p in rows], [2])

    def test_totals_and_missing_counter(self):
        rows = [dict(process(1, 0), role='桌面主进程', memory=dict(private_ws=1024, private_commit=2048, working_set=4096), regions=None),
                dict(process(2, 1), role='Electron 页面', memory=None, regions=None)]
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            _, peak, totals = monitor.render(rows, {}, {}, 0, 1, 0, 0.1)
        self.assertEqual(totals, dict(private_ws=1024, private_commit=2048, working_set=4096))
        self.assertEqual(peak, 1024)
        self.assertIn('汇总为已读取部分', output.getvalue())
        self.assertNotIn('当前最大占用', output.getvalue())

    def test_tee_flushes_unicode(self):
        console, log = io.StringIO(), io.StringIO()
        tee = monitor.Tee(console, log)
        tee.write('内存 30 秒\n')
        tee.flush()
        self.assertEqual(console.getvalue(), log.getvalue())

    def test_cli_defaults_log_in_downloads_and_ctrl_c(self):
        data = dict(processes=[], memory=[])
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(monitor, 'downloads_directory', return_value=Path(directory)), \
                 patch.object(monitor, 'NativeMemory'), \
                 patch.object(monitor, 'snapshot', side_effect=[data, KeyboardInterrupt()]), \
                 patch.object(monitor.time, 'sleep') as sleep, \
                 patch.object(monitor.sys, 'argv', ['monitor-pi-memory.py']), \
                 contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(monitor.main(), 0)
            files = list(Path(directory).glob('pi-desktop-memory-*.log'))
            self.assertEqual(len(files), 1)
            text = files[0].read_text(encoding='utf-8')
            self.assertIn('每 30 秒采样一次', text)
            self.assertIn('监控已停止。完成 1 次采样', text)
            self.assertEqual(sleep.call_count, 2)
            self.assertGreater(sleep.call_args.args[0], 29)

    def test_invalid_intervals(self):
        for value in ['0', '-1', 'nan', 'inf']:
            with self.subTest(value=value), self.assertRaises(Exception):
                monitor.positive_seconds(value)
        self.assertEqual(monitor.positive_seconds('30'), 30)


if __name__ == '__main__':
    unittest.main()
