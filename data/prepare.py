"""Builds data/bearings.js from the bearing recordings of Case Western Reserve University.

    git clone --depth 1 https://github.com/srigas/CWRU_Bearing_NumPy
    python -m pip install numpy scipy
    python data/prepare.py CWRU_Bearing_NumPy/Data

Original recordings: Case Western Reserve University Bearing Data Center,
https://engineering.case.edu/bearingdatacenter
The repository above holds the same files in NumPy format.

One trap, worth knowing. The four recordings of a healthy bearing are sampled at 48 kHz and the
others at 12 kHz. Read as they are, a network can tell "healthy" from "faulty" by the sampling rate
alone. The healthy ones are brought back to 12 kHz here. The check below prints the speed of the shaft
found in each healthy recording: it must be close to the speed given in the name of the file.
"""
import base64
import json
import pathlib
import sys

import numpy as np
from scipy.signal import decimate

SOURCE = pathlib.Path(sys.argv[1])
SPEEDS = [1797, 1772, 1750, 1730]                                    # turns per minute, for a load of 0, 1, 2 and 3 hp
STATES = ["Normal", "IR_7", "IR_14", "IR_21", "B_7", "B_14", "B_21", "OR@6_7", "OR@6_14", "OR@6_21"]
SIZE, BANDS, RATE = 1024, 32, 12000
HEALTHY, FAULTY, TEST, SHOWN, SAMPLES = 81, 60, 12, 3, 512           # windows kept per recording; pieces of signal to show

window = np.hanning(SIZE)


def bands(piece):
    """What the sensor computes: the power in 32 equal bands from 0 to 6 kHz, on a log scale."""
    power = np.abs(np.fft.rfft(piece * window)) ** 2
    return np.log10(power[1:1 + BANDS * 16].reshape(BANDS, 16).mean(axis=1) + 1e-9)


def recording(speed, state):
    name = f"{speed}_Normal.npz" if state == "Normal" else f"{speed}_{state}_DE12.npz"
    signal = np.load(SOURCE / f"{speed} RPM" / name)["DE"].ravel().astype(float)
    if state != "Normal":
        return signal
    signal = decimate(signal, 4, ftype="fir", zero_phase=True)
    spectrum = np.abs(np.fft.rfft((signal - signal.mean()) * np.hanning(len(signal))))
    freq = np.fft.rfftfreq(len(signal), 1 / RATE)
    near = (freq > 20) & (freq < 40)
    print(f"{name}: shaft at {freq[near][spectrum[near].argmax()] * 60:.0f} turns per minute, expected {speed}")
    return signal


train, train_state, train_load, test, test_state, test_load, shown, scale = [], [], [], [], [], [], [], []
for load, speed in enumerate(SPEEDS):
    for state, name in enumerate(STATES):
        signal = recording(speed, name)
        cut, start = int(0.70 * len(signal)), int(0.72 * len(signal))    # learn on the beginning, test on the end
        hop, keep = (SIZE // 2, HEALTHY) if state == 0 else (SIZE, FAULTY)
        starts = np.arange(0, cut - SIZE + 1, hop)
        starts = starts[np.linspace(0, len(starts) - 1, keep).round().astype(int)]
        assert len(set(starts)) == keep
        train += [bands(signal[s:s + SIZE]) for s in starts]
        train_state += [state] * keep
        train_load += [load] * keep
        starts = np.arange(start, len(signal) - SIZE + 1, SIZE)[:TEST]
        assert len(starts) == TEST
        test += [bands(signal[s:s + SIZE]) for s in starts]
        test_state += [state] * TEST
        test_load += [load] * TEST
        for s in starts[:SHOWN]:
            piece = signal[s:s + SAMPLES]
            top = np.abs(piece).max()
            shown.append(np.round(piece / top * 127).astype(np.int8))
            scale.append(round(float(top), 3))

train, test = np.array(train), np.array(test)
low, high = float(np.floor(train.min() * 10) / 10), float(np.ceil(train.max() * 10) / 10)


def pack(a):
    return base64.b64encode(np.clip(np.round((a - low) / (high - low) * 255), 0, 255).astype(np.uint8).tobytes()).decode()


out = pathlib.Path(__file__).with_name("bearings.js")
out.write_text("/* Written by data/prepare.py */\nvar BEARINGS = " + json.dumps({
    "source": "Case Western Reserve University Bearing Data Center, drive end bearing, 12 kHz",
    "bands": BANDS, "low": low, "high": high, "samples": SAMPLES, "shown": SHOWN, "speeds": SPEEDS,
    "train": {"x": pack(train), "state": "".join(map(str, train_state)), "load": "".join(map(str, train_load))},
    "test": {"x": pack(test), "state": "".join(map(str, test_state)), "load": "".join(map(str, test_load))},
    "waves": base64.b64encode(np.array(shown).tobytes()).decode(), "tops": scale,
}, separators=(",", ":")) + ";\n", encoding="utf-8")
print(f"{len(train)} windows to learn, {len(test)} to test, values from {low} to {high}, {out.stat().st_size} bytes")
