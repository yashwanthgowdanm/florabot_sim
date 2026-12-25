// FloraBot firmware for ESP32-S3-DevKitC-1.
// Sensors and motors here; every decision comes from florabot_core.hpp,
// the same logic the web simulator runs.
#include <Arduino.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Preferences.h>
#include <SparkFun_VL53L5CX_Library.h>
#include <WebServer.h>
#include <WiFi.h>
#include <Wire.h>
#include <esp_task_wdt.h>
#include <time.h>

#include "config.h"
#include "florabot_core.hpp"
#include "home_map.h"
#include "huskylens_mini.hpp"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

using namespace flora;

// ------------------------------------------------------------------ state
static Adafruit_SSD1306 oled(128, 64, &Wire, -1);
static SparkFun_VL53L5CX tof;
static HuskyMini husky;
static WebServer web(80);
static Preferences prefs;

static bool okOled, okTof, okCam, camOn;
static Profile plant = kProfiles[1];
static int plantId = 1;
static Memory memory;
static State state = NOMINAL;
static EKF ekf;
static float batt = 80, soil = 60, dli = 0, joy = 0.3f, frontClear = 2.0f, hourNow = 12;
static bool clockOk = false, stopped = false, lifted = false;
static int dliDay = -1;

// ------------------------------------------------------------------ wheels
static volatile int32_t ticksL = 0, ticksR = 0;
static void IRAM_ATTR isrL() { ticksL += digitalRead(PIN_L_ENC_A) == digitalRead(PIN_L_ENC_B) ? 1 : -1; }
static void IRAM_ATTR isrLB() { ticksL += digitalRead(PIN_L_ENC_A) != digitalRead(PIN_L_ENC_B) ? 1 : -1; }
static void IRAM_ATTR isrR() { ticksR += digitalRead(PIN_R_ENC_A) == digitalRead(PIN_R_ENC_B) ? 1 : -1; }
static void IRAM_ATTR isrRB() { ticksR += digitalRead(PIN_R_ENC_A) != digitalRead(PIN_R_ENC_B) ? 1 : -1; }

struct Wheel {
  uint8_t in1, in2, channel;
  float integral = 0, speed = 0;
  void drive(float target, float dt) {
    if (target == 0) { integral = 0; write(0); return; }
    const float e = target - speed;
    integral = clampr(integral + e * dt, -0.2f, 0.2f);
    write(PWM_FEEDFORWARD * target + PWM_KP * e + PWM_KI * integral);
  }
  void write(float pwm) {
    pwm = clampr(pwm, -1023, 1023);
    digitalWrite(in1, pwm > 0); digitalWrite(in2, pwm < 0);
    ledcWrite(channel, uint32_t(std::fabs(pwm)));
  }
};
static Wheel left{PIN_L_IN1, PIN_L_IN2, 0}, right{PIN_R_IN1, PIN_R_IN2, 1};
static float vCmd = 0, wCmd = 0;   // wanted
static float vNow = 0, wNow = 0;   // after the acceleration limit
static float odo[3] = {0, 0, 0};   // dead reckoning alone, for recovery
static float travelled = 0;

static void wheels(float dt) {
  static int32_t lastL = 0, lastR = 0;
  noInterrupts(); const int32_t l = ticksL, r = ticksR; interrupts();
  const float m = 2 * kPi * WHEEL_RADIUS / COUNTS_PER_REV;
  const float dl = (l - lastL) * m, dr = (r - lastR) * m;
  lastL = l; lastR = r;
  left.speed = dl / dt; right.speed = dr / dt;

  const float ds = (dl + dr) / 2, dth = (dr - dl) / TRACK_WIDTH;      // eq. (1), (2) read backwards
  if (ds != 0 || dth != 0) {
    ekf.predict(ds, dth, 0.03f, 0.05f);
    const float h = odo[2] + dth / 2;
    odo[0] += ds * cosf(h); odo[1] += ds * sinf(h); odo[2] = wrap(odo[2] + dth);
    travelled += std::fabs(ds);
  }

  const bool off = stopped || lifted || batt < BATT_STOP;
  if (off) { vCmd = wCmd = vNow = wNow = 0; }
  vNow += clampr(vCmd - vNow, -0.6f * dt, 0.6f * dt);
  wNow += clampr(wCmd - wNow, -7 * dt, 7 * dt);
  digitalWrite(PIN_MOTOR_STBY, !off);
  left.drive(vNow - wNow * TRACK_WIDTH / 2, dt);
  right.drive(vNow + wNow * TRACK_WIDTH / 2, dt);
}

