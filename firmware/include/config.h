// Everything you are likely to change: pins, sizes, calibration.
// Board: ESP32-S3-DevKitC-1.
#pragma once

// ---- pins ----
#define PIN_L_IN1 4
#define PIN_L_IN2 5
#define PIN_L_PWM 6
#define PIN_R_IN1 7
#define PIN_R_IN2 15
#define PIN_R_PWM 16
#define PIN_MOTOR_STBY 17     // TB6612 standby: low = wheels off
#define PIN_L_ENC_A 10
#define PIN_L_ENC_B 11
#define PIN_R_ENC_A 12
#define PIN_R_ENC_B 13
#define PIN_SDA 8
#define PIN_SCL 9
#define PIN_SOIL 1            // ADC1, works while Wi-Fi is on
#define PIN_CHARGE 2          // dock contacts through a 100k/33k divider
#define PIN_CLIFF_L 38        // TCRT5000 digital out, LOW = floor seen
#define PIN_CLIFF_R 39
#define PIN_CAM_POWER 21      // MOSFET gate for the HuskyLens
#define PIN_BUZZER 14

// ---- body (metres) ----
#define WHEEL_RADIUS 0.0325f
#define TRACK_WIDTH 0.22f
#define COUNTS_PER_REV 1496.0f // encoder counts per wheel turn, all four edges: 11 * 4 * gear 34
#define V_MAX 0.32f
#define W_MAX 1.9f
#define KP_HEADING 2.6f

// ---- calibration: measure these on your own robot, see docs/BUILD.md ----
#define SOIL_DRY_MV 2600      // probe in dry soil
#define SOIL_WET_MV 1150      // probe in soaked, drained soil
#define TAG_K 38.0f           // tag width in pixels * distance in metres
#define CAM_RAD_PER_PX 0.0035f
#define BATT_FULL_V 8.30f     // 2S lithium-ion, at rest
#define BATT_EMPTY_V 6.60f
#define PWM_FEEDFORWARD 420.0f // PWM counts (of 1023) per m/s
#define PWM_KP 900.0f
#define PWM_KI 2200.0f

// ---- behaviour ----
#define BATT_LOW 20.0f
#define BATT_STOP 4.0f        // below this the wheels stay off
#define QUIET_NIGHTS true
#define TIMEZONE "UTC0"       // POSIX string, e.g. "MST7" for Phoenix, "IST-5:30" for India
