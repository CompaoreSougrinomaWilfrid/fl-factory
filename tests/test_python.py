"""python tests/test_python.py : the NumPy version and the JavaScript version end with the same weights."""
import json
import pathlib
import subprocess
import sys

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "python"))
from federated_bearings import run  # noqa: E402

for seed, bits, rounds in ((1, 8, 10), (2, 2, 6), (3, 32, 4)):
    js = json.loads(subprocess.run(["node", str(ROOT / "tests" / "learning.js"), str(seed), str(bits), str(rounds)], check=True, capture_output=True, text=True).stdout)
    model, history = run(seed=seed, bits=bits, rounds=rounds)
    gap = np.abs(np.concatenate([p.ravel() for p in model]) - np.array(js["weights"])).max()
    assert gap < 1e-6 and np.allclose(history, js["accuracy"]), (seed, bits, gap)
    print(f"ok  seed {seed}, {bits} bits, {rounds} rounds: largest difference between the weights {gap:.1e}")
