# Federated learning in a factory

**[Open the live page](https://compaoresougrinomawilfrid.github.io/fl-factory/)**

![The plan of the building, the radio slots and the panel of one motor](preview.png)

A fault seen on one motor becomes known to all twelve. The setting is a cotton gin with a vibration sensor on each motor. The sensors learn together to name bearing faults, over an industrial radio network, and no recording leaves its motor.

The vibrations are real recordings and the learning is real. The building, the radio, the network and the energy are simulated, one radio slot of 10 ms at a time.

## What you can see

- the plan of the building, the path of each motor to the gateway, and each radio frame as it is sent
- the slots and the 16 channels of the current slotframe, with the frames that were lost
- inside a motor: its vibration, the opinion of the shared model, the opinion it would have had alone, its messages and its energy
- inside the server: the updates that have arrived, what the shared model recognises, the state of the network

You can start a fault on any motor, switch sensors off, change the number of bits per weight, the channel hopping, the Wi-Fi network next door, the power of the radios, the number of motors per round and the longest duration of a round.

## Run it

Nothing to install for the page: download the repository and open `index.html`.

Without the page, with Node 18 or later:

```
node run.js
node run.js --bits 4 --wifi 11 --hop 0 --rounds 20 --seed 3
```

The learning part in Python, with NumPy:

```
python -m pip install numpy
python python/federated_bearings.py --bits 4
```

## Results

Means over 5 seeds after 30 rounds, on 480 extracts of recordings that no motor has trained on. A Wi-Fi network occupies channel 6 unless stated otherwise. `node results.js --write` computes this table again and copies it here and into the page.

<!-- results -->
| Setting | Correct after 30 rounds | Lowest to highest | Duration of a round | Updates used | Frames not received | Energy per motor and round | Busiest motor |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Default: 8 bits, hopping, Wi-Fi on channel 6 | 96.3 % | 93.5 to 98.1 | 5.5 s | 100 % | 16 % | 11 mJ | 30 mJ |
| 32 bits per weight | 96.6 % | 92.7 to 98.5 | 16.1 s | 100 % | 16 % | 27 mJ | 95 mJ |
| 16 bits | 96.3 % | 93.3 to 97.7 | 9.0 s | 100 % | 16 % | 16 mJ | 52 mJ |
| 4 bits | 96.2 % | 92.9 to 97.9 | 3.8 s | 100 % | 15 % | 8 mJ | 19 mJ |
| 2 bits | 95.2 % | 90.8 to 98.1 | 2.4 s | 100 % | 14 % | 6 mJ | 13 mJ |
| No Wi-Fi network nearby | 96.3 % | 93.5 to 98.1 | 4.1 s | 100 % | 1 % | 9 mJ | 24 mJ |
| Hopping off | 40.0 % | 39.8 to 40.0 | 4.2 s | 13 % | 37 % | 6 mJ | 13 mJ |
| Hopping off, Wi-Fi on channel 11 | 96.5 % | 89.4 to 99.2 | 28.6 s | 83 % | 38 % | 13 mJ | 40 mJ |
| Radios at 8 dBm | 96.3 % | 93.5 to 98.1 | 4.9 s | 100 % | 12 % | 14 mJ | 35 mJ |
| 6 motors per round | 90.7 % | 88.5 to 97.3 | 3.5 s | 100 % | 15 % | 7 mJ | 17 mJ |
| 32 bits, rounds of 10 s at most | 70.0 % | 46.5 to 88.1 | 10.0 s | 42 % | 17 % | 23 mJ | 66 mJ |
| For reference: all the recordings in one place | 99.8 % | 99.6 to 100.0 |  |  |  |  |  |
<!-- /results -->

What the table says:

- Between 32 and 4 bits per weight, the accuracy does not change beyond the spread between seeds, but a round is four times shorter and costs less than a third of the energy.
- When rounds are limited to 10 seconds, sending 32 bits leaves most updates unfinished. The server cannot use them and the accuracy drops.
- Without channel hopping, the network depends on luck. If the Wi-Fi network covers the channel of the server, almost nobody receives the model any more. If it covers other channels, learning goes on but rounds become five times longer.
- Stronger radios shorten the rounds a little and cost more energy here.

## How the network works

The access to the radio is TSCH, the time-slotted mode of IEEE 802.15.4 that WirelessHART and 6TiSCH use. Slots last 10 ms and come in slotframes of 101. In each slotframe:

1. A network manager looks at the queues of all the motors and reserves slots for each link, plus one spare slot for every three.
2. The gateway has one radio, so it hears one motor per slot. The update closest to its end goes first. Motors that are further away use the same slots on other channels to pass pieces on.
3. The channel of a link changes at each slot, following the default sequence of the standard.
4. A frame that is not acknowledged is sent again, up to four attempts. The server then asks for the missing pieces.

The model goes down as a broadcast, ring by ring. Motors say which pieces they miss and these are repeated.

## The numbers

| Quantity | Value | Source |
|---|---|---|
| Model | 32 inputs, 48 hidden units, 10 states: 2,074 weights | choice |
| Timing of a slot | default template of 10 ms | IEEE 802.15.4, as written in [Contiki-NG](https://docs.contiki-ng.org/en/develop/_api/tsch-timeslot-timing_8c_source.html) |
| Slotframe, attempts | 101 slots, 4 attempts | [RFC 8180](https://www.rfc-editor.org/rfc/rfc8180) |
| Attenuation | 31.84 + 21.5 log d + 19 log f in line of sight, 18.6 + 35.7 log d + 20 log f behind machines (dB, m, GHz) | 3GPP TR 38.901, indoor factory |
| Reflections | Rayleigh behind machines, Rice with 7 dB in line of sight, one draw per channel and per round | usual model; the pace is an assumption |
| Housing of a sensor | 5 dB of loss at each end that is fixed on a motor | assumption |
| Sensitivity | -100 dBm at 250 kbit/s | nRF52840 product specification |
| Current of the radio | 4.8, 9.6, 14.8 mA to send at 0, 4, 8 dBm; 4.6 mA to receive; 3 V | nRF52840 product specification |
| Processor | 52 µA per MHz, 64 MHz | nRF52840 product specification |
| One multiply-and-add | 10 cycles | assumption |
| Wi-Fi network | 20 MHz, on the air 30 % of the time, bursts of 1.5 ms, 10 dBm inside each of the four channels that it covers | assumption |
| Payload | 80 bytes of the model in a frame of 127 | assumption; the rest is for addresses, security and headers |

## The data

Recordings of the [Bearing Data Center](https://engineering.case.edu/bearingdatacenter) of Case Western Reserve University, drive end, read through [srigas/CWRU_Bearing_NumPy](https://github.com/srigas/CWRU_Bearing_NumPy). Ten states: healthy, and three sizes of damage on the inner ring, on a ball and on the outer ring. Windows of 1,024 samples at 12 kHz become 32 powers on a log scale. The network learns on the first 70 % of each recording and is tested on the end, after 72 %.

A trap for anyone who uses these files: the healthy recordings are sampled at 48 kHz and the others at 12 kHz. If you ignore it, a model can tell healthy from damaged by the sampling rate alone. `data/prepare.py` brings them to the same rate and checks the result on the rotation speed of the shaft.

## The code

| File | Role |
|---|---|
| `src/bearings.js` | the recordings and the past of each motor |
| `src/learning.js` | local training, rounding to a few bits, average |
| `src/plant.js` | the building |
| `src/radio.js` | attenuation, reflections, interference, chance that a frame arrives |
| `src/network.js` | slots, paths, queues, retransmissions, energy |
| `src/simulation.js` | one round, from the broadcast to the test |
| `src/nn.js`, `src/rng.js` | neural network, random numbers with a seed |
| `ui/` | the page |
| `python/federated_bearings.py` | the learning part in NumPy |

## Checks

```
node tests/test.js
python tests/test_python.py
```

Sixteen checks, among them: the gradient against finite differences, the sensitivity of the radio, no motor doing two things in the same slot, no two pairs on the same channel, at most four attempts, no incomplete update in the average. The second command checks that the JavaScript and NumPy versions end with the same weights.

## Limits

- This data set is known to be easy: a model trained on all the recordings together makes almost no mistake (last line of the table). The faults were made artificially, on one type of bearing.
- The four loads of the laboratory bench play the part of different motors. No recording comes from a cotton gin.
- The energy covers the radio and the training. The sensor, the sleep mode and the losses of the power supply are left out.
- The network manager knows all the queues at the start of each slotframe. A real one learns them with a delay.

## Related work

Sending updates in few bits to save energy is the subject of our article presented at IEEE PIMRC 2025: W. Compaoré, Y. Etiabi, E. M. Amhoud, M. Assaad, [Energy-Efficient Quantized Federated Learning for Resource-constrained IoT devices](https://arxiv.org/abs/2509.12814).

Code under the MIT licence. Typefaces: B612 and STIX Two Text, SIL Open Font License. Wilfrid Compaoré, [personal website](https://compaoresougrinomawilfrid.github.io).
