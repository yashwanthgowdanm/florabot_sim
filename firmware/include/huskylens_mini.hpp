// Minimal HuskyLens (SEN0305) I2C driver: choose an algorithm, read tag blocks.
#pragma once
#include <Arduino.h>
#include <Wire.h>

class HuskyMini {
 public:
  struct Block { int16_t x, y, w, h, id; };
  enum Algorithm : uint8_t { FACE = 0, TRACKING = 1, TAG = 5 };

  bool setAlgorithm(Algorithm a) {
    const uint8_t d[2] = {uint8_t(a), 0};
    send(0x2D, d, 2);
    uint8_t cmd, len, buf[16];
    return receive(cmd, buf, len) && cmd == 0x2E;
  }
  // returns how many blocks were read, or -1 when the camera does not answer
  int read(Block* out, int max) {
    send(0x20, nullptr, 0);
    uint8_t cmd, len, b[16];
    if (!receive(cmd, b, len) || cmd != 0x29 || len < 2) return -1;
    const int count = b[0] | b[1] << 8;
    int n = 0;
    for (int i = 0; i < count; i++) {
      if (!receive(cmd, b, len)) break;
      if (cmd != 0x2A || len < 10 || n >= max) continue;
      const auto s = [&](int k) { return int16_t(b[k] | b[k + 1] << 8); };
      out[n++] = {s(0), s(2), s(4), s(6), s(8)};
    }
    return n;
  }

 private:
  static constexpr uint8_t kAddr = 0x32;
  void send(uint8_t cmd, const uint8_t* d, uint8_t len) {
    uint8_t f[12] = {0x55, 0xAA, 0x11, len, cmd};
    uint8_t n = 5;
    for (uint8_t i = 0; i < len; i++) f[n++] = d[i];
    uint8_t sum = 0;
    for (uint8_t i = 0; i < n; i++) sum += f[i];
    f[n++] = sum;
    Wire.beginTransmission(kAddr); Wire.write(f, n); Wire.endTransmission();
  }
  int next() {  // one byte, waiting up to 60 ms
    const uint32_t t0 = millis();
    while (!Wire.available()) {
      if (millis() - t0 > 60) return -1;
      if (!Wire.requestFrom(kAddr, uint8_t(16))) delay(2);
    }
    return Wire.read();
  }
  bool receive(uint8_t& cmd, uint8_t* data, uint8_t& len) {
    int a = 0, b;
    for (int i = 0; i < 64; i++) {
      if ((b = next()) < 0) return false;
      if (a == 0x55 && b == 0xAA) {
        const int addr = next(), l = next(), c = next();
        if (addr < 0 || l < 0 || c < 0 || l > 16) return false;
        uint8_t sum = uint8_t(0x55 + 0xAA + addr + l + c);
        for (int k = 0; k < l; k++) { const int v = next(); if (v < 0) return false; data[k] = v; sum += v; }
        len = l; cmd = c;
        return next() == sum;
      }
      a = b;
    }
    return false;
  }
};