// ------------------------------------------------------------------ sensors
static bool readReg(uint8_t addr, uint8_t reg, uint16_t& out) {
  Wire.beginTransmission(addr); Wire.write(reg);
  if (Wire.endTransmission(false) || Wire.requestFrom(addr, uint8_t(2)) != 2) return false;
  out = Wire.read() << 8; out |= Wire.read();
  return true;
}
static float readBattery() {           // INA219 bus voltage, mapped to a rough percentage
  uint16_t raw;
  if (!readReg(0x40, 0x02, raw)) return batt;
  const float v = (raw >> 3) * 0.004f;
  const float x = clampr((v - BATT_EMPTY_V) / (BATT_FULL_V - BATT_EMPTY_V), 0, 1);
  return 100 * (x * x * (3 - 2 * x) * 0.6f + x * 0.4f); // lithium cells are flat in the middle
}
static float readLux() {               // BH1750, continuous high-resolution mode
  if (Wire.requestFrom(uint8_t(0x23), uint8_t(2)) != 2) return 0;
  const uint16_t raw = Wire.read() << 8 | Wire.read();
  return raw / 1.2f;
}
static float readSoil() {
  uint32_t mv = 0;
  for (int i = 0; i < 16; i++) mv += analogReadMilliVolts(PIN_SOIL);
  return clampr(100.0f * (SOIL_DRY_MV - mv / 16.0f) / (SOIL_DRY_MV - SOIL_WET_MV), 0, 100);
}
static bool onCharger() { return analogReadMilliVolts(PIN_CHARGE) > 1200; }

static void readFront() {              // nearest thing in the middle two rows of the 4x4 depth image
  static VL53L5CX_ResultsData d;
  if (!okTof || !tof.isDataReady() || !tof.getRangingData(&d)) return;
  int best = 2000;
  for (int i = 4; i < 12; i++) if (d.target_status[i] == 5 || d.target_status[i] == 9) best = std::min(best, int(d.distance_mm[i]));
  frontClear = best / 1000.0f;
}
static void camera(bool on) {
  if (on == camOn) return;
  digitalWrite(PIN_CAM_POWER, on); camOn = on; okCam = false;
}

// ------------------------------------------------------------------ where am I
struct Sighting { float x, y, at; bool valid; };
static Sighting sight[kTagCount];
static bool lost = false;
static int rejected = 0, doubt = 0;
static float doubtAt = -9, spinLeft = 0, backLeft = 0, exploreLeft = 0;

static void look() { spinLeft = 5.2f; }
static void getLost() {
  lost = true; rejected = 0; look();
  for (auto& s : sight) s.valid = false;
  Serial.println("lost: searching for two tags");
}
static void surprise(float s) {        // the world disagreed with the estimate
  ekf.loosen(s);
  if (travelled - doubtAt > 2) doubt = 0;
  doubtAt = travelled;
  if (++doubt > 2 && !lost) getLost();
}
static void replan();

