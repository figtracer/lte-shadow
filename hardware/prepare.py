"""Install the receive-only entry point in a disposable, pinned NoModem checkout."""
import subprocess
import sys
from pathlib import Path

pin = "894ad5ba5fbcc533729b2a003d1a88e1adf56fc5"
root = Path(sys.argv[1]).resolve()


def git(*args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()


if git("rev-parse", "HEAD") != pin or git("status", "--porcelain"):
    sys.exit("Use a clean checkout at " + pin)
main = root / "apps/cell_scan/main"
cmake = main / "CMakeLists.txt"
sources = '"app_main.c" "scan.c"'
original = cmake.read_text()
if sources not in original:
    sys.exit("Unexpected scanner build file")
with (main / "shadow.c").open("x") as output:
    output.write(Path(__file__).with_name("shadow.c").read_text())
cmake.write_text(original.replace(sources, '"shadow.c"').replace(' "../../lab_shell.c"', ''))
