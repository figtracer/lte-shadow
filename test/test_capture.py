import contextlib
import io
import json
import os
import pty
import subprocess
import sys
import threading
import time
import unittest
from unittest.mock import patch

from hardware import capture


class CaptureTest(unittest.TestCase):
    def test_guided_plan_matches_scorer(self):
        plan = capture.trial_plan(40)
        self.assertEqual(len(plan), 40)
        self.assertEqual(plan[0]["start"], 5040)
        script = """
            import {evaluate, reader} from './web/signal.mjs';
            const plan = JSON.parse(process.argv[1]);
            const rows = [];
            for (let ms = 40; ms <= plan.at(-1).end + 1000; ms += 80) {
                const action = plan.find(t => t.start <= ms && ms < t.start + 400);
                rows.push({ms, door: action ? -55 : -50, reference: action?.kind === 'pass' ? -55 : -50});
            }
            console.log(JSON.stringify(evaluate(rows.map(reader()), plan)));
        """
        result = subprocess.run(["node", "--input-type=module", "-e", script, json.dumps(plan)],
                                text=True, capture_output=True, check=True)
        self.assertTrue(json.loads(result.stdout)["pass"])

    def test_virtual_receivers_to_live_cli(self):
        # Attach the real host adapter to two independent USB stand-ins.
        with contextlib.ExitStack() as stack:
            paths, commands, threads = [], [[], []], []
            for side in range(2):
                master, slave = pty.openpty()
                stack.callback(os.close, slave)
                stack.callback(os.close, master)
                paths.append(os.ttyname(slave))
                thread = threading.Thread(target=self.board, args=(master, side, commands[side]), daemon=True)
                thread.start()
                threads.append(thread)
            out = io.StringIO()
            with patch.object(sys, "argv", ["capture.py", *paths]), \
                    patch.object(capture.getpass, "getpass", return_value="2000000 0"), \
                    contextlib.redirect_stdout(out), self.assertRaisesRegex(ValueError, "setup failed"):
                capture.main()
            for thread in threads:
                thread.join(1)
            self.assertEqual(commands[0], commands[1])
            self.assertEqual(commands[0][:2], [b"?\n", b"T 2000000 0\n"])
            lines = out.getvalue().splitlines()
            # One missing reading and one late reply. Neither produces a pair.
            self.assertEqual(len(lines), 1 + 27)
            self.assertEqual(lines[1].split(",")[1:], ["-40.00", "-50.00"])
            self.assertNotIn("2000000", out.getvalue())
            result = subprocess.run(["node", "shadow.mjs", "-"], text=True, input=out.getvalue(),
                                    capture_output=True, check=True)
            self.assertEqual(result.stdout.count('"event":"crossing"'), 1)
            self.assertIn('"fade_db":5', result.stdout)

    @staticmethod
    def board(fd, side, commands):
        with os.fdopen(os.dup(fd), "rb", buffering=0) as stream:
            for cmd in stream:
                commands.append(cmd)
                if cmd == b"?\n":
                    os.write(fd, b"boot\r\nSHADOW/1\r\n")
                elif cmd.startswith(b"T "):
                    os.write(fd, b"OK\n")
                else:
                    n = int(cmd.split()[1])
                    if n == 30:
                        os.write(fd, b"ERR\n")
                        break
                    if n == 2 and side == 1:
                        os.write(fd, b"M 2\n")
                        continue
                    if n == 3 and side == 0:
                        time.sleep(0.055)
                    power = -50 if side else (-45 if n >= 26 else -40)
                    os.write(fd, b"P 0 -99.00\nP ")
                    os.write(fd, f"{n} {power}.00\r\n".encode())


if __name__ == "__main__":
    unittest.main()