static void readTags() {
  if (!camOn) return;
  static uint32_t retry = 0;
  if (!okCam) { if (millis() > retry) { okCam = husky.setAlgorithm(HuskyMini::TAG); retry = millis() + 500; } return; }
  HuskyMini::Block b[6];
  const int n = husky.read(b, 6);
  if (n < 0) { okCam = false; return; }
  for (int i = 0; i < n; i++) {
    const int k = b[i].id - 1;
    if (k < 0 || k >= kTagCount || b[i].h < 6) continue;
    const float bearing = (160 - b[i].x) * CAM_RAD_PER_PX;
    const float range = TAG_K / b[i].h / cosf(bearing);  // height, because width shrinks at an angle
    sight[k] = {odo[0] + range * cosf(odo[2] + bearing), odo[1] + range * sinf(odo[2] + bearing), travelled, true};
    if (lost) {
      for (int j = 0; j < kTagCount && lost; j++) {
        if (j == k || !sight[j].valid || travelled - sight[j].at > 3) continue;
        float f[3];
        if (!twoTagFix(kTags[j].x, kTags[j].y, sight[j].x, sight[j].y, kTags[k].x, kTags[k].y, sight[k].x, sight[k].y, f)) continue;
        const float c = cosf(f[2]), s = sinf(f[2]), x = f[0] + c * odo[0] - s * odo[1], y = f[1] + s * odo[0] + c * odo[1];
        if (x < 0 || y < 0 || x > kRoomW || y > kRoomH) continue;
        ekf.set(x, y, wrap(odo[2] + f[2]), 0.12f);
        lost = false; doubt = 0; spinLeft = 0; replan();
      }
    } else if (ekf.correct(kTags[k].x, kTags[k].y, range, bearing, 0.04f * range + 0.004f, 0.024f)) rejected = 0;
    else if (++rejected > 6) getLost();
  }
}

// ------------------------------------------------------------------ getting there
struct Goal { bool on, dock; Pose p; };
static Goal goal{false, false, {0, 0, 0}};
static std::vector<Cell> route;        // corners still to visit
static bool lastLeg = false, arrived = false;

static void replan() {
  route.clear(); arrived = false; lastLeg = false;
  if (!goal.on) return;
  if (std::hypot(ekf.x[0] - goal.p.x, ekf.x[1] - goal.p.y) < 0.12f) { lastLeg = true; return; }
  float tx = goal.p.x, ty = goal.p.y;
  if (goal.dock) { tx -= 0.6f * cosf(goal.p.th); ty -= 0.6f * sinf(goal.p.th); }  // line up before the contacts
  route = plan(kGrid, kMapW, kMapH, {int(ekf.x[0] / kCell), int(ekf.x[1] / kCell)}, {int(tx / kCell), int(ty / kCell)});
  if (route.empty()) { Serial.println("no way through"); return; }
  route.erase(route.begin());
}
static void go(const Pose& p, bool dock) {
  if (goal.on && goal.dock == dock && std::hypot(goal.p.x - p.x, goal.p.y - p.y) < 0.15f) return;
  goal = {true, dock, p}; replan();
}
static void stay() { goal.on = false; route.clear(); }

