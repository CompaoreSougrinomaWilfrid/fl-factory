"""Federated learning on real bearing vibrations, with updates in few bits, in plain NumPy.

    python -m pip install numpy
    python python/federated_bearings.py --bits 4

This is the learning part of the simulation, with a perfect network: every update arrives.
Same data, same random numbers and same weights as the JavaScript version (tests/test_python.py checks it).
"""
import argparse
import base64
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
STATES, HIDDEN, BATCH = 10, 48, 10
PAST = [[1, 5], [7, 4], [9, 2], [8, 3], [6, 2], [5, 9], [3, 7], [6, 1], [3, 4], [8, 6], [1, 8], [4, 9]]


class Random:
    """The small generator of the page (mulberry32), so that both versions draw the same numbers."""

    def __init__(self, seed):
        self.state, self.spare = seed & 0xFFFFFFFF, None

    def next(self):
        self.state = t = (self.state + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return (t ^ (t >> 14)) / 4294967296

    def normal(self):
        if self.spare is not None:
            value, self.spare = self.spare, None
            return value
        r = math.sqrt(-2 * math.log(1 - self.next()))
        a = 2 * math.pi * self.next()
        self.spare = r * math.sin(a)
        return r * math.cos(a)

    def shuffle(self, items):
        items = list(items)
        for i in range(len(items) - 1, 0, -1):
            j = int(self.next() * (i + 1))
            items[i], items[j] = items[j], items[i]
        return items


def load():
    """Windows of vibration, as the power in 32 bands, with the state of the bearing and the load of the motor."""
    text = (HERE.parent / "data" / "bearings.js").read_text(encoding="utf-8")
    pack = json.loads(text[text.index("{"): text.rindex("}") + 1])
    out = []
    for part in (pack["train"], pack["test"]):
        raw = np.frombuffer(base64.b64decode(part["x"]), np.uint8).reshape(-1, pack["bands"])
        x = (pack["low"] + raw / 255 * (pack["high"] - pack["low"])) / 1.5
        out.append((x, np.array([int(c) for c in part["state"]]), np.array([int(c) for c in part["load"]])))
    return out


def share_out(state, load_of):
    """Each motor holds 27 healthy windows and 30 of each of its two past faults, all at its own load."""
    used, parts = {}, []
    for motor, past in enumerate(PAST):
        mine = []
        for s in [0] + past:
            key, need = (motor % 4, s), 30 if s else 27
            windows = np.flatnonzero((state == s) & (load_of == motor % 4))
            start = used.get(key, 0)
            assert start + need <= len(windows)
            mine += list(windows[start:start + need])
            used[key] = start + need
        parts.append(np.array(mine))
    return parts


def forward(model, x):
    w1, b1, w2, b2 = model
    h = np.maximum(x @ w1 + b1, 0)
    return h, h @ w2 + b2


def train_locally(model, x, y, epochs, rate, rng):
    """Stochastic gradient descent with momentum, on the recordings of one motor."""
    model = [p.copy() for p in model]
    speed = [np.zeros_like(p) for p in model]
    for _ in range(epochs):
        order = rng.shuffle(range(len(y)))
        for i in range(0, len(order), BATCH):
            j = order[i:i + BATCH]
            h, z = forward(model, x[j])
            p = np.exp(z - z.max(axis=1, keepdims=True))
            error = (p / p.sum(axis=1, keepdims=True) - np.eye(STATES)[y[j]]) / len(j)
            back = (error @ model[2].T) * (h > 0)
            grads = [x[j].T @ back, back.sum(axis=0), h.T @ error, error.sum(axis=0)]
            for v, g, w in zip(speed, grads, model):
                v *= 0.9
                v += g
                w -= rate * v
    return model


def quantize(blocks, bits, rng):
    """Each block gets one scale. A value becomes a whole number, rounded up or down at random so that the mean is right."""
    if bits >= 32:
        return blocks
    top, out = 2 ** (bits - 1) - 1, []
    for d in blocks:
        scale = np.abs(d).max()
        if scale == 0:
            out.append(d)
            continue
        v = d / scale * top
        low = np.floor(v)
        draw = np.array([rng.next() for _ in range(d.size)]).reshape(d.shape)
        out.append((low + (draw < v - low)) * scale / top)
    return out


def run(seed=1, bits=8, epochs=2, rate=0.05, rounds=30, show=False):
    (x, y, loads), (xt, yt, _) = load()
    parts, rng = share_out(y, loads), Random(seed)
    sizes = [(x.shape[1], HIDDEN, math.sqrt(2 / x.shape[1])), (HIDDEN, STATES, 0.3 * math.sqrt(2 / HIDDEN))]
    model = []
    for a, b, scale in sizes:
        model += [scale * np.array([rng.normal() for _ in range(a * b)]).reshape(a, b), np.zeros(b)]
    own, history = [Random(seed * 1000 + m) for m in range(len(PAST))], []
    for t in range(rounds):
        pace = rate * max(0.2, 0.5 * (1 + math.cos(math.pi * min(1, t / rounds))))
        received = quantize(model, 8, Random(seed * 77 + t))                                    # 1. broadcast, in 8 bits
        updates = []
        for m, part in enumerate(parts):
            trained = train_locally(received, x[part], y[part], epochs, pace, own[m])           # 2. train
            updates.append(quantize([a - b for a, b in zip(trained, received)], bits, own[m]))  # 3. send the update
        share = np.array([len(p) for p in parts]) / sum(len(p) for p in parts)
        model = [w + sum(s * u[k] for s, u in zip(share, updates)) for k, w in enumerate(model)]  # 4. average
        history.append(float(np.mean(forward(model, xt)[1].argmax(axis=1) == yt)))              # 5. test
        if show:
            print(f"round {t + 1:3d}   {100 * history[-1]:5.1f} % of the test recordings")
    return model, history


if __name__ == "__main__":
    a = argparse.ArgumentParser(description="Federated learning on bearing vibrations")
    for name, value in dict(seed=1, bits=8, epochs=2, rate=0.05, rounds=30).items():
        a.add_argument("--" + name, type=type(value), default=value)
    run(show=True, **vars(a.parse_args()))
