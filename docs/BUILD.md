# Build guide

The robot carries water above electronics and a lithium battery. Do the safety items first.

## Safety

- Fit the fuse, the main switch and the battery management board before anything else.
- Charge only with a 2S (8.4 V) CC/CV charger. Never leave a home-made charging dock unattended until you have watched several full charges and checked that nothing gets hot.
- Put a waterproof liner and a saucer under the pot. Mount all electronics beneath a sealed lid, with cable holes pointing down.
- Test on the floor, away from stairs, with the wheels lifted for the first power-up.
- The dock's contacts are live at 8.4 V. Recess them so that keys or paper clips can't bridge them.

## Shape

- Round base about 34 cm across. The simulator uses a 17 cm radius for every clearance.
- Wheels on the centre line, 22 cm apart. Casters front and back.
- Battery at the lowest point. With the centre of mass 17 cm up and the wheels 11 cm either side, it tips at about 33° sideways. A taller plant lowers that.
- Distance sensor and camera at the front, camera tilted up slightly.

## Wiring

| Function | GPIO |
|---|---|
| Left motor IN1, IN2, PWM | 4, 5, 6 |
| Right motor IN1, IN2, PWM | 7, 15, 16 |
| Motor driver STBY | 17 |
| Left encoder A, B | 10, 11 |
| Right encoder A, B | 12, 13 |
| I2C SDA, SCL (display, INA219, BH1750, distance sensor, camera) | 8, 9 |
| Soil probe output | 1 |
| Dock contact, through 100k / 33k divider | 2 |
| Floor sensors left, right | 38, 39 |
| Camera power switch | 21 |
| Buzzer | 14 |

- Battery → fuse → switch → INA219 → motor driver VM and the 5 V converter.
- 5 V feeds the ESP32 and the camera. The sensors and the probe run from 3.3 V. Encoders must also be on 3.3 V, or their signals level-shifted.
- Join all grounds at one point.
- The camera pulls about 320 mA at 3.3 V. That is why it gets its own switch and is not fed from the ESP32's regulator.

## Load the program

1. Install [PlatformIO](https://platformio.org).
2. Copy `firmware/include/secrets.example.h` to `secrets.h`. Fill in Wi-Fi and a token. Git ignores that file.
3. Set `TIMEZONE` in `config.h`.
4. In `firmware/`, run `pio run -t upload`, then `pio device monitor`.

Open the address the router gives the robot. The page shows live values and has a stop button that always works. Other commands need your token. Keep the robot on your home network: the page is not encrypted.

## Calibrate, in this order

1. **Direction.** Wheels off the ground. If a wheel turns the wrong way, swap its motor wires. If its position counts backwards, swap encoder A and B.
2. **Wheel counts.** Turn a wheel ten times by hand and set `COUNTS_PER_REV`.
3. **Straight line.** Drive 2 m. If the reported distance is off, correct `WHEEL_RADIUS`. Turn ten times on the spot and correct `TRACK_WIDTH`.
4. **Soil.** Read the probe in dry soil, then in soaked soil that has drained for an hour. Set `SOIL_DRY_MV` and `SOIL_WET_MV`.
5. **Camera.** Teach the tags in the order listed in `home_map.h`. Place a tag exactly 1 m away: its height in pixels is `TAG_K`. Move it 0.2 m sideways: `CAM_RAD_PER_PX` is 0.197 divided by the pixels it moved.
6. **Battery.** Set `BATT_FULL_V` from a rested full pack.

## Give it your room

Rooms are described in metres in `js/world.js`. Add yours to `ROOMS`, test it in the simulator, then run:

```
node tools/make_map.js your-room
```

This writes `firmware/include/home_map.h`, so the robot plans on the map you tested.

## Dock and water station

- **Dock:** two sprung contacts at the robot's pad height, with a tag above. The robot drives in at 0.14 m/s or less.
- **Water station:** a tank with a small pump and a spout above the pad. Use a limit switch pressed by the robot, wired through a timer that allows one dose of 100 to 150 ml, then locks out for an hour. Don't rely on the robot's program to stop the water.

## Where the real robot differs from the simulator

- The simulator knows where the person is. The real robot visits the usual spots in turn, three minutes each, then goes to the water station.
- The firmware parks near the window by the clock instead of searching the floor for the brightest spot.
- The firmware assumes soil dries at 10% a day when it forecasts the night, against the simulator's faster demo default.