static void navigate(float dt) {
  vCmd = wCmd = 0;
  const bool cliff = digitalRead(PIN_CLIFF_L) == HIGH || digitalRead(PIN_CLIFF_R) == HIGH;
  const bool moving = goal.on && !arrived;
  camera(moving || lost || spinLeft > 0);

  if (backLeft > 0) { backLeft -= dt; vCmd = -0.12f; if (backLeft <= 0) { if (lost) { spinLeft = 0.8f + random(300) / 100.0f; exploreLeft = 2.5f; } else look(); } return; }
  if (cliff && vNow > 0.02f) { vNow = 0; backLeft = 0.9f; return; }
  if (!moving && !lost) return;
  if (spinLeft > 0) {
    spinLeft -= dt; wCmd = 1.3f;
    if (spinLeft <= 0 || (!lost && ekf.spread() < 0.045f)) { spinLeft = 0; if (lost) exploreLeft = std::max(exploreLeft, 2.5f); else replan(); }
    return;
  }
  if (lost) {                          // follow open floor until two tags have been seen
    if (frontClear > 0.3f && exploreLeft > 0) { vCmd = 0.2f; exploreLeft -= std::fabs(vNow) * dt; }
    else if (frontClear <= 0.3f) wCmd = 1.4f;
    else look();
    return;
  }

  float tx = goal.p.x, ty = goal.p.y; const bool last = route.empty();
  if (!last) { tx = (route[0].x + 0.5f) * kCell; ty = (route[0].y + 0.5f) * kCell; }
  const float d = std::hypot(tx - ekf.x[0], ty - ekf.x[1]);
  const bool contact = goal.dock && last && onCharger();
  if (last && (d < 0.045f || contact)) {
    const float e = wrap(goal.p.th - ekf.x[2]);
    if (goal.dock && !contact && std::fabs(e) > 0.04f) { wCmd = headingCommand(e, KP_HEADING, W_MAX); return; }
    arrived = true;
    if (contact) { ekf.set(goal.p.x, goal.p.y, goal.p.th, 0.01f); lost = false; doubt = 0; }  // contacts give an exact fix
    else if (goal.dock && std::hypot(goal.p.x - kDock.x, goal.p.y - kDock.y) < 0.01f) { arrived = false; surprise(0.2f); look(); }
    return;
  }
  if (!last && d < 0.12f) { route.erase(route.begin()); return; }

  const float e = headingError(ekf.x[0], ekf.x[1], ekf.x[2], tx, ty);
  const float c = std::max(0.0f, cosf(e));
  wCmd = headingCommand(e, KP_HEADING, W_MAX);
  vCmd = V_MAX * c * c * c * (last ? clampr(d / 0.35f, 0.18f, 1) : 1);
  if (goal.dock && last) { vCmd = std::min(vCmd, 0.14f); return; }      // the wall ahead is expected here

  static float waiting = 0;
  if (frontClear < 0.35f && vCmd > 0) {                                  // someone's feet: wait, then rethink
    vCmd = 0; waiting += dt;
    if (waiting > 2.5f) { waiting = 0; backLeft = 0.8f; surprise(0.12f); }
  } else waiting = 0;
  if (ekf.spread() > 0.2f) { static float spunAt = -9; if (travelled - spunAt > 1.5f) { spunAt = travelled; look(); } }
}

// ------------------------------------------------------------------ what do I want (2 Hz)
static float lightLag() {
  if (hourNow < 6 || hourNow > 20) return 0;
  const float want = plant.dli * clampr((hourNow - 7) / 10, 0, 1) + (hourNow > 7.5f ? 0.25f : 0);
  return clampr((want - dli) / plant.dli, 0, 1);
}
static void think() {
  soil += 0.2f * (readSoil() - soil);
  if (std::fabs(vNow) < 0.01f) batt += 0.1f * (readBattery() - batt);     // ignore sag while driving
  const float ppfd = readLux() * 0.0185f;                                 // daylight conversion
  dli += ppfd * 0.5f * 1e-6f;

  tm t;
  clockOk = getLocalTime(&t, 0);
  hourNow = clockOk ? t.tm_hour + t.tm_min / 60.0f : 12;                  // no clock: act as if it were noon
  if (clockOk && t.tm_yday != dliDay) { if (dliDay >= 0) dli = 0; dliDay = t.tm_yday; }

  static int airborne = 0;                                                // both floor sensors dark = picked up
  const bool dark = digitalRead(PIN_CLIFF_L) == HIGH && digitalRead(PIN_CLIFF_R) == HIGH;
  airborne = dark ? airborne + 1 : 0;
  const bool was = lifted; lifted = airborne >= 1 && std::fabs(vNow) < 0.02f ? true : dark && lifted;
  if (was && !lifted) getLost();

  static float prevSoil = soil;
  if (soil > prevSoil + 8) joy = 1;                                       // someone watered it
  prevSoil += 0.05f * (soil - prevSoil);
  joy = std::max(0.15f, joy - 0.5f / 900);

  const float untilMorning = hourNow < 6.5f ? 6.5f - hourNow : 30.5f - hourNow;
  const Inputs in{lifted, batt, soil, hourNow, lightLag(), soilStep(soil, plant.k, 1, untilMorning, 10)};
  const State prev = state;
  state = decide(in, {plant.thirst, BATT_LOW, 97, QUIET_NIGHTS, false}, memory);
  if (state != prev) { Serial.printf("state %s -> %s\n", kStateNames[prev], kStateNames[state]); }

  static uint32_t since = 0; static int spot = 0;
  switch (state) {
    case FAULT: stay(); break;
    case CRITICAL: case DORMANT: go(kDock, true); break;
    case DISTRESS:                      // ask at each favourite spot, then use the water station
      if (prev != DISTRESS) { since = millis(); spot = 0; }
      if (millis() - since > 180000) { since = millis(); spot++; }
      if (spot < kPeopleCount) go(kPeople[spot], false); else go(kWater, true);
      break;
    case SUNSEEK: {                     // the sun patch crosses the floor from right to left
      const float x = clampr(kWindowX + (12.5f - hourNow) * 0.22f, kWindowX - kWindowW / 2, kWindowX + kWindowW / 2);
      go({x, kRoomH - 0.8f, 0}, false);
      break;
    }
    case NOMINAL: if (prev != NOMINAL) stay(); break;
  }
}

// ------------------------------------------------------------------ face
static void face() {
  if (!okOled) return;
  const Emotion e = emotion(state, batt, soil, lightLag(), joy, plant.thirst, plant.express);
  static float v = 0, a = 0; v += 0.2f * (e.valence - v); a += 0.2f * (e.arousal - a);
  const bool asleep = state == DORMANT, blink = millis() % 4200 < 130;
  const int open = asleep || blink ? 2 : int(10 + 16 * a);
  oled.clearDisplay();
  for (int s = -1; s <= 1; s += 2) {
    const int cx = 64 + s * 26 + int(4 * sinf(millis() / 1700.0f));
    oled.fillRoundRect(cx - 9, 24 - open / 2, 18, open, std::min(9, open / 2), WHITE);
    if (!asleep && v < -0.1f)           // worried lids slope down at the outside
      oled.fillTriangle(cx - 10, 24 - open / 2 - 1, cx + 10, 24 - open / 2 - 1, cx + s * 10, 24 - open / 2 + int(-v * 10), BLACK);
  }
  for (int x = -12; x <= 12; x++) {     // the mouth is a parabola: up when happy, down when not
    const int y = 50 + int(v * 6 * (1 - x * x / 72.0f));
    oled.fillCircle(64 + x, y, 1, WHITE);
  }
  oled.display();
}
static void chirp() {
  static State said = NOMINAL;
  if (state == said) return;
  said = state;
  if (hourNow >= 21 || hourNow < 6) return;
  if (state == DISTRESS) { tone(PIN_BUZZER, 880, 120); } else if (state == NOMINAL) { tone(PIN_BUZZER, 1320, 90); }
}

// ------------------------------------------------------------------ web page on the robot
static const char kPage[] PROGMEM = R"HTML(<!doctype html><meta name=viewport content="width=device-width"><title>FloraBot</title>
<style>body{font:17px system-ui;max-width:26rem;margin:2rem auto;padding:0 1rem}dl{display:grid;grid-template-columns:1fr 1fr;gap:.4rem}dd{margin:0;font-weight:600}button,select,input{font:inherit;padding:.6rem;margin:.2rem 0}</style>
<h1>FloraBot</h1><dl id=d></dl><input id=k placeholder="Token from secrets.h"><br>
<button onclick="c('stop')">Stop wheels</button> <button onclick="c('go')">Resume</button><br>
<select id=p onchange="c('plant&id='+this.value)"><option value=0>Snake plant<option value=1>Golden pothos<option value=2>Peace lily<option value=3>Boston fern<option value=4>Cactus</select>
<script>const c=a=>fetch('/cmd?a='+a,{method:'POST',headers:{'X-Token':k.value}}).then(r=>r.ok||alert('Refused: check the token'));
setInterval(async()=>{const j=await(await fetch('/api')).json();d.innerHTML=Object.entries(j).map(([a,b])=>`<dt>${a}<dd>${b}`).join('')},1000)</script>)HTML";

static void webSetup() {
  static const char* wanted[] = {"X-Token"};
  web.collectHeaders(wanted, 1);
  web.on("/", [] { web.send_P(200, "text/html", kPage); });
  web.on("/api", [] {
    char b[420];
    snprintf(b, sizeof b, "{\"plant\":\"%s\",\"state\":\"%s\",\"battery\":%.0f,\"soil\":%.0f,\"light_today\":%.2f,\"x\":%.2f,\"y\":%.2f,\"heading\":%.2f,\"position_error\":%.2f,\"lost\":%s,\"charging\":%s,\"clock\":%s}",
             plant.name, kStateNames[state], batt, soil, dli, ekf.x[0], ekf.x[1], ekf.x[2], ekf.spread(), lost ? "true" : "false", onCharger() ? "true" : "false", clockOk ? "true" : "false");
    web.send(200, "application/json", b);
  });
  web.on("/cmd", HTTP_POST, [] {
    const String a = web.arg("a");
    if (a == "stop") stopped = true;    // stopping never needs a token
    else if (!strlen(WEB_TOKEN) || web.header("X-Token") != WEB_TOKEN) { web.send(403, "text/plain", "token"); return; }
    else if (a == "go") stopped = false;
    else if (a == "plant") {
      plantId = constrain(web.arg("id").toInt(), 0, kProfileCount - 1);
      plant = kProfiles[plantId]; memory = Memory(); prefs.putInt("plant", plantId);
    }
    web.send(200, "text/plain", "ok");
  });
  web.begin();
}

// ------------------------------------------------------------------ setup and loop
void setup() {
  Serial.begin(115200);
  for (int p : {PIN_L_IN1, PIN_L_IN2, PIN_R_IN1, PIN_R_IN2, PIN_MOTOR_STBY, PIN_CAM_POWER}) { pinMode(p, OUTPUT); digitalWrite(p, LOW); }
  for (int p : {PIN_L_ENC_A, PIN_L_ENC_B, PIN_R_ENC_A, PIN_R_ENC_B, PIN_CLIFF_L, PIN_CLIFF_R}) pinMode(p, INPUT_PULLUP);
  ledcSetup(0, 20000, 10); ledcAttachPin(PIN_L_PWM, 0);
  ledcSetup(1, 20000, 10); ledcAttachPin(PIN_R_PWM, 1);
  attachInterrupt(PIN_L_ENC_A, isrLB, CHANGE); attachInterrupt(PIN_L_ENC_B, isrL, CHANGE);
  attachInterrupt(PIN_R_ENC_A, isrRB, CHANGE); attachInterrupt(PIN_R_ENC_B, isrR, CHANGE);

  Wire.begin(PIN_SDA, PIN_SCL); Wire.setClock(400000);
  okOled = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  Wire.beginTransmission(0x23); Wire.write(0x10); Wire.endTransmission();  // light sensor on
  okTof = tof.begin();                                                     // uploads its firmware, takes seconds
  if (okTof) { tof.setResolution(16); tof.setRangingFrequency(15); tof.startRanging(); }
  Serial.printf("display %d, distance %d\n", okOled, okTof);
  if (!okTof) stopped = true;                                              // blind robots do not drive

  setToneChannel(4);                                                       // tone() would otherwise steal the left motor's channel
  prefs.begin("flora");
  plantId = constrain(prefs.getInt("plant", 1), 0, kProfileCount - 1); plant = kProfiles[plantId];
  soil = readSoil(); batt = readBattery();
  ekf.set(kDock.x, kDock.y, kDock.th, 0.05f);                              // switch it on while it sits on the dock

  if (strlen(WIFI_SSID)) { WiFi.begin(WIFI_SSID, WIFI_PASS); configTzTime(TIMEZONE, "pool.ntp.org"); }
  webSetup();
  esp_task_wdt_init(8, true); esp_task_wdt_add(nullptr);                   // a hung program restarts, wheels off
}

void loop() {
  static uint32_t t50 = 0, t5 = 0, t2 = 0, t12 = 0;
  const uint32_t now = millis();
  esp_task_wdt_reset();
  if (now - t50 >= 20) {
    const float dt = std::min((now - t50) / 1000.0f, 0.1f); t50 = now;
    readFront(); navigate(dt); wheels(dt);
  }
  if (now - t5 >= 200) { t5 = now; readTags(); }
  if (now - t2 >= 500) { t2 = now; think(); chirp(); }
  if (now - t12 >= 80) { t12 = now; face(); }
  web.handleClient();
}
